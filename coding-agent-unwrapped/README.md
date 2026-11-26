# Coding Agent Unwrapped

A year of coding-agent work, read back one card at a time. Sign in with Entire, get ten cards:
totals, calendar rhythm, hours, which agents showed up and when, skills, a persona, and a share
card you can export as a PNG.

Lifted out of the Entire monorepo so it can stand on its own origin. The derivations and their
tests came across intact; what changed is how it authenticates and what it can therefore read.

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

| Route                | What it does                                                          |
| -------------------- | --------------------------------------------------------------------- |
| `GET /auth/login`    | Stores a PKCE verifier and `state` in KV, redirects to `/authorize`   |
| `GET /auth/callback` | Validates `state` (single use), exchanges the code, creates a session |
| `GET /auth/logout`   | Deletes the session and clears the cookie                             |
| `GET /api/me`        | `{handle, signInAvailable}` for the current visitor                   |

Scope is `openid profile offline_access` and nothing more. `entire:repo-access` and
`entire:ops-access` are deliberately not requested: this deck reads two aggregate endpoints.

**Tokens never reach the browser.** They are written to KV under an opaque session id, and the
browser carries only that id in an `HttpOnly; Secure; SameSite=Lax` cookie. A token in
JavaScript-readable storage is one XSS away from being somebody's whole Entire account.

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

### The terminal route, which needs nothing registered

The landing page is a trailhead board with two graded routes to the same deck.

**Sign in with Entire** (green circle) is the OAuth flow above, and appears once
`ENTIRE_CLIENT_ID` is set.

**Bring a token from the CLI** (blue square) is a terminal pane. It prints the one command to
run, `entire auth token`, and takes the result back. `POST /auth/token` checks the paste
against the login server's `/userinfo`, and a token Entire will not answer for is refused
there. It needs no client registration at all, so on a deck with no `ENTIRE_CLIENT_ID` it is
the only route and the board says so.

The pasted value is treated as a credential from the first byte:

- it is `POST`ed, never put in a URL or the address bar;
- the request is refused cross-origin, so nobody can be walked into somebody else's account;
- a paste with whitespace or control characters in it is refused before Entire is asked;
- it goes to KV under an opaque session id, exactly like an OAuth token, and the reply says
  only which handle it turned out to belong to;
- the transcript prints its length and last four characters, never the token;
- the field is a password field and is cleared the moment the Worker answers;
- the session expires when the token's own `exp` says it does, because there is no refresh
  token to extend it, and the deck then says "run the command again" rather than "sign in".

### The command pane

Press `` ` `` on the deck, or use **Console** in the header, and a terminal docks under the
cards. It needs a visitor signed in as themselves: see the `ENTIRE_TOKEN` section for the two
commands that are refused on a deck reading with a shared token. It is the same four reads the cards make, typed instead of laid out:

```
entire auth status                       who the deck is reading as, and for how long
entire recap [--since --until]           the year's totals, and the split by agent
entire activity [--timeframe ...]        the hours of the day, as a bar per hour
entire session list [--limit n]          recent sessions, newest first
entire trail list [--limit n]            trails across the projects you can see
entire auth logout                       drop the session
help, clear                              the list, and an empty transcript
```

Tab completes a command name, or prints the candidates when a prefix matches several. Up walks
back through what you ran.

It is not a shell and does not pretend to be one. There is no process, no filesystem and nothing
that writes. Every command maps onto an allowlisted `GET` in `worker/index.ts` or is refused in
those words, so nothing typed here reaches a path the cards cannot already read. `entire
checkpoint list` answers `no such command here` rather than failing somewhere upstream, and a
`--timeframe` the API would reject is caught before the request is made rather than after.

The figures print in full. `99,739,610` is what a terminal shows; `99.7M` is a card's job.

Two notes on what it prints:

- `entire session list` reads `/me/sessions`, which carries prompt text and repository names.
  Neither is printed, and the pane says so under the table rather than leaving you to assume
  the endpoint is that narrow.
- `entire trail list` prints a warning when the response's `partial` names a region that did
  not answer, because the list is then short by an unknown amount.

### Until then: ENTIRE_TOKEN

Set `ENTIRE_TOKEN` to a personal Entire token and the deck works immediately, with no client
registration, by reading as that one person.

**Everybody who opens the site then sees the token holder's year**, because `/me/...` reports
on whoever holds the credential. That is the right trade for a local run or a demo and the
wrong one for a link you post, so the header says whose year is on screen and offers a sign-in
to anyone who would rather see their own. A signed-in visitor always outranks `ENTIRE_TOKEN`.

The token stays on the server: it is a Worker secret, never a `var`, and no response carries
it. The owner's name comes from `/userinfo` rather than configuration, so the name on the deck
cannot drift from the credential being spent.

**Two reads are refused in owner mode.** `/api/sessions` and `/api/trails` answer `403
visitor_only` when the credential in play is the shared `ENTIRE_TOKEN`. The cards are all
aggregates, so a shared token showing counts to a visitor is the trade the section above
describes. A session row is not an aggregate: it names its repository and carries the prompt
that started it, and a trail row carries its title. Serving those with a token being spent on
behalf of everyone who opens the link would hand one person's working life to strangers. The
cards never read them; `entire session list` and `entire trail list` in the command pane do,
and they say so rather than quietly returning nothing.

```sh
npx wrangler secret put ENTIRE_TOKEN
```

## Ten cards, not twelve

**Trails** and **What's public** were removed, because on entire.com both read endpoints guarded
by `requireAuth`, a browser session cookie, on a router mounted ahead of the bearer-auth one: a
token is answered 401 there however it is presented. They rendered an unavailable state on every
single visit, so they are gone rather than left in to apologise forever.

That reason still holds for **What's public**, which read `/api/v1/cache/user/sessions`, a BFF
path with no regional equivalent. It does **not** hold for **Trails**: `/me/project-trails` on
the regional API answers a bearer token perfectly well, which is what `entire trail list` in the
command pane now reads. The card could come back. It has not been brought back here, because
removing it also removed `THE FINISHER` from the persona set and changed what `THE PLANNER`
rests on, and those are copy decisions rather than a plumbing fix.

Two knock-on changes went with them. `THE FINISHER` counted trails that reached complete and had
nothing left to stand on, so it is gone from the persona set. `THE PLANNER` required trail
evidence as corroboration, which meant nobody could ever earn it; it now rests on skill counts
alone and its sentence says only what those counts show.

## Sessions and expiry

A session lasts 14 days unused. Access tokens are refreshed automatically from the stored
refresh token before an upstream read; when that fails, the deck asks the visitor to sign in
again rather than showing a failure. No operator action is needed, and there is no shared
credential to rotate.

## Running it

```sh
npm install
cp .dev.vars.example .dev.vars    # ENTIRE_CLIENT_ID, or ENTIRE_TOKEN, or both
npx wrangler dev                  # Worker + built assets on :8787
```

`.dev.vars` is gitignored. For the Vite dev server with hot reload, run `npx wrangler dev` in
one shell and `npm run dev` in another; Vite proxies `/api` to the Worker.

```sh
npm test          # 305 tests, jsdom
npm run typecheck # app and Worker, separately
npm run build     # typecheck, then Vite build to dist/
npm run deploy    # build, then wrangler deploy
```

## What a visitor can see

Their own figures, and nobody else's: checkpoint and session counts, repository count, token
totals, active and idle days, per-agent monthly counts, skill names and counts, and the hours
of day they work.

The ten cards read `/me/recap` and `/me/activity`, which carry aggregates and nothing else. The
command pane adds `/me/sessions` and `/me/project-trails`, which do not: a session row carries
its prompt and its repository, and a trail row carries its title. Those rows are the visitor's
own, fetched with the visitor's own credential, and the pane prints session names, agents and
counts while leaving prompts and repository names out. Trail titles it does print, because a
trail list without titles is a list of numbers.

Sharing the URL shares the deck, not the data. Whoever opens it signs in as themselves and
sees their own year.

## Layout

```
worker/auth.ts        the PKCE sign-in flow and server-side sessions
worker/index.ts       the allowlisted proxy; spends a visitor's token only on their own reads
src/data/session.ts   who is signed in
src/App.tsx           the router: landing page or deck, and the console's backtick toggle
src/data/consoleCommands.ts  the command pane's interpreter: parse, read, format
src/components/CommandConsole.tsx  the docked terminal itself
src/components/       the landing page, the deck, the ten cards, the share composer
src/data/             derivations, ported from the monorepo with their tests
src/data/apiTypes.ts  the slice of the API this deck reads, written from live responses
src/styles.css        design tokens: ski-resort trail signage, light and dark
```

Upstream lives in the Entire monorepo on `lizzie/coding-agent-unwrapped`.
