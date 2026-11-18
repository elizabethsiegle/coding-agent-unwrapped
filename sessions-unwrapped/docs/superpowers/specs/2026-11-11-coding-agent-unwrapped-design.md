# Coding Agent Unwrapped 2026 — design

Status: approved design, ready to plan
Date: 2026-11-11, revised 2026-11-12 after builder review and a data re-audit
Author: Lizzie Siegle, with Claude Opus 5 (session `2aa6b9ac-4f1b-47fc-af0a-01e63913a266`)
Prototype: https://claude.ai/artifact/EUdipCK59AFVQghAxpX8hB
Prototype source: `sessions-unwrapped/entire-unwrapped.html`
Ships in: `~/Desktop/entire-os/entire.io`, as an authenticated page in `frontend`

## Intent

A personalized, shareable year-in-review for people whose coding agents have been tracked
by Entire. It ships in December 2026, authenticated, for every user.

The point is not an analytics dashboard. Entire already has one, and `entire activity`
already prints throughput, streaks and a contribution heatmap. The point is the thing a
dashboard cannot do: make somebody laugh at their own habits and then post the evidence.

Three decisions shape everything below.

**It is called Coding Agent Unwrapped, not Entire Unwrapped.** The subject is the person's
relationship with their agents. Entire is how we know, not what it is about. Entire appears
where it earns the mention: the proof line under every card, the how-it-was-made card, and
the logo.

**Every number carries a receipt.** Each card shows the command or endpoint that produced
its figures, and links to the real object on entire.com where one exists. This is what
separates it from every other Wrapped: the stats are checkable. It is also the strongest
demonstration of what Entire records, which is the secondary goal of shipping it.

**The receipts rule has teeth, and it has already bitten.** Two drafts of this design
shipped numbers that were wrong, both caught by review rather than by intuition. Section
"The unit trap" below is the most important part of this document.

## Goals

- A mobile-first deck of swipeable, animated cards that reads as a story, not a report.
- Every figure traceable to a call the reader could make themselves.
- At least one card per user that is genuinely surprising, and one that is funny.
- A composed share card, downloadable square and vertical, safe to post by default.
- Copy that sounds like a person wrote it.

## Non-goals

- Team or org comparisons. This is one person's year.
- Any Entire feature tour. The product shows itself through the receipts.
- Desktop-first layout. It must work on desktop, but phone is the design target.
- Real-time. The deck is generated against a fixed cutoff and does not update as you scroll.

## Anti-goals

These make it a failure even if it ships and works.

- **Invented numbers.** No rankings, no percentiles, no "top 3% of builders", no "hours
  saved", no projections to fill the January-to-April gap.
- **Implying a full calendar year.** The data starts in April. Covered below.
- **Leaking private work.** Repository names, prompt text, trail titles and code must never
  reach a public share card by default.
- **Reading as AI-generated.** Both visual design and copy. The user's own most-repeated
  instruction this year was, in spirit, "make it look less AI-generated," and she typed the
  word "slop" in twenty separate prompts.

## Constraints

### The unit trap

Read this before writing any aggregation code.

There are three different "how much did I do" numbers in the API and they are not
interchangeable:

| Source | Value for this account | What it is |
|---|---|---|
| `recap.summary.me.checkpoints` | **779** | real checkpoints. Canonical. |
| `activity.stats.tasks` | 777 | agrees with recap within boundary noise |
| `activity.daily_contributions` summed | **1979** | something else. ~2.5x. Not checkpoints. |

An earlier draft charted `daily_contributions` as "checkpoints." Every month was inflated
about 2.5x: October showed 913 when the real figure is 216. Worse, it **reversed a
per-agent comparison**. That series had Codex winning October 588 to 325, so the deck ran a
"you switched agents" narrative and a personality card built on it. The real checkpoint
numbers have Claude Code ahead 137 to 76 in October and ahead in *every month of the
window*. The entire story was an artifact of the wrong unit.

**Rule: `recap` is the canonical source for any count, any per-month figure, and any
per-agent claim.** Only reach for `/me/activity` for the hour-of-day axis, which recap does
not have.

### Window: the data starts 11 April 2026, and recap is the only way to see that

`/api/v1/me/activity` has no `since`/`until` and its `timeframe` enum is only
`last-month | last-3-months | last-6-months`. Its `daily_contributions` therefore begins at
the 6-month boundary, which for this account was 13 May. An earlier draft read that as "the
account's history starts in May." It does not.

`/api/v1/me/recap?since=<ISO>&until=<ISO>` (both required together; they override
`timeframe`) returns a **complete 365-day calendar**, one row per date, zero-filled. Against
it, this account's first tracked checkpoint is **11 April 2026** and the last is 10 November.

So the covered window is **11 Apr to 10 Nov 2026: 214 days, of which 88 are active**. That is
seven months, not twelve.

**Requirement:** the window appears as plain text on the cover card, on the share card
footer, and in the exported images. Do not soften it into a footnote.

### Rest days are derivable, but only from recap

Because recap zero-fills every date, the 126 idle days inside the window are real data, not
missing rows. `/me/activity` cannot support this: it returned 87 rows across a 181-day span
with 94 dates simply absent, and an earlier draft read six of its zero rows as "six days
off in six months," which was false.

**Rule: only infer time away from a zero-filled calendar.** Absence of a row is absence of
data. If a future endpoint is used that does not zero-fill, this card drops.

### The hour axis comes from a different window, and must say so

Recap has no hour breakdown. The hour-of-day histogram and the night-shift card can only
come from `activity.hourly_contributions`, which is the 6-month window. So those two cards
start in May while the rest of the deck starts in April.

**Requirement:** the rhythm card's proof line states this. Do not silently mix windows.

### Month buckets do not sum to the window total

Per-month figures come from one recap call per month with `since`/`until` at UTC month
boundaries, while the window total uses a single call in the user's timezone. For this
account the months sum to **782** against the window's **779**, because three checkpoints
sit on a boundary.

**Requirement:** disclose on the card. Three checkpoints is nothing; an undisclosed
mismatch on a deck selling checkability is not.

### Agent attribution has an unattributed bucket

Recap reports claude 481 checkpoints / 93 sessions, codex 130 / 24, and **unknown 168 / 0**.
The unknown are checkpoints from before Entire could identify the harness. Show them as
their own faint band. Do not drop them and do not guess.

### The share card must be safe by default

Nothing identifying a repository, project, prompt or trail may appear on the exported image
unless the user switches it on. The deck may show all of it, because the deck is private to
the viewer. The *export* is the boundary. Every stat on the share card gets an individual
toggle, including the handle.

### Whose data the deck can read

Decided 2026-11-18. **Only public session data counts for anybody but you.**

- **Your own year comes from your own token.** `/me/recap`, `/me/activity` and the trail list
  are all bearer-authenticated reads of your account, and they include private work, because
  the deck is private to the viewer. The share card, not the deck, is the boundary.
- **Somebody else's year is reachable only through the public and anonymous read paths:** a
  public repository, or a session its owner explicitly shared. A signed-in token never grants
  cross-account reach. There is no mode in which this app reads another person's private
  sessions, and no supported way to add one.
- **The gap is answered with instruction, not escalation.** The page tells people to make
  their sessions public, and states plainly that only public session data is taken into
  account. A deck built that way is allowed to be incomplete, and it has to say so on the
  cover alongside the window note, for the same reason the window note exists.

**What this costs, verified against `entire.io` on 2026-11-18.**

| Surface | Reach | Evidence |
|---|---|---|
| `/api/v1/me/recap` | caller only | `api/src/routes/recap.ts`: bearer auth, `proxyHomeMe`, no handle parameter and no anonymous arm |
| `/api/v1/cache/user/sessions` | caller only, 401 anonymous | carries `isPublic` per session and `is_private` per repo, so it is the field that implements "public only" for a self deck |
| `/api/v1/cache/{forge}/{org}/{repo}/{sessions,checkpoints,...}` | anonymous, per public repo | `api/src/lib/entire-core/proxy-anonymous.ts` resolves the slug and checks SpiceDB `public_viewer` |
| `/api/v1/sessions/{cell}/{shareId}` | anonymous, one shared session | share-link read path |

**Consequence for the builder: recap has no public analogue, and the anonymous surface is
keyed by repository, not by person.** Nothing maps a handle to the public repositories where
that handle has sessions. So a deck for a handle other than your own is not a front-end
change on top of the current data layer: it needs either a new server-side aggregate keyed by
handle over public sessions, or the viewer naming the repositories. Both are out of scope of
the current plan; whichever is chosen, the figures it produces are public-only and the deck
says so. The server-side route is designed in
`2026-11-18-unwrapped-public-handle-lookup-design.md`.

### Wall-clock duration is not work duration

`lastActivityAt - startedAt` on a session is wall clock. The longest "session" on this
account by that measure is **264.7 hours**, a tab left open. Use `stats.continuity_hours`
(2.8 here, which the CLI labels "peak session length").

### Streak figures disagree between sources

`activity.stats.streak` reports 14. Deriving the longest run of active days from recap's own
calendar gives **10**. Use the derived figure, because it is the one a reader can check
against the calendar the deck shows. Flag the discrepancy to the API team.

### Timezone has no established server-side source

`timezone` is required on both endpoints. The hour cards are entirely timezone-dependent and
a wrong value does not fail loudly, it silently moves somebody's 11pm.

**Open, and it gates two cards:** does Entire store a per-user IANA timezone? If not, fall
back to the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone` at render time and
state the zone on the card.

## Required data

Verified against the live API on 2026-11-11 and 2026-11-12 for `gh/elizabethsiegle`.

### `/api/v1/me/recap` — canonical

Already available typed in the frontend as `getApiV1MeRecapOptions` in
`frontend/src/gen/api-sdk/react-query.gen.ts`. **No new API work is required.**

Query: `since` + `until` (ISO-8601, supplied together), optional `timeframe`, `repo`, `limit`.

**It takes no `timezone`.** Verified against `GetApiV1MeRecapData` and `api/src/routes/recap.ts`. An earlier draft of this spec said it did, because the API silently ignores unknown query params and the curl that produced the figures below looked like it worked. Its `daily[]` buckets are server-side, so a viewer far from the server's zone can see a busiest day or streak boundary shifted by one day. Disclose on the rhythm card. `/me/activity` is the opposite: `timezone` is required there and omitting it returns a 400.

| Path | Use |
|---|---|
| `summary.me.{sessions,checkpoints,tokens}` | headline counts (117 / 779 / 96,882,403) |
| `summary.activeDays` | 88 |
| `summary.repoCount` | 45 |
| `daily[].{date,count}` | 365 zero-filled rows: active days, idle days, busiest day, streaks |
| `agents.{claude,codex,unknown}.me.{sessions,checkpoints,tokens}` | agent split |
| `agents[].me.labels[]` | work categories (feature_build 10, configuration 6, enhancement 5, testing 3, deployment 1, observability 1) |
| `agents[].me.skills[]` | **skill invocation counts. No other endpoint has these.** |

Per-month data: one call per month with `since`/`until`. Eight calls for this window.

### `/api/v1/me/activity` — hour axis only

Query: `timezone` (required), optional `timeframe`, `limit` (1-1000, default 500; it did not
change results here).

Use **only** `hourly_contributions[].{hour,agent,value}`. Treat `daily_contributions` and
`stats.tasks` as off-limits for this product, per the unit trap.

### `entire trail list --mine --json`

`items[]` with `number`, `url`, `title`, `phase`, `status`, `type`, `createdAt`.

- `url` is a real linkable entire.com URL. The **only** source here with public links, so it
  carries the proof story on the trails card.
- Use `phase`, not `status`: all 50 trails are `status: open`, while `phase` splits
  26 complete / 13 building / 11 planning.
- `phase` has **four** values, not three: `planning | building | complete | closed`. This
  account has no closed trails, which is why 26 + 13 + 11 happens to equal its 50. Count all
  four and make the total their sum. An account with closed trails that counts only the first
  three is told a number smaller than the list it can see, and that short total is also the
  denominator of the completion rate behind THE FINISHER and of the share image's trails row.
- `number` is per-project, so `#29` is unique only within `gh/elizabethsiegle`.

### Transcripts — `entire checkpoint explain <id> --transcript`

JSONL. One checkpoint here was 4.9MB with 236 `role: "user"` entries. The only source for
word frequency. Filter to user turns and exclude tool results, `<command-name>` wrappers,
pasted blocks and attachments, or counts fill with diff noise.

Precomputed, never request-time. See open question 2 about whether this is reachable
server-side at all.

## The cards

Eleven cards. Copy below is this account's; bracketed parts are templated.

**0 — Cover.** "MY CODING AGENT UNWRAPPED", UNWRAPPED in blaze orange.
Sub: "779 checkpoints. 117 sessions. 45 repos. One agent, then two."
Then the window note verbatim.

**1 — Your year in building.** "88 days on, 126 days off."
Sub: "Across the 214 days Entire has watched, you built on 88 of them, averaging 8.9
checkpoints each time you turned up." Rows: checkpoints, repos, tokens.

**2 — The trails you left.** "50 trails. 26 finished. 11 never started."
Sub: "13 are still being built." An account with closed trails gets one more sentence naming
how many, so the figures on the card add up to the total above them.
Then the deck's best joke: up to three `phase: planning` trails with trivial titles, linked.
Here: #29 make background red, #45 change background to green, #51 swap the paper background
for a soft bay blue.
**Builder note:** "trivial" needs a heuristic. Suggested: shortest titles by word count among
`phase: planning`, excluding titles under 3 words so `test` and `trail` do not win. Falls
back to oldest unfinished trails.

**3 — Your building rhythm.** "October ate your year."
Sub: "216 checkpoints in 31 days, more than April, May and July combined. Your single
biggest day was 9 September: 53 checkpoints." 24-bar hour histogram. Rows: longest streak
(10), peak session length (2.8h). Proof line discloses the mixed window.

**4 — The hours nobody saw.** "One in eight of your tracked activity landed after 10pm," phrased naturally.
**Unit correction:** an earlier draft of this card said "checkpoints". It is not checkpoints. The hour figures come from `activity.hourly_contributions`, which sums to 1979 for the reference account against 779 real checkpoints, so it is the same unit trap documented above. The card must name the unit honestly and disclose its source in the proof line. This defect was caught during implementation, by the spec's own rule.
Sub names the user's edge from the histogram: busiest late hour, first empty small hour.

**5 — Your AI collaborators.** "In September a second agent turned up."
Sub: "Codex ran nothing at all until September, then 48 checkpoints, then 76 in October.
Claude Code never actually lost the lead: 481 checkpoints to 130 across the whole window."
Eight-column monthly chart, three bands (Claude, Codex, unattributed). Proof line discloses
the unattributed band and the 782/779 boundary mismatch.
**Builder note:** the headline is generated. A user who never added a second agent should get
"You stayed loyal all year," which the sample profile does.

**6 — What you actually typed.** "You said 'slop' twenty times."
Ranked word list with counts. One real quoted prompt with date, repo and a one-line verdict.
Never exported. See open question 3 on quote selection.

**7 — What you reached for.** "You planned 219 times."
Skills ranked: brainstorming 219, subagent-driven-development 207, writing-plans 204,
finishing-a-development-branch 117, cloudflare 57.
Sub: "Your four most-reached-for skills are all about deciding what to build. Cloudflare, at
57, is the first one that actually builds anything."

**8 — Your builder personality.** "THE PLANNER." The hero card.
"You reached for brainstorming 219 times and writing-plans 204 times. Then eleven of your
fifty trails never left the planning phase, three of them just changing a background colour.
You plan beautifully. Starting is the hard part."
Two independent sources agree: skill counts and trail phases. The receipt block says so and
states "No ranking, no percentile, no time-saved estimate."
**Builder note:** needs a small title set with explicit trigger rules, computed from recap's
monthly series, skills, trail phases, the hour histogram and completion rate. Never from
`/me/sessions`, whose window is too narrow. Every title must name the figures that produced it.

**9 — Your 2026, in one card.** Six stat cells, personality line, handle, window, entire.com
mark. One toggle per stat including the handle. Download square and vertical.

**10 — How this was made.** A ledger mapping each card to its source, ending with the page's
own session id and model. "The session that designed this deck is itself a checkpoint in your
2026. It will show up in next year's."

## Visual direction

Reference: **ski-resort trail-map signage**, because Entire's vocabulary is already hiking
vocabulary. It should look printed to be nailed to a post.

- **Colour.** Slate ink `#0C0F12`, signage white `#F6F3EC`, one confident accent, trail-blaze
  orange `#FF4A17`. Route colours per card: blue-square `#2F6DF6`, green-circle `#0E5C44`,
  survey brass `#D9A441`, double-black `#5B2A7A`, deep pine `#123C33`. Committed dark, single theme.
- **Type.** Archivo at width 108-112 weight 900 for display, against JetBrains Mono for every
  number, label, proof line and quote. The jump between them is the whole typographic idea.
- **Texture.** A generated topographic contour field, canvas-drawn once, composited with
  `mix-blend-mode: overlay` at 50%.
- **Motion.** One orchestrated moment per card, replayed on arrival: headline wipe, staggered
  stat rows, histogram bars growing, numbers counting up, the trail blaze stamping on. All
  from a visible resting state, all disabled under `prefers-reduced-motion`.
- **Forbidden.** Gradient headline text, glassmorphism, emoji as icons, three even feature
  cards, accent rails, bounce easing, uniform radius and padding.

## Shipping shape

Target: `~/Desktop/entire-os/entire.io`, a pnpm monorepo. Read `AGENTS.md` and
`frontend/AGENTS.md` first; the frontend has firm conventions about route loaders owning
initial queries and components reading from the React Query cache.

- **Route:** a new authenticated route under `frontend/src/routes/_app/_authenticated/`,
  following the pattern in `home/index.tsx` (`createFileRoute`, `staticData.breadcrumb`,
  `createDocumentHead`, loader prefetch, `SuspenseQueryBoundary`).
- **Data:** reuse `frontend/src/data/activity/`, which already models `DailyContribution`,
  `HourlyContribution`, `RepoContribution` and `ContributionStats`, and already has the
  `queryOptions` pattern. Add Unwrapped's own derivations beside it rather than inside the
  components.
- **API:** none needed. `getApiV1MeRecapOptions` is already generated and typed.
- **Precompute:** word counts and the personality decision are precomputed per user against a
  fixed cutoff. Everything else can come from recap at load.
- **Share images:** rendered from the same tokens so the export matches the screen. Square and
  vertical. The export respects the toggles.
- **Auth:** the handle on your own deck comes from the session via `useAuthenticatedUser`,
  not an input. The prototype's username field is a prototype affordance: a public lookup by
  handle is wanted, but it reads public session data only and needs server work that does not
  exist yet. See "Whose data the deck can read".
- **Branch:** `lizzie/grok-integration` has uncommitted work. Build in a separate worktree off
  `origin/main` and do not touch that checkout.

## Left to the builder

- Share image rendering approach (server-side render versus canvas in the page).
- Precompute schedule and storage for the per-user profile.
- The personality title set beyond THE PLANNER, with trigger rules.
- Empty and thin states: a user with three sessions still needs a deck that is not sad.
- Analytics on the deck itself, if any.

## Decisions that are mine, not the user's

1. Peak session length uses `stats.continuity_hours`, not wall-clock session duration.
2. The 168 unattributed checkpoints are shown as their own band rather than hidden.
3. Streak uses the figure derived from recap's calendar (10), not `activity.stats.streak` (14).
4. Card 1 gives a checkpoints-per-active-day rate rather than naming specific rest days.
5. Sample data is stamped in four places rather than one banner.
6. The month-boundary mismatch (782 vs 779) is disclosed on the card rather than smoothed.

## Open questions

1. **Does Entire store a per-user IANA timezone?** Gates cards 3 and 4. Fallback is the
   browser's resolved zone, stated on the card.
2. **Are transcripts reachable from a server-side job for an arbitrary account?**
   `entire checkpoint explain --transcript` is a local CLI command. If transcript bodies are
   not reachable server-side, card 6 moves client-side or is cut. This also has a permission
   dimension: a per-user precompute means a backend job reading everyone's prompts, and
   whether that is opt-in or opt-out is a product and legal decision.
3. **Quote selection rule for card 6:** most recent, longest, or hand-picked before launch? An
   automatic rule can surface a prompt someone would rather not see again.
4. **Why do `activity.stats.streak` (14) and the recap-derived streak (10) disagree?** Not
   blocking, but someone on the API side should know.
