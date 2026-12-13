# Coding Agent Unwrapped

A year of coding-agent work, read back one card at a time.

## Hosted baseline policy

Hosted `worker/staging.ts` ships disabled in every environment; preview hosts are denied.
Only selected-profile browser PKCE login/callback, `GET /api/me`, same-origin POST logout and
two private aggregate reads, `GET /api/recap` (2026 year or calendar months) and
`GET /api/activity` (hourly), can be enabled. Those reads serve the signed-in account only:
the request-local session calls its own home-region API, only projected minimal aggregates
return, responses are private/no-store, and anything unexpected fails closed. Sessions and
trails remain denied. Every Worker-served `/api/*` and `/auth/*` response carries
`X-Content-Type-Options: nosniff`; asset responses are passed through untouched.

`POST /api/words` is also admitted: exact profile Origin, no query string, signed-in Core-ticket
session only (401 otherwise; GET, queries and other origins get 403). It reads only that
account's `/api/v1/me/sessions` (calendar 2026, limit 1000) from the session's pinned home API,
with manual redirects and a 4s timeout. Raw prompts never reach the browser, KV, Workers AI or
logs. Workers AI sees at most 45 word and 25 phrase candidates as `{term, count, sessions}`;
if the model fails or `AI` is unbound, the response falls back to the measured counts. Derived
results are cached in the profile KV for 24h under `words:v1:<year>:<hash of
profile:account>`, never a bearer, ticket or handle. The key is account- and profile-scoped, so
later sign-ins of the same account reuse it; every reader first passes a live Core ticket for that
account. Non-empty count-only fallbacks (no model) are cached for 300s, so an unbound `AI` or a
model outage cannot force unbounded upstream reads; once they expire, a later model success
replaces them. KV is eventually consistent: concurrent first requests may each compute once.

Operator checklist (not performed by this change): staging needs its `AI` binding, declared in
`wrangler.jsonc` under `env.staging`. The committed `wrangler.jsonc` ships production with no AI binding
and disabled as a safe default; historically, Workers AI activation and `PRODUCTION_ENABLED` needed
separate approval, and that approval has since been given. Current state: live production is
operator-enabled, and `.depot/deploy/production.json` records that live state. The original change
deployed nothing and provisioned no keys, registration or infrastructure. Staging smoke test: sign in, see the ten
cards, and confirm Words makes no request until **Analyze my words** is pressed.
KV holds no sign-in state, only the Words cache. The PKCE verifier and `state` ride in a sealed,
host-only `__Host-uw_flow` cookie for at most 300s, and the callback clears it on every outcome.
Discovery is cached per isolate (10 min, failures 10 s), so anonymous starts cost at most one
upstream fetch per isolate per TTL once a fetch settles; starts racing the first fetch each
fetch once. That bound is per isolate and per settled-fetch window, not global. Account
credentials stay request-local; a host-only HttpOnly/Secure/SameSite=Lax JWE seals the Core
ticket with an immutable <=2h cap.
Logout confirms Core revocation or reports local-only sign-out; issued bearers remain broad.
Operators must supply, per environment, `STAGING_ASSERTION_KEY`/`STAGING_ASSERTION_ALG`/
`STAGING_COOKIE_KEY` or `PRODUCTION_ASSERTION_KEY`/`PRODUCTION_ASSERTION_ALG`/`PRODUCTION_COOKIE_KEY`
(base64 32-byte cookie key). The assertion key is either an Ed25519 PKCS8 PEM with
`*_ASSERTION_ALG=EdDSA`, or an RSA PKCS8 PEM of at least 3072 bits with `*_ASSERTION_ALG=RS256`.
The value is exact and case-sensitive, and another environment's value never applies. A missing
or other value, a key of the other kind, RSA-2048, EC or a public-only key disables sign-in/reads.
Core must hold the matching public key for this client. Core's main branch at 6a0ac49
registers assertion keys only as Ed25519 (what is deployed is confirmed in step 1 below), so
RS256 is forward preparation until ENT-4497 is deployed. Production selection is operator-owned; `wrangler.jsonc` sets neither key nor algorithm.
Historical: provisioning and enablement were once future work. Current: production is
provisioned and enabled by an operator, with AI, KV and a custom domain applied outside
`wrangler.jsonc`; the overlay in `.depot/deploy/production.json` keeps AI, KV and
`PRODUCTION_ENABLED` across pipeline deploys. The committed `wrangler.jsonc` and
`worker/config.test.ts` still pin the disabled, unbound default.

### Operator rotation

1. Confirm Core accepts the target algorithm for this client.
2. Register the new public key for the same client id alongside the old one.
3. Change `*_ASSERTION_KEY` and `*_ASSERTION_ALG` back to back, key first when the new
   algorithm differs. The pipeline never sets or overrides `*_ASSERTION_ALG` (deploys use
   `--keep-vars`), so both are operator-owned. `wrangler secret put` and a dashboard var edit each
   publish a new Worker version immediately, so there is a brief window where the new key runs with
   the old algorithm (or the reverse): it denies sign-in and reads, and logouts in that window only
   clear the cookie locally without revoking at Core, so tickets stay valid up to their 2h cap.
   Keep the window short and do not merge a deploy in the middle of it. Keep `*_COOKIE_KEY`
   unchanged.
4. Verify `/api/me` for an existing session, then a new sign-in.
5. Only then remove the old public key.

Rollback: restore the old key and algorithm back to back, with the same window as step 3. This works only while the old public key
is still registered, that is, before step 5 (removing it) has run.

Assumptions not verified against live Core: the same client keeps working, overlapping public
keys may be registered, session expiry is immutable, and swapped ticket handles are not bound to
the assertion key. Never put key material, tickets or assertions in logs.

The sections below describe the data the deck reads and how sign-in works.

## Where it reads from

The regional API, `https://aws-us-east-2.api.entire.io`, not the BFF at `entire.com`. That is
not a detail. The BFF mounts its cookie-authenticated router ahead of the bearer one, so a
bearer token cannot reach `/me/sessions` or `/me/project-trails` there at all. The regional
service draws no such line and serves `/me/recap`, `/me/activity`, `/me/sessions` and
`/me/project-trails` to a user token.

Two facts about windows, both of which cost real numbers to learn:

- Every `timeframe` preset stops at six months (`last-month`, `last-3-months`,
  `last-6-months`; anything else is a 422). Only `/me/recap` honours `since`/`until` beyond
  that, up to about a year, so **every full-year figure in this deck comes from recap.**
- On `/me/sessions`, `since`/`until` only ever _narrow_. Asking it for a calendar year returns
  the same six months as asking for nothing, which under-reports the year by roughly a quarter.
- `limit` on recap and sessions declares `maximum: 1000` and answers 422 above it.

## How it works for any Entire user

Every visitor signs in with their own Entire account and sees their own year.

That is the only shape this can take. `GET /api/v1/me/recap` reports on _whoever holds the
credential_ and takes no user parameter, and `proxyHomeMe` forwards only the caller's bearer or
session token. There is no endpoint that returns a recap for a named account:
`GET /api/v1/public/accounts/{username}/recap` is designed but unbuilt, it has to be built in
`entire-api` rather than the BFF, and the BFF cannot even learn a third party's home
jurisdiction today. So a username box could never have worked for more than one hard-coded
account. Signing in can work for everybody, because then the deck is holding your credential
when it asks.

### The sign-in

OAuth 2.0 authorization code with PKCE against the Entire login server, discovered from
`${ENTIRE_ISSUER}/.well-known/openid-configuration`. A **public client**: the issuer offers
`token_endpoint_auth_method: "none"`, so there is no client secret anywhere in this project.

| Route                | What it does                                                                       |
| -------------------- | ---------------------------------------------------------------------------------- |
| `GET /auth/login`    | Seals a PKCE verifier and `state` in a flow cookie, redirects to `/authorize`      |
| `GET /auth/callback` | Matches `state` to the flow cookie, clears it, exchanges the code, sets the ticket |
| `POST /auth/logout`  | Revokes the Core ticket and clears the cookie                                      |
| `GET /api/me`        | `{handle, displayName, mode, signInAvailable}` for the current visitor             |
| `POST /api/words`    | Analyzes the signed-in visitor’s prompt vocabulary                                 |

Scope is `openid profile offline_access` and nothing more. `entire:repo-access` and
`entire:ops-access` are deliberately not requested: the deck uses the visitor’s own recap, activity and session reads.

**Tokens never reach the browser.** The browser carries only a sealed Core ticket in a
`__Host-` `HttpOnly; Secure; SameSite=Lax` cookie. A token in JavaScript-readable storage is one
XSS away from being somebody's whole Entire account.

### What you need to register

Sign-in stays off until `ENTIRE_CLIENT_ID` in `wrangler.jsonc` is filled in, and the landing
page says so rather than offering a button that cannot work. Register an OAuth client with the
Entire login server:

- **Client type:** public (PKCE, no secret)
- **Grant types:** `authorization_code`, `refresh_token`
- **Redirect URIs:** `https://<your-worker>.workers.dev/auth/callback`, and
  `http://localhost:8787/auth/callback` for local work
- **Scopes:** `openid`, `profile`, `offline_access`

The issuer publishes no `registration_endpoint`, so this is an out-of-band step: OAuth clients
are registered inside entire-core (the `entiredb` checkout) by an operator, the same way
`entire-cli` and `entire-goproxy` were.

## Ten cards, not twelve

**Trails** and **What's public** were removed, because on entire.com both read endpoints guarded
by `requireAuth`, a browser session cookie, on a router mounted ahead of the bearer-auth one: a
token is answered 401 there however it is presented. They rendered an unavailable state on every
single visit, so they are gone rather than left in to apologise forever.

That reason still holds for **What's public**, which read `/api/v1/cache/user/sessions`, a BFF
path with no regional equivalent. It does **not** hold for **Trails**: `/me/project-trails` on
the regional API answers a bearer token perfectly well, which is what `entire trail list` in `entire trail list`
would read. The card could come back. It has not been brought back here, because
removing it also removed `THE FINISHER` from the persona set and changed what `THE PLANNER`
rests on, and those are copy decisions rather than a plumbing fix.

Two knock-on changes went with them. `THE FINISHER` counted trails that reached complete and had
nothing left to stand on, so it is gone from the persona set. `THE PLANNER` required trail
evidence as corroboration, which meant nobody could ever earn it; it now rests on skill counts
alone and its sentence says only what those counts show.

## Sessions and expiry

A session is a sealed Core ticket capped at two hours. When it can no longer be used, the deck
asks the visitor to sign in again rather than showing a failure. There is no shared credential
to rotate.

## Repository sync

Push `main` to GitHub or Entire. The [sync workflow](https://github.com/elizabethsiegle/coding-agent-unwrapped/actions/workflows/sync-entire.yml) runs on GitHub pushes to `main` and checks both repositories every ten minutes. It copies new commits and Entire session checkpoints in either direction. Checkpoint transcripts are public on GitHub.

To record future Codex or Claude Code sessions in a fresh checkout, run `entire enable --local --agent codex` or `entire enable --local --agent claude-code`. Pushing the recorded checkpoints to either host starts the same sync process.

If both copies of a ref have independent commits, the workflow reports the conflict. Merge the changes and push the result to resume syncing that ref. To remove a checkpoint from both hosts, pause the workflow before deleting both copies.

## Entire Brain

Install the plugin once with `entire plugin install brain`. In a clone of the native Entire repo, run `entire brain setup` to index the code, docs and recorded sessions locally. Run `entire brain connect` to sync project memories with the private Entire repo.

Use `entire brain recall "Why are session checkpoints public?"` to retrieve the sharing decision, or `entire brain inspect code ShareComposer` to find the component that exports a card.

## Running it

```sh
entire repo clone /et/trails-showcase/coding-agent-unwrapped
cd coding-agent-unwrapped
npm ci
npm run build
npx wrangler dev                  # Worker + built assets on :8787
```

No credentials are needed for this static-only baseline. For hot reload, run `npx wrangler dev` in
one shell and `npm run dev` in another; Vite proxies `/api` to the Worker.

```sh
npm test          # app and Worker tests
npm run typecheck # app and Worker, separately
npm run build     # typecheck, then Vite build to dist/
```

## Deploys

Pipelines live in `.depot/workflows` and run on Depot CI.

- **CI** runs on every branch push except `main`: typecheck, format check, tests, build, and a
  credential-free `wrangler deploy --dry-run` for both environments.
- **Deploy Staging** runs on every push to `main`: the same checks, then a staging deploy.
- **Deploy Production** is manual and only on `main`, behind the `production` environment's
  required reviewers:

  ```sh
  depot ci dispatch --org v5szw4pmtl --repo et/trails-showcase/coding-agent-unwrapped --workflow deploy-production.yml --ref main
  ```

Deploys run `wrangler deploy --config wrangler.deploy.json --env <env> --keep-vars`, so vars set in
the dashboard and absent from the config (`*_ASSERTION_ALG`) survive; config vars still win. The generated
`wrangler.deploy.json` (gitignored) is `wrangler.jsonc` plus the overlay in
`.depot/deploy/<env>.json`, which holds the live settings `wrangler.jsonc` leaves off: plain vars,
the KV namespace id and the AI binding. When a live setting changes, edit the overlay in the
same Change; the generator fails on an unsupported overlay key, an overlay KV entry without binding/id, or a KV id that conflicts with one already in `wrangler.jsonc`. Secrets
(`*_ASSERTION_KEY`, `*_COOKIE_KEY`) never go in the overlays: `wrangler deploy` leaves existing
ones untouched. Preview a config locally with
`node .depot/scripts/deploy-config.mjs <staging|production>`.

`npm run deploy` deploys the default environment without the overlays. It is not the pipeline.

### One-time provisioning

1. Depot CI enabled for repo `et/trails-showcase/coding-agent-unwrapped` in the Depot org.
2. AWS IAM role `depot-coding-agent-unwrapped-deploy` in account 934711778961, trusting Depot's
   OIDC issuer for this repo's `refs/heads/main` only, allowed `secretsmanager:GetSecretValue`
   on the secret below.
3. Secrets Manager secret `entire-prod/coding-agent-unwrapped-deploy/cloudflare` =
   `{"api_token": ..., "account_id": "8b04592ed74a5cce30d355b07276caf3"}`. The token needs
   Workers Scripts:Edit on that account (Workers KV Storage access is not required to deploy).
4. Depot CI environments `staging` and `production`, with required reviewers on `production`.

## What a visitor can see

Their own figures, and nobody else's: checkpoint and session counts, repository count, token
totals, active and idle days, per-agent monthly counts, skill names and counts, and the hours
of day they work.

Rhythm shows monthly checkpoints from the recap calendar and hourly contributions from the activity feed. Each view labels its date range and unit. Selecting a bar reveals the exact count.

On Words, signed-in visitors can select **Analyze my words**. The Worker reads up to 1,000 available personal session prompt excerpts in the recap year and counts repeated words and phrases. Workers AI receives those terms and their frequencies, selects expressions and describes a writing habit. Each frequency comes from the original count. The card includes its sample size and dates.

## Sharing

**Share this card** opens a PNG preview of the current slide, including the selected Rhythm view. Download the PNG, copy it to the clipboard, or share it through the system share sheet where supported. Closing the preview returns to the same slide.

On the Share card, choose wide (1200 × 630), square (1080 × 1080) or vertical (1080 × 1920) for the annual poster. The field switches control the annual poster. Individual slide images use the displayed figures, labels and selected words.

## Layout

```
worker/auth.ts        the PKCE sign-in flow and ticket-backed sessions
worker/staging.ts     the allowlisted entrypoint; spends a visitor's token only on their own reads
src/data/session.ts   who is signed in
src/App.tsx           the router: landing page or deck
src/components/ShareComposer.tsx   the composed image, its toggles, and the ways out of it
src/components/shareFields.ts      the fields available to the annual poster
src/components/       the landing page, the deck, the ten cards, the share composer
src/data/             derivations, ported from the monorepo with their tests
src/data/apiTypes.ts  the slice of the API this deck reads, written from live responses
src/styles.css        design tokens: the piste-map layer, light and dark
```

Open [the standalone recap](sessions-unwrapped/entire-unwrapped.html) in a browser to view the recorded deck. After editing the shared card artwork or footer, run `node scripts/sync-demo.mjs` to update the HTML. The [designs and implementation plan](sessions-unwrapped/docs/superpowers/) live alongside it.
