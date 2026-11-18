# Unwrapped by handle: a deck from public session data

Status: design, not yet planned
Date: 2026-11-18
Author: Lizzie Siegle, with Claude Opus 5 (session `86dda0e4-22b2-466f-861b-e40ed98d1aa7`)
Parent spec: `2026-11-11-coding-agent-unwrapped-design.md`, section "Whose data the deck can read"
Shipping surface: `~/Desktop/entire-os/entire.io` (BFF + frontend) and `entire-api` (not in that repo)

## Intent

Let somebody open a Coding Agent Unwrapped deck for a handle that is not their own, built
only from that person's public session data, with the page saying plainly that it is public
data only and telling them how to make more of it public if they want a fuller deck.

The parent spec's deck reads `/me/recap` with your own bearer token and is therefore yours
alone. This document covers the second mode and nothing else.

## The three facts this design has to live with

Verified against `entire.io` on 2026-11-18.

**1. `/me/recap` is caller-only, and the aggregation is not in this repository.**
`api/src/routes/recap.ts` is a thin BFF route: bearer auth applied at the `meRoutes` mount,
then `proxyHomeMe(c, "me/recap")`. Its header comment says personal recap data "is
consolidated in the caller's home jurisdiction." There is no handle parameter and no
anonymous arm, and the thing that actually computes checkpoints, labels, skills, MCP servers
and the zero-filled `daily[]` calendar lives in `entire-api`, which is a separate service and
is not checked into `~/Desktop/entire-os/entire.io`. **Any version of this feature is
entire-api work first and BFF work second.** A front-end-only route is not available.

**2. The anonymous surface is keyed by repository, not by person.**
`api/src/lib/entire-core/proxy-anonymous.ts` resolves a slug with `lookupRepoBySlug`, sends an
`X-Anon-Repo` header to entire-api, whose `anonOrRequireAuth` middleware checks the SpiceDB
`public_viewer` relation and mints an anonymous JWT. `cache-anon-surface.test.ts` enumerates
what that opens: `/sessions`, `/checkpoints`, `/branches`, `/compare`, `/checkpoint-status`,
`/checkpoints/{sha}/transcript` and `/session/{id}/transcript`, every one of them under
`/api/v1/cache/{forge}/{org}/{repo}/`. Nothing in the BFF or in the generated entire-core SDK
maps a person to the public repositories where that person has sessions. `listRepos` is
authorization-scoped: it returns the caller's repos.

**3. "Public" means two different things, and only one of them is enumerable.**

| Kind | How it becomes public | Reachable how |
|---|---|---|
| Session in a public repository | repo visibility set to public; the settings dialog says "Anyone will be able to view this repository, including its code, commits, trails, and sessions" | anonymously, by repo slug, listable |
| Explicitly shared session in a private repository | the share dialog on one session, `ShareSessionDialog.tsx` | anonymously, **by share id only** |

`cache-session-access.test.ts` pins the second case: entire-api serves an anonymous transcript
for a shared session in a private repo and answers 404 for an anonymous read of a non-shared
one. A share link is a capability URL. Whoever holds it gets in; nobody who does not hold it
can discover it.

## Goals

- A deck at a public URL for a handle, built from that handle's public session data.
- Public-only enforced on the server, in the same place the data is selected.
- The page states the mode in its own words and tells people how to widen it.
- Same cards, same look, same receipts rule as the authenticated deck, minus what cannot
  honestly be computed from public data.

## Non-goals

- Replacing the authenticated deck. Your own deck still reads your own token and still
  includes private work, because the deck is private to the viewer.
- A public profile page for Entire accounts. This is one deck, not a directory.
- Team or org public decks.

## Anti-goals

- **Enumerating share links.** Covered under Constraints; this is the one that would do real
  harm.
- **Quantifying what was hidden.** A line reading "plus 240 private checkpoints we cannot show
  you" is a leak wearing a disclosure's clothing. Covered below.
- **A privileged read filtered afterwards.** If the deck ever reads with a token that can see
  more than the subject made public, a future refactor loses the filter and nobody notices.
  The access decision belongs in the query, not in a `.filter()` after it.
- **Inventing numbers to fill the holes.** Unchanged from the parent spec, and public-only
  decks have more holes to be tempted by.

## Constraints

### A handle deck counts public-repo sessions only

Shared sessions in private repositories are deliberately excluded, even though they are
anonymously readable and carry `isPublic: true`.

The reason is that a handle-keyed aggregate is an index. A share link is a capability granted
to the people the sharer sent it to; it was never meant to be discoverable. An endpoint that
answers "everything @someone has made anonymously readable" turns every share link that
person has ever minted into a directory entry, retroactively, for links created years before
this feature existed and under a different understanding of what sharing meant. No notice was
given, and no consent was taken.

So: **repository visibility is the only signal this feature reads.** That is also the signal
the product already explains in plain words at the moment somebody flips it, which makes it
the only one a user has meaningfully agreed to.

This decision has a cost worth naming: a person whose work is private but heavily shared gets
a thin deck and may not understand why. The empty state has to say "public repositories" and
not "public sessions", or it will read as a bug.

### The page says what it counted, never what it skipped

The deck reports the figures it computed and the fact that they cover public repositories
only. It does not report how many sessions, checkpoints, repositories or days were excluded,
and the endpoint does not return those counts, because a precise excluded-count on an
otherwise public endpoint tells an anonymous caller the volume and timing of somebody's
private work. "Public repositories only" is the whole disclosure. `partial` is always `true`
on this endpoint and the cover card carries the mode alongside the window note.

### Jurisdiction: recap is consolidated in the caller's home, and here the caller is nobody

`proxyHomeMe` routes to the **caller's** home jurisdiction. For a handle deck there is no
caller to route by, and the data belongs to a subject who may be homed elsewhere.

**Checked on 2026-11-18, and this is worse than it first looks: the BFF cannot learn an
arbitrary subject's home jurisdiction at all.** `resolve-home.ts` reads it from the
`home_jurisdiction` claim on the *caller's* login JWT, stamped by entire-core. Neither
`AccountProfile` nor the `by-username` response carries a jurisdiction, and the one core
surface that does disclose one, `MeRegionalUnavailable.jurisdiction`, describes the caller's
own account when it reaches the wrong cell. Nothing hands the gateway a third party's home.

That leaves two routes.

- **Core exposes the subject's jurisdiction**, or entire-api serves the aggregate itself and
  does its own routing internally. Cleanest, and it is somebody else's change.
- **The gateway fans out across every routable cell and merges.** The pattern already exists:
  `buildJurisdictionRouter` plus `listDispatchSetupsAcrossJurisdictions` do exactly this for
  dispatch setups, on the stated principle that "the gateway is the one layer allowed to
  address every cell". It costs N calls per deck, and it has a privacy edge of its own: a
  fanout that comes back with data from exactly one cell tells the caller which jurisdiction
  holds that person, which is a residency fact about a third party that no card ever shows.

Either way a subject whose jurisdiction forbids serving this has to fail closed rather than
fall back to a nearer cell.

### Username resolution exists, but it is gated

`GET /api/v1/entire/accounts/by-username/{username}` in
`api/src/routes/management/username-routes.ts` already turns a handle into an account, answers
404 for unknown and held names, and sets `Cache-Control: private, no-store`. It sits behind
`requireAuth` and `requireUserFeatureFlag("entire-usernames")`.

Two consequences. The deck cannot be anonymous without either relaxing that gate or giving the
new endpoint its own resolution path with its own cache policy, since `private, no-store` is
wrong for a public, shared-cacheable aggregate. And while the flag is on for some accounts
only, a handle deck for a flagless account cannot resolve at all.

**Recommendation: ship the first version authenticated-but-cross-account.** You sign in, you
can open anyone's public deck. The data served is public-only from day one, so making it
anonymous later is a gate change, not a data change. That ordering also keeps the enumeration
surface small while the endpoint is new.

### It is an enumeration oracle, so treat it as one

A handle-keyed endpoint that answers 200 with real figures and 404 otherwise confirms account
existence and reveals activity volume to anybody who can call it. Mitigations, in order of
how much they matter: keep the authenticated gate for v1; keep the existing 404-for-unknown
behaviour so held and absent names are indistinguishable; rate-limit per caller; cache
aggressively so repeat calls do not reach entire-api.

### Caching is the one thing that gets easier

Everything this endpoint returns is already public, so unlike the username route it can carry
a shared `Cache-Control` and sit in KV, the way `proxy-anonymous.ts` already caches repo
routing for 300 seconds. The deck is generated against a fixed cutoff and explicitly does not
update as you scroll, per the parent spec's non-goals, so a cache measured in hours is correct
rather than merely tolerable.

## Shape

### Endpoint

```
GET /api/v1/public/accounts/{username}/recap?since=&until=
```

Mounted under `/public` so the access class is legible at the mount, the way `/cache` and
`/me` already are. A reviewer should not have to read the handler to know which arm they are
in.

Response: the parent spec's `recapResponseSchema` with three changes.

- **Dropped:** `contributors` and every `agents[].contributors` counterpart (other people's
  work), `repos: string[]` and the `repo` filter (repository names are the parent spec's
  first-named leak and the share card already hides them), `summary.transcripts` and
  `summary.analysis` (pipeline internals, not somebody's year).
- **Kept:** `summary.me.{sessions,checkpoints,tokens}`, `summary.activeDays`,
  `summary.repoCount`, `daily[]` zero-filled, and per agent `{sessions, checkpoints, tokens,
  labels, skills}`. Skills are what the persona card stands on and they exist nowhere else.
- **Added:** `scope: "public-repos"` and `partial: true`, both constants in v1, both printed
  by the deck rather than merely available to it.

`daily[]` must stay zero-filled. The parent spec's rest-days card is only honest against a
calendar that distinguishes an idle day from an absent row, and that rule does not relax
because the data got narrower.

### What the eleven cards do in public mode

| Card | Public mode |
|---|---|
| 0 Cover | works; carries the mode line next to the window note |
| 1 Year in building | works |
| 2 Trails | **unverified.** The visibility dialog says public repos expose trails, but `/me/project-trails` is caller-only and I did not confirm an anonymous repo-keyed trail read. Treat as open. |
| 3 Rhythm | partial: monthly series and streaks work, the hour histogram does not |
| 4 Hours nobody saw | **drops.** `/me/activity` is bearer-only and has no public analogue. Putting hourly data in the new endpoint is possible but it is the most behaviourally revealing field in the set, about a person who did not opt into being studied. Leave it out. |
| 5 Collaborators | works, including the unattributed band |
| 6 What you actually typed | **never.** Public-repo transcripts are anonymously readable, so this is technically possible and that is exactly why it needs an explicit no. Quoting somebody's prompts back at them on a page they did not make is a different product. |
| 7 Skills | works |
| 8 Persona | works if skills survive; its trail-phase half depends on card 2 |
| 9 Share card | works, with the mode on the export, and the per-field toggles belong to whoever is composing the image |
| 10 Colophon | works, and should name the public-only mode as part of the ledger |

Seven and a half of eleven. That is a deck, not a stub, but the empty and thin states from the
parent spec's "left to the builder" list matter much more here: a handle with one public repo
is the common case, not the edge case.

### Front end

A route outside `_authenticated` if and when the gate relaxes; under it for v1. The data layer
in `frontend/src/data/unwrapped/` is already pure functions over a recap-shaped object, so it
should take the public response unchanged, with the cards reading `scope` to decide what to
say and what to omit. Do not fork the card components.

## Phasing

1. entire-api: the public-repo-scoped aggregate, keyed by account, routed by the subject's
   jurisdiction. Everything else waits on this, and the jurisdiction question above is the
   first thing it has to settle.
2. BFF: `/api/v1/public/accounts/{username}/recap`, resolution plus proxy plus cache policy,
   authenticated gate, rate limit.
3. Frontend: the route, the mode line, the thin states, the dropped cards.
4. Only then, if wanted: relax the gate to anonymous.

**Step 3's presentation layer was built and then taken back out.** It landed first on branch
`lizzie/coding-agent-unwrapped`, ahead of 1 and 2, on the argument that it was the only part
not depending on how the data arrives. Review disagreed, and was right: nothing ever built a
`public-repos` profile, so the scope type, the withheld-card policy, the hour-dropping rule and
the public branches in the cover card were reachable from their own tests and nowhere else.
Code waiting on a contract nobody has written yet is better kept here than in a branch, where
it reads as finished work and will likely need reshaping once the endpoint is designed.

So the decisions stay in this document and come back with the endpoint. The policy they encode
is unchanged: public-repo sessions only, no excluded-counts, hour and prompt cards withheld.
One of those rules applies to code that did stay on the branch, and is restated where the
counting happens: `unwrappedPublicity.ts` answers "what would a stranger see?" from the owner's
side, where counting what is held back is the whole point, and its comment names the inversion
that a handle deck must honour.

**What did ship on that branch, and matters here:** the deck now reads through
`/api/v1/cache/user/{recap,activity,sessions}`, the session-authenticated twins of the CLI's
bearer-only `/me/*` reads, because a browser sends a cookie and no Authorization header and
every `/me/*` read answered 401 to it. `/user/recap` was added beside the twins that already
existed. A public handle deck will need its own answer to that question, and it will not be
`/me/*`.

## Open questions

1. **Partly answered, and it moved.** The BFF cannot resolve a subject's home jurisdiction
   from anything available to it (see the jurisdiction constraint). So the real question for
   the API team is which of the two routes they want: core exposing a subject's jurisdiction,
   or a gateway fanout on the dispatch-setups pattern. Still gates everything above.
2. **Is there an anonymous repo-keyed trail read?** Gates card 2 and half of card 8.
3. **Does the `entire-usernames` flag reach enough accounts to make handle decks meaningful,
   and what does a flagless subject's URL do?**
4. **What is the cutoff story?** The parent spec generates against a fixed cutoff. Two people
   opening the same handle's deck a week apart should probably see the same deck, which argues
   for a stored precompute rather than a live aggregate behind a cache.

## Decisions that are mine, not the user's

1. Public-repo sessions only; shared sessions in private repos are excluded on the consent
   argument above.
2. No excluded-counts anywhere in the response or the deck.
3. The hour cards drop rather than move into the public endpoint.
4. Card 6 is off in public mode as a rule, not as a default.
5. Authenticated cross-account first, anonymous later, as a sequencing call.
6. `/api/v1/public/...` as the mount, so the access class is visible in the path.
