# Coding Agent Unwrapped

A year of coding-agent work, read back one card at a time. Type a username, get ten cards:
totals, calendar rhythm, hours, which agents showed up and when, skills, a persona, and a share
card you can export as a PNG.

Lifted out of the Entire monorepo so it can stand on its own origin. The derivations and their
tests came across intact; what changed is how it authenticates and what it can therefore read.

## The honest bit, up front

**The username box can only answer for one account.**

The figures come from `GET /api/v1/me/recap`, which reports on _whoever holds the credential_
and takes no user parameter. There is no endpoint on entire.com today that returns a recap for
a named account. The one that would, `GET /api/v1/public/accounts/{username}/recap`, is
designed but unbuilt, and the handle resolver that exists (`/api/v1/entire/accounts/by-username/
{username}`) sits behind `requireAuth` plus the `entire-usernames` feature flag.

So the Worker compares the handle it was given against `UNWRAPPED_HANDLE`. A match is served.
Anything else gets **501 Not Implemented** with an explanation, and the deck renders that as its
own screen rather than as a failure.

Two deliberate details:

- It is 501, not 404. "No such user" would be a claim this deck has no way to check.
- Every non-owner handle gets the identical response, whether or not that account exists, so
  this never becomes an account-existence oracle.

When the public endpoint ships, this becomes a one-line change in `worker/index.ts`. The whole
front end of the feature is already here.

## How it gets the data

The deck has no backend of its own. A Worker (`worker/index.ts`) holds an Entire CLI token and
spends it on a fixed pair of reads:

| Browser calls                                       | Worker forwards to                                     |
| --------------------------------------------------- | ------------------------------------------------------ |
| `GET /api/recap?handle&since&until`                 | `https://entire.com/api/v1/me/recap`                   |
| `GET /api/activity?handle&timezone&timeframe&limit` | `https://entire.com/api/v1/me/activity`                |
| `GET /api/owner`                                    | nothing; reports which handle this deck can answer for |

Everything else is the built SPA, served from `dist/` with a single-page-app fallback, so
`/elizabethsiegle` is a linkable deck.

The token never reaches the browser. `ROUTES` is an allowlist and every query parameter is
rebuilt server-side, so a caller cannot choose the upstream path, add parameters or widen the
row limit. Seventeen tests in `worker/index.test.ts` pin that behaviour, including that a
non-owner handle never causes the token to be spent at all.

## Ten cards, not twelve

**Trails** and **What's public** were removed. Both read endpoints guarded by `requireAuth`, a
browser session cookie, on a router mounted ahead of the bearer-auth one: a token is answered
401 there however it is presented. They rendered an unavailable state on every single visit, so
they are gone rather than left in to apologise forever.

Two knock-on changes went with them. `THE FINISHER` counted trails that reached complete and had
nothing left to stand on, so it is gone from the persona set. `THE PLANNER` required trail
evidence as corroboration, which meant nobody could ever earn it; it now rests on skill counts
alone and its sentence says only what those counts show.

## The token expires

An Entire CLI token is good for about 30 days. When it lapses, every read answers 401 and the
deck says the token expired rather than failing silently. To refresh:

```sh
entire auth token | npx wrangler secret put ENTIRE_TOKEN
```

No redeploy needed; a secret takes effect on the next request.

## Running it

```sh
npm install
cp .dev.vars.example .dev.vars    # then: entire auth token >> .dev.vars
npx wrangler dev                  # Worker + built assets on :8787
```

`.dev.vars` is gitignored. For the Vite dev server with hot reload, run `npx wrangler dev` in
one shell and `npm run dev` in another; Vite proxies `/api` to the Worker.

```sh
npm test          # 218 tests, jsdom
npm run typecheck # app and Worker, separately
npm run build     # typecheck, then Vite build to dist/
npm run deploy    # build, then wrangler deploy
```

## Pointing it at a different account

Set `UNWRAPPED_HANDLE` in `wrangler.jsonc` to the handle that `ENTIRE_TOKEN` belongs to. The
token decides which figures come back; the var only decides which handle is accepted and
printed. Set them to different accounts and the deck will cheerfully print one name over the
other's numbers.

## What it will show anybody who opens it

Real figures for the account behind the token: checkpoint and session counts, repository count,
token totals, active and idle days, per-agent monthly counts, skill names and counts, and the
hours of day you work. No repository names, prompt text or trail titles reach the two endpoints
this deck reads. Treat the deployed URL as public.

## Layout

```
worker/index.ts       the allowlisted proxy and the handle gate; the only thing holding a credential
src/handle.ts         handle parsing and the path a deck lives at
src/App.tsx           the router: landing page, deck, or the 501 screen
src/components/       the landing page, the deck, the ten cards, the share composer
src/data/             derivations, ported from the monorepo with their tests
src/data/apiTypes.ts  the slice of the API this deck reads, written from live responses
src/styles.css        design tokens: ski-resort trail signage, light and dark
```

Upstream lives in the Entire monorepo on `lizzie/coding-agent-unwrapped`.
