# Coding Agent Unwrapped

A year of coding-agent work, read back one card at a time. Visitors sign in with their own Entire
account and see ten cards about their own year. It is a Cloudflare Worker plus a React single-page
app.

## Running it

```sh
entire repo clone /et/trails-showcase/coding-agent-unwrapped
cd coding-agent-unwrapped
npm ci
npm run build
npx wrangler dev                  # Worker + built assets on :8787
```

For hot reload, run `npx wrangler dev` in one shell and `npm run dev` in another. Vite proxies
`/api` to the Worker.

Locally the Worker serves the app only. Sign-in is off because the Worker answers only on its
staging and production hosts, and ships with both disabled. Details are in
[docs/security.md](docs/security.md).

```sh
npm test          # app and Worker tests
npm run typecheck # app and Worker, separately
npm run format    # prettier; `npm run format:check` is what CI runs
npm run build     # typecheck, then Vite build to dist/
```

## Deploying

Pipelines live in `.depot/workflows` and run on Depot CI.

- **CI** runs on every branch push except `main`: typecheck, format check, tests, build, and a
  credential-free `wrangler deploy --dry-run` for both environments.
- **Deploy** runs on every push to `main`: the same checks, then a staging deploy, then a production
  deploy. There is no approval gate: Depot CI does not support the job-level `environment:` key, so
  nothing pauses between staging and production.
- **Deploy Production** redeploys production on its own, by manual dispatch on `main`, to roll
  forward without a new push:

  ```sh
  depot ci dispatch --org v5szw4pmtl --repo et/trails-showcase/coding-agent-unwrapped --workflow deploy-production.yml --ref main
  ```

Deploys run `wrangler deploy --config wrangler.deploy.json --env <env> --keep-vars`.
`wrangler.deploy.json` is generated and gitignored. It is `wrangler.jsonc` plus the overlay in
`.depot/deploy/<env>.json`, which holds the live settings `wrangler.jsonc` leaves off: the enable
flag, the KV namespace id and the AI binding.

- To change a live setting, edit the overlay in the same Change.
- Preview a config with `node .depot/scripts/deploy-config.mjs <staging|production>`.
- Secrets never go in an overlay. Set them in Cloudflare; deploys leave them alone. Which secrets
  to set, and how to rotate the sign-in key, is in [docs/security.md](docs/security.md).
- `npm run deploy` deploys the default environment without the overlays. It is not the pipeline.

### One-time provisioning

1. Enable Depot CI for `et/trails-showcase/coding-agent-unwrapped` in the Depot org.
2. Create the AWS IAM role `depot-coding-agent-unwrapped-deploy` in account 934711778961. It trusts
   Depot's OIDC issuer for this repo's `refs/heads/main` only, and may call
   `secretsmanager:GetSecretValue` on the secret below.
3. Create the Secrets Manager secret `entire-prod/coding-agent-unwrapped-deploy/cloudflare` as
   `{"api_token": ..., "account_id": "8b04592ed74a5cce30d355b07276caf3"}`. The token needs Workers
   Scripts:Edit on that account.
4. Register an OAuth client with the Entire login server (below).

## Where it reads from

The visitor's home-region API, such as `https://aws-us-east-2.api.entire.io`, chosen from the
`home_jurisdiction` in their token. Not the BFF at `entire.com`: it mounts its cookie-authenticated
router ahead of the bearer one, so a bearer token cannot reach `/me/sessions` there. The regional
API serves `/me/recap`, `/me/activity` and `/me/sessions` to a user token.

- `timeframe` presets stop at six months (`last-month`, `last-3-months`, `last-6-months`;
  anything else is a 422). Only `/me/recap` honours `since`/`until` beyond that, up to about a
  year, so every full-year figure comes from recap.
- On `/me/sessions`, `since`/`until` only narrow. Asking for a calendar year returns the same six
  months as asking for nothing.
- `limit` on recap and sessions has a maximum of 1000 and answers 422 above it.

## How it works for any Entire user

Every visitor signs in with their own Entire account and sees their own year. `/me/recap` reports
on whoever holds the credential and takes no user parameter. There is no endpoint that returns a
recap for a named account, so the deck always needs the visitor's own credential.

### Sign-in

OAuth 2.0 authorization code with PKCE against the Entire login server, discovered from
`${ENTIRE_ISSUER}/.well-known/openid-configuration`. It is a public client: there is no client
secret anywhere in this project. Scope is `openid profile offline_access` and nothing more.

| Route                | What it does                                                                       |
| -------------------- | ---------------------------------------------------------------------------------- |
| `GET /auth/login`    | Seals a PKCE verifier and `state` in a flow cookie, redirects to `/authorize`      |
| `GET /auth/callback` | Matches `state` to the flow cookie, clears it, exchanges the code, sets the ticket |
| `POST /auth/logout`  | Revokes the Core ticket and clears the cookie                                      |
| `GET /api/me`        | `{handle, displayName, mode, signInAvailable}` for the current visitor             |
| `POST /api/words`    | Analyzes the signed-in visitor's prompt vocabulary                                 |

Tokens never reach the browser. It carries only a sealed Core ticket in a `__Host-` `HttpOnly;
Secure; SameSite=Lax` cookie.

### Registering the OAuth client

The issuer publishes no `registration_endpoint`, so an operator registers the client inside
entire-core (the `entiredb` checkout), the same way `entire-cli` and `entire-goproxy` were.

- **Client type:** public (PKCE, no secret)
- **Grant types:** `authorization_code`, `refresh_token`
- **Redirect URI:** `<profile origin>/auth/callback`
- **Scopes:** `openid`, `profile`, `offline_access`

The client id and issuer for each environment are fixed in `worker/deployment.ts` and must match
`wrangler.jsonc`.

## Sessions and expiry

A session is a sealed Core ticket capped at two hours. When it can no longer be used, the deck
asks the visitor to sign in again. There is no shared credential to rotate.

## Repository sync

Push `main` to GitHub or Entire. The
[sync workflow](https://github.com/elizabethsiegle/coding-agent-unwrapped/actions/workflows/sync-entire.yml)
runs on GitHub pushes to `main` and checks both repositories every ten minutes. It copies new
commits and Entire session checkpoints in either direction. Checkpoint transcripts are public on
GitHub.

To record future Codex or Claude Code sessions in a fresh checkout, run
`entire enable --local --agent codex` or `entire enable --local --agent claude-code`. Pushing the
recorded checkpoints to either host starts the same sync.

If both copies of a ref have independent commits, the workflow reports the conflict. Merge the
changes and push the result to resume syncing that ref. To remove a checkpoint from both hosts,
pause the workflow before deleting both copies.

## Entire Brain

Install the plugin once with `entire plugin install brain`. In a clone of the native Entire repo,
run `entire brain setup` to index the code, docs and recorded sessions locally, and
`entire brain connect` to sync project memories with the private Entire repo.

Try `entire brain recall "Why are session checkpoints public?"` for the sharing decision, or
`entire brain inspect code ShareComposer` to find the component that exports a card.

## What a visitor can see

Their own figures, and nobody else's: checkpoint and session counts, repository count, token
totals, active and idle days, per-agent monthly counts, skill names and counts, and the hours of
day they work.

- **Rhythm** shows monthly checkpoints from the recap calendar and hourly contributions from the
  activity feed. Each view labels its date range and unit. Selecting a bar shows the exact count.
- **Words** runs when the visitor selects **Analyze my words**. The Worker reads up to 1,000 of
  their session prompt excerpts from the last six months and counts repeated words and phrases. Workers
  AI gets those terms and their counts, picks expressions and describes a writing habit. Every
  count comes from the original tally. The card shows its sample size and dates.

## Sharing

**Share this card** opens a PNG preview of the current slide, including the selected Rhythm view.
Download it, copy it to the clipboard, or use the system share sheet where supported. Closing the
preview returns to the same slide.

On the Share card, choose wide (1200 × 630), square (1080 × 1080) or vertical (1080 × 1920) for the
annual poster. The field switches control the poster. Individual slide images use the displayed
figures, labels and selected words.

## Layout

```
worker/staging.ts     the allowlisted entrypoint; spends a visitor's token only on their own reads
worker/auth.ts        the PKCE sign-in flow and ticket-backed sessions
docs/security.md      endpoint policy, secrets and key rotation
src/App.tsx           the router: landing page or deck
src/data/session.ts   who is signed in
src/data/             derivations, ported from the monorepo with their tests
src/data/apiTypes.ts  the slice of the API this deck reads, written from live responses
src/components/       the landing page, the deck, the ten cards, the share composer
src/styles.css        design tokens: the piste-map layer, light and dark
```

Open [the standalone recap](sessions-unwrapped/entire-unwrapped.html) in a browser to view the
recorded deck. After editing the shared card artwork or footer, run `node scripts/sync-demo.mjs`
to update the HTML. The [designs and implementation plan](sessions-unwrapped/docs/superpowers/)
live alongside it.
