# Security policy and operator runbook

How the Worker (`worker/staging.ts`) decides what to serve, what it holds, and how to rotate its
sign-in key. Operators should read the last two sections before changing secrets.

## When the Worker is on

- The Worker serves `/api/*` and `/auth/*`. Every other path goes to the built assets, untouched.
- It is on only when all of these hold:
  - `DEPLOYMENT_PROFILE` is `staging` or `production`.
  - That profile's flag (`STAGING_ENABLED` or `PRODUCTION_ENABLED`) is `"true"`.
  - `ENTIRE_ISSUER` and `ENTIRE_CLIENT_ID` match the profile.
  - The profile's KV binding exists.
  - The profile's cookie key, assertion key and assertion algorithm are valid (see
    [Secrets](#secrets)).
- When the profile, flag, issuer, client id or KV binding check fails, `GET /api/me` answers signed
  out on any host. Every other request gets `403 {"error":"unavailable"}`.
- When only the keys are invalid, `GET /api/me` still answers signed out and `POST /auth/logout`
  answers 502 with a local cookie clear. Everything else gets 403.
- The request host must be the profile's own origin: `https://unwrapped.partial.to` for staging,
  `https://unwrapped.entire.io` for production. Preview and other hosts get 403.
- `wrangler.jsonc` ships every flag as `"false"`, pinned by `worker/config.test.ts`. The deploy
  overlays in `.depot/deploy/` turn staging and production on.
- Every `/api/*` and `/auth/*` response carries `X-Content-Type-Options: nosniff`, and
  `Cache-Control: private, no-store`.

## Endpoints

Anything not listed is denied. Sessions and trails are not served.

- `GET /auth/login`
  - Who: anyone, no query string.
  - Does: seals a PKCE verifier and `state` into the `__Host-uw_flow` cookie (300s) and redirects
    to the issuer's authorize endpoint.
- `GET /auth/callback`
  - Who: the browser returning from the login server. Only `code`, `state`, `error` and `iss` are
    accepted, each once. `iss`, if present, must be the profile's issuer.
  - Does: checks `state` against the flow cookie, exchanges the code, sets the session cookie.
  - Every outcome clears the flow cookie, including denials and thrown errors.
- `POST /auth/logout`
  - Who: same-origin only (exact profile `Origin`), no query string.
  - Does: revokes the Core ticket and clears the cookie.
  - If Core cannot confirm the revocation, it clears the cookie and answers 502 "signed out
    locally". The ticket then stays valid at Core until its 2h cap.
- `GET /api/me`
  - Who: anyone, no query string.
  - Returns: `{handle, displayName, mode, signInAvailable}`; signed out when there is no session.
- `GET /api/recap`
  - Who: the signed-in visitor, for their own account.
  - Accepts only `since` and `until`, for calendar 2026 or one calendar month of 2026.
  - Returns: the projected recap aggregates from the visitor's home-region API.
- `GET /api/activity`
  - Who: the signed-in visitor.
  - Accepts only `timeframe` (`last-month`, `last-3-months`, `last-6-months`), `timezone` and
    `limit` (1 to 2000).
  - Returns: projected hourly contributions and `continuity_hours`.
- `POST /api/words`
  - Who: the signed-in visitor. Exact profile `Origin`, no query string. A GET, a query or another
    origin gets 403.
  - Returns: word and phrase analysis of the visitor's own prompts. See [Words](#words).
- Signed out on `/api/recap`, `/api/activity` or `/api/words`: 401, `not_signed_in` (no cookie) or
  `session_expired` (cookie no longer valid).

All data reads share these limits:

- The Worker calls the home-region API chosen by the ticket's `home_jurisdiction` claim, with the
  visitor's own bearer, manual redirects and a 4s timeout.
- Only projected, minimal aggregates come back. A response that does not match the expected shape
  fails closed (502 `unavailable`).
- Upstream failures return `upstream_error` with a generic detail, never the upstream body.

## Words

- Reads only the signed-in account's `/api/v1/me/sessions` (`timeframe=last-6-months` with a 2026 window, limit 1000, so at most the last six months).
- Raw prompts never reach the browser, KV, Workers AI or logs.
- Workers AI sees at most 45 word and 25 phrase candidates, each as `{term, count, sessions}`. If
  the model fails or `AI` is unbound, the response is the measured counts alone.
- Results are cached in the profile's KV for 24h under `words:v1:<year>:<hash of profile:account>`.
  The key holds no bearer, ticket or handle.
  - The key is account- and profile-scoped, so later sign-ins of the same account reuse it. Every
    reader still needs a live Core ticket for that account.
  - A count-only fallback (no model) is cached for 300s, so a missing `AI` binding or a model
    outage cannot force unbounded upstream reads. A later model success replaces it.
  - KV is eventually consistent. Concurrent first requests may each compute once.
- KV holds nothing else. There is no sign-in state in it.

## Sign-in and session

- OAuth 2.0 authorization code with PKCE, as a public client. Scope is `openid profile
offline_access`.
- The browser never sees a token. It carries only a sealed Core ticket in the `__Host-uw_session`
  cookie: `HttpOnly; Secure; SameSite=Lax`, host-only, at most 2h and never extended.
- The PKCE verifier and `state` ride in the sealed `__Host-uw_flow` cookie for at most 300s.
- Account credentials stay request-local.
- OIDC discovery is cached per isolate for 10 minutes (failures for 10s). Anonymous sign-in starts
  therefore cost at most one upstream fetch per isolate per window once a fetch settles. Starts
  racing the first fetch each fetch once. The bound is per isolate, not global.
- Issued bearers stay broad. The requested scopes do not narrow them.

## Secrets

Set these per environment. Another environment's value never applies.

- `STAGING_ASSERTION_KEY`, `STAGING_ASSERTION_ALG`, `STAGING_COOKIE_KEY`
- `PRODUCTION_ASSERTION_KEY`, `PRODUCTION_ASSERTION_ALG`, `PRODUCTION_COOKIE_KEY`

Rules:

- `*_COOKIE_KEY` is a base64-encoded 32-byte key.
- `*_ASSERTION_KEY` is a PKCS8 PEM private key, and `*_ASSERTION_ALG` must match it exactly
  (case-sensitive):
  - `EdDSA` with an Ed25519 key.
  - `RS256` with an RSA key of at least 3072 bits.
- A missing or other algorithm, a key of the other kind, RSA-2048, an EC key or a public-only key
  turns sign-in and reads off.
- Core must hold the matching public key for this client. Ed25519 is what Core registers today.
  RS256 is forward preparation until ENT-4497 is deployed.
- Neither the pipeline nor `wrangler.jsonc` sets keys or algorithms. Deploys use `--keep-vars`, so
  both are operator-owned. Put them in with `wrangler secret put` or the dashboard.
- Never put key material, tickets or assertions in logs.

Production is provisioned and enabled by an operator. AI, KV and the custom domain are applied
outside `wrangler.jsonc`. `.depot/deploy/production.json` keeps AI, KV and `PRODUCTION_ENABLED`
across deploys.

## Rotating the assertion key

1. Confirm Core accepts the target algorithm for this client.
2. Register the new public key for the same client id alongside the old one.
3. Change `*_ASSERTION_KEY` and `*_ASSERTION_ALG` back to back, key first when the algorithm
   differs. Leave `*_COOKIE_KEY` unchanged.
   - Each `wrangler secret put` or dashboard edit publishes a new Worker version at once. For a
     moment the new key runs with the old algorithm, or the reverse.
   - In that window sign-in and reads are denied, and logouts clear the cookie locally without
     revoking at Core. Those tickets stay valid up to their 2h cap.
   - Keep the window short. Do not merge a deploy during it.
4. Check `/api/me` for an existing session, then a new sign-in.
5. Only then remove the old public key.

Rollback: restore the old key and algorithm back to back, with the same window as step 3. It works
only while the old public key is still registered, so before step 5.

Not verified against live Core: the same client keeps working, overlapping public keys may be
registered, session expiry is immutable, and swapped ticket handles are not bound to the assertion
key.

## Smoke test

On staging: sign in, see the ten cards, and confirm Words makes no request until **Analyze my
words** is pressed.
