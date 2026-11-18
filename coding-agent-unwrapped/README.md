# Coding Agent Unwrapped

A year of coding-agent work, read back one card at a time. Twelve cards on a snap-scrolling
track: totals, calendar rhythm, hours, which agents showed up and when, skills, a persona, and
a share card you can export as a PNG.

Lifted out of the Entire monorepo so it can stand on its own origin. The derivations and their
tests came across intact; what changed is how it authenticates and what it can therefore read.

## How it gets the data

The deck has no backend of its own. A Worker (`worker/index.ts`) holds an Entire CLI token and
spends it on a fixed pair of reads:

| Browser calls                                | Worker forwards to                      |
| -------------------------------------------- | --------------------------------------- |
| `GET /api/recap?since&until`                 | `https://entire.com/api/v1/me/recap`    |
| `GET /api/activity?timezone&timeframe&limit` | `https://entire.com/api/v1/me/activity` |

Everything else is the built SPA, served from `dist/` with a single-page-app fallback.

The token never reaches the browser. `ROUTES` in the Worker is an allowlist and every query
parameter is rebuilt server-side, so a caller cannot choose the upstream path, add parameters
or widen the row limit. Anything outside those two paths is a 404, and a malformed timestamp
or time zone is a 400 before anything is forwarded.

### Two cards cannot fill in

`/me/project-trails` and the user-sessions endpoint are guarded by `requireAuth`, a browser
session cookie, on a router mounted ahead of the bearer-auth one. A token is answered 401
there however it is presented, so the **Trails** and **What's public** cards render their
unavailable state and say so on the card. Both were already optional reads in the original, so
nothing else on the deck is affected and no card prints a zero nobody measured. Restoring them
means giving the Worker a browser session, not a wider token.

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
npm test          # 253 tests, jsdom
npm run typecheck # app and Worker, separately
npm run build     # typecheck, then Vite build to dist/
npm run deploy    # build, then wrangler deploy
```

## Whose year it is

The token decides which account the figures come from, and no response names that account
back, so the handle printed on the cards is configuration:

```sh
VITE_UNWRAPPED_HANDLE=someone npm run build
```

It changes the name on the cards and nothing about which data is read. Point it at a handle
that does not match the token and the deck will cheerfully print the wrong name over the right
numbers.

## What it will show anybody who opens it

Real figures for the account behind the token: checkpoint and session counts, repository count,
token totals, active and idle days, per-agent monthly counts, skill names and counts, and the
hours of day you work. No repository names, prompt text or trail titles reach the two endpoints
this deck reads. Treat the deployed URL as public.

## Layout

```
worker/index.ts     the allowlisted proxy; the only thing holding a credential
src/data/           derivations, ported from the monorepo with their tests
src/data/apiTypes.ts  the slice of the API this deck reads, written from live responses
src/components/     the deck, the twelve cards, the share composer
src/styles.css      design tokens: ski-resort trail signage, light and dark
```

Upstream lives in the Entire monorepo on `lizzie/coding-agent-unwrapped`.
