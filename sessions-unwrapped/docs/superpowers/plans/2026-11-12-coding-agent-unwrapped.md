# Coding Agent Unwrapped 2026 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship an authenticated, mobile-first, swipeable year-in-review deck at `/unwrapped` that tells a Entire user the story of their coding-agent year from their real session data, with a verifiable receipt under every number.

**Architecture:** A pure-functions data layer under `frontend/src/data/unwrapped/` derives everything from `GET /api/v1/me/recap` (already generated and typed as `getApiV1MeRecapOptions`), with `GET /api/v1/me/activity` used *only* for the hour-of-day axis. A route under `frontend/src/routes/_app/_authenticated/unwrapped/` prefetches in its loader per `frontend/AGENTS.md`, assembles one `UnwrappedProfile` object, and renders eleven presentational cards that read from it. No new API endpoint is needed.

**Tech Stack:** TypeScript, React, TanStack Router + Query, vitest (`frontend-jsdom` project), date-fns, Tailwind, the generated `@/gen/api-sdk` client.

**Spec:** `docs/superpowers/specs/2026-11-11-coding-agent-unwrapped-design.md`

**Reference prototype:** https://claude.ai/artifact/EUdipCK59AFVQghAxpX8hB — visual direction, card copy and motion. Source also at `~/Desktop/demos3idkman/sessions-unwrapped/entire-unwrapped.html`.

## Global Constraints

- **`recap` is the canonical source for every count, per-month figure and per-agent claim.** `activity.daily_contributions` and `activity.stats.tasks` are off-limits for this product. Charting `daily_contributions` as checkpoints inflates every month ~2.5x and reverses the per-agent result. Only `activity.hourly_contributions` may be read.
- **No invented numbers.** No rankings, percentiles, "top N%", "hours saved", or projections over untracked dates.
- **The covered window appears as plain text** on the cover card, the share card footer and every exported image. It is derived, never hardcoded.
- **Rest/idle days may only be derived from a zero-filled calendar** (`recap.daily`, 365 rows). Absence of a row is absence of data.
- **The hour cards come from a different (6-month) window than the rest of the deck** and must say so on the card.
- **Per-month buckets will not sum to the window total** (782 vs 779 for the reference account, UTC month boundaries). Disclose on the card; never silently reconcile.
- **Unattributed checkpoints** (`agents.unknown`, 168 for the reference account) get their own band. Never dropped, never reassigned.
- **The share card is private by default.** No repository name, project name, prompt text, trail title or session title may appear in an export unless its toggle is on.
- **Copy rule, from the spec's anti-goals:** no em dashes anywhere in UI copy, comments or commit messages. Use a colon, comma, parentheses, or two sentences.
- Peak session length uses `continuity_hours`, never `lastActivityAt - startedAt`.
- Streak is the value derived from `recap.daily`, not `activity.stats.streak`.

## Review Focus

Five conditions the spec implies that no card's happy path exercises. Each has a test pinned to the task that owns the code.

1. **A user with zero checkpoints.** `checkpoints / activeDays` divides by zero and the deck renders `NaN`. Expected: a designed empty state, no `NaN` anywhere. (Task 3, Task 10)
2. **A user with exactly one agent.** The card 5 headline "In September a second agent turned up" must not fire; expected "You stayed loyal all year" with no month named. (Task 4)
3. **A window shorter than one calendar month.** The per-month loop must produce one bucket, not zero and not a negative range. (Task 1)
4. **`since`/`until` supplied alone or reversed.** The API returns 400 "Invalid since/until (must be supplied together as ISO-8601, with since < until)". Expected: the query never constructs such a call. (Task 1)
5. **A user whose trails are all complete, or who has none.** The card 2 planning-trail joke has nothing to show. Expected: the card falls back without an empty quote block. (Task 5)

---

## Task 1: Recap window and per-month queries

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedQueries.ts`
- Create: `frontend/src/data/unwrapped/unwrappedQueries.test.ts`

**Interfaces:**
- Consumes: `getApiV1MeRecapOptions` from `@/gen/api-sdk/react-query.gen`, `GetApiV1MeRecapResponse` from `@/gen/api-sdk/types.gen`.
- Produces:
  - `type RecapResponse = GetApiV1MeRecapResponse`
  - `resolveTimezone(): string` — delegates to `getBrowserTimeZone()` from `@/lib/date`, falling back to `"UTC"`. Used by Task 7 for `/me/activity`, NOT by the recap calls below. **Do not call `Intl.DateTimeFormat` directly**; the repo lint rule `no-restricted-properties` bans it and points at `@/lib/date`.
  - `monthWindows(since: string, until: string): Array<{ label: string; since: string; until: string }>` — **full UTC calendar months** that overlap the bounds, not clipped to them; `label` is the single-letter month initial. Build them with `toUtcMonthKey` / `addMonthsToKey` / `toUtcDateKey` from `@/lib/date`, never with raw `Date.getMonth()` and friends, which the same lint rule bans.
  - `unwrappedWindowQueryOptions(year: number)` — one recap call for `year-01-01T00:00:00Z` to `year-12-31T23:59:59Z`.
  - `unwrappedMonthQueryOptions(window: { since: string; until: string })`

**`/me/recap` takes no `timezone` parameter.** Its query is `{ timeframe?, repo?, limit?, since?, until? }` and nothing else (`GetApiV1MeRecapData` in `frontend/src/gen/api-sdk/types.gen.ts`). Passing one is silently ignored by the API and is a type error against the generated client. Its `daily[]` buckets are therefore server-side, not in the viewer's zone, which Task 10's RhythmCard must disclose.

- [ ] **Step 1: Write the failing tests**

```ts
describe("monthWindows", () => {
  it("splits a multi-month span into UTC calendar months", () => {
    const w = monthWindows("2026-04-11T00:00:00Z", "2026-11-10T23:59:59Z")
    expect(w).toHaveLength(8)
    expect(w[0]).toMatchObject({ label: "A", since: "2026-04-01T00:00:00.000Z" })
    expect(w[7].until).toBe("2026-11-30T23:59:59.999Z")
  })

  it("returns exactly one bucket for a span inside one month", () => {
    expect(monthWindows("2026-04-11T00:00:00Z", "2026-04-20T00:00:00Z")).toHaveLength(1)
  })

  it("returns no buckets when until precedes since", () => {
    expect(monthWindows("2026-05-01T00:00:00Z", "2026-04-01T00:00:00Z")).toEqual([])
  })
})

describe("unwrappedWindowQueryOptions", () => {
  it("always sends since and until together with since before until", () => {
    const q = unwrappedWindowQueryOptions(2026)
    const { query } = q.queryKey[0] as { query: { since: string; until: string } }
    expect(new Date(query.since) < new Date(query.until)).toBe(true)
  })

  it("never sends a timezone, which this endpoint does not accept", () => {
    const { query } = unwrappedWindowQueryOptions(2026).queryKey[0] as { query: Record<string, unknown> }
    expect(query).not.toHaveProperty("timezone")
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedQueries.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement the four exports in `frontend/src/data/unwrapped/unwrappedQueries.ts`**

Build windows with date-fns `eachMonthOfInterval`, `startOfMonth`, `endOfMonth`, clipping the first and last to the supplied bounds. Wrap `getApiV1MeRecapOptions({ query: { timezone, since, until } })` for both query-options functions, and set `staleTime` to `5 * 60 * 1000` to match `userCheckpointsQueryOptions`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedQueries.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedQueries.ts frontend/src/data/unwrapped/unwrappedQueries.test.ts
git commit -m "feat(unwrapped): add recap window and per-month query options"
```

---

## Task 2: Calendar derivations

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedCalendar.ts`
- Create: `frontend/src/data/unwrapped/unwrappedCalendar.test.ts`

**Interfaces:**
- Consumes: `RecapResponse` from Task 1.
- Produces:
  - `interface UnwrappedWindow { firstDate: string; lastDate: string; totalDays: number; activeDays: number; idleDays: number }`
  - `deriveWindow(daily: RecapResponse["daily"]): UnwrappedWindow | null` — `null` when no row has `count > 0`.
  - `longestStreak(daily): { days: number; endedOn: string } | null`
  - `longestGap(daily): { days: number; endedOn: string } | null`
  - `busiestDay(daily): { date: string; count: number } | null`
  - `monthTotals(daily): Array<{ month: string; count: number }>`

Window bounds are the first and last dates with `count > 0`, not the first and last rows. Streak and gap are computed only *within* those bounds, so the zero-filled year's leading and trailing emptiness never counts as time off.

- [ ] **Step 1: Write the failing tests**

```ts
const daily = [
  { date: "2026-01-01", count: 0 },
  { date: "2026-04-11", count: 2 },
  { date: "2026-04-12", count: 0 },
  { date: "2026-04-13", count: 5 },
  { date: "2026-04-14", count: 1 },
  { date: "2026-12-31", count: 0 },
]

it("bounds the window to dates that actually have activity", () => {
  expect(deriveWindow(daily)).toEqual({
    firstDate: "2026-04-11", lastDate: "2026-04-14",
    totalDays: 4, activeDays: 3, idleDays: 1,
  })
})

it("returns null when nothing is active", () => {
  expect(deriveWindow([{ date: "2026-01-01", count: 0 }])).toBeNull()
})

it("counts the longest run of consecutive active days", () => {
  expect(longestStreak(daily)).toEqual({ days: 2, endedOn: "2026-04-14" })
})

it("ignores the zero-filled tail when measuring the longest gap", () => {
  expect(longestGap(daily)).toEqual({ days: 1, endedOn: "2026-04-12" })
})

it("finds the single busiest day", () => {
  expect(busiestDay(daily)).toEqual({ date: "2026-04-13", count: 5 })
})

it("totals by calendar month, omitting empty months", () => {
  expect(monthTotals(daily)).toEqual([{ month: "2026-04", count: 8 }])
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedCalendar.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement the six exports in `frontend/src/data/unwrapped/unwrappedCalendar.ts`**

Pure functions over the sorted `daily` array. No date parsing beyond the `YYYY-MM-DD` prefix; the rows are already one per calendar date.

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedCalendar.ts frontend/src/data/unwrapped/unwrappedCalendar.test.ts
git commit -m "feat(unwrapped): derive window, streaks and busiest day from the recap calendar"
```

---

## Task 3: Headline totals

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedTotals.ts`
- Create: `frontend/src/data/unwrapped/unwrappedTotals.test.ts`

**Interfaces:**
- Consumes: `RecapResponse` (Task 1), `UnwrappedWindow` (Task 2).
- Produces:
  - `interface UnwrappedTotals { checkpoints: number; sessions: number; repos: number; tokens: number; perActiveDay: number | null }`
  - `deriveTotals(recap: RecapResponse, window: UnwrappedWindow | null): UnwrappedTotals`

`perActiveDay` is `null` when `activeDays` is zero or `window` is null, never `NaN` and never `Infinity`. Rounded to one decimal otherwise. This is Review Focus item 1.

- [ ] **Step 1: Write the failing tests**

```ts
it("reads totals from recap summary and rounds the daily rate", () => {
  const t = deriveTotals(
    { summary: { me: { checkpoints: 779, sessions: 117, tokens: 96882403 }, repoCount: 45 } } as RecapResponse,
    { firstDate: "2026-04-11", lastDate: "2026-11-10", totalDays: 214, activeDays: 88, idleDays: 126 },
  )
  expect(t).toMatchObject({ checkpoints: 779, sessions: 117, repos: 45, perActiveDay: 8.9 })
})

it("returns null rather than NaN when there are no active days", () => {
  const t = deriveTotals(
    { summary: { me: { checkpoints: 0, sessions: 0, tokens: 0 }, repoCount: 0 } } as RecapResponse,
    null,
  )
  expect(t.perActiveDay).toBeNull()
  expect(Number.isNaN(t.checkpoints)).toBe(false)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedTotals.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `deriveTotals` in `frontend/src/data/unwrapped/unwrappedTotals.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedTotals.ts frontend/src/data/unwrapped/unwrappedTotals.test.ts
git commit -m "feat(unwrapped): derive headline totals with a safe per-active-day rate"
```

---

## Task 4: Agent series and the second-agent story

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedAgents.ts`
- Create: `frontend/src/data/unwrapped/unwrappedAgents.test.ts`

**Interfaces:**
- Consumes: `RecapResponse` (Task 1), the per-month responses from `unwrappedMonthQueryOptions`.
- Produces:
  - `interface AgentMonth { label: string; month: string; byAgent: Record<string, number>; total: number }`
  - `interface AgentStory { kind: "second-agent" | "loyal" | "none"; leadAgent: string | null; newcomer: string | null; arrivedMonth: string | null; leadTotal: number; newcomerTotal: number }`
  - `deriveAgentMonths(months: Array<{ label: string; month: string; recap: RecapResponse }>): AgentMonth[]`
  - `deriveAgentStory(months: AgentMonth[], windowRecap: RecapResponse): AgentStory`
  - `monthBucketDrift(months: AgentMonth[], windowRecap: RecapResponse): number` — months total minus window total, for the disclosure line.

`"second-agent"` requires a named agent (excluding `unknown`) with zero checkpoints in every month before some month M and non-zero from M onward, where **another named agent** was already active before M. Unknown-only earlier months do not qualify, because calling someone a second agent when the first months were unattributed would be inventing the first agent.

`"loyal"` means no supportable newcomer, whatever the number of named agents: `leadAgent` is then the named agent with the highest window total. `"none"` means no named agent has any checkpoints. An earlier draft said "one named agent total means loyal", which contradicted this task's own test that an agent present from the first month is not a newcomer, a case with two named agents. The test is right.

`unknown` stays in `byAgent` and `total` so the chart can draw its band, but is excluded from every story decision. This is Review Focus item 2.

- [ ] **Step 1: Write the failing tests**

```ts
it("detects a second agent arriving mid-window", () => {
  const story = deriveAgentStory(months /* claude every month, codex from Sep */, windowRecap)
  expect(story).toMatchObject({
    kind: "second-agent", leadAgent: "claude", newcomer: "codex", arrivedMonth: "2026-09",
    leadTotal: 481, newcomerTotal: 130,
  })
})

it("reports loyalty when only one named agent ever ran", () => {
  expect(deriveAgentStory(claudeOnlyMonths, claudeOnlyRecap)).toMatchObject({
    kind: "loyal", leadAgent: "claude", newcomer: null, arrivedMonth: null,
  })
})

it("does not treat an agent present from the first month as a newcomer", () => {
  expect(deriveAgentStory(bothFromStartMonths, bothRecap).kind).toBe("loyal")
})

it("keeps unknown out of the story but in the bands", () => {
  const [first] = deriveAgentMonths(rawMonths)
  expect(first.byAgent.unknown).toBe(1)
  expect(deriveAgentStory(rawMonths2, windowRecap).newcomer).not.toBe("unknown")
})

it("reports the month-bucket drift against the window total", () => {
  expect(monthBucketDrift(months, windowRecap)).toBe(3)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedAgents.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement the four exports in `frontend/src/data/unwrapped/unwrappedAgents.ts`**

Read `recap.agents[id].me.checkpoints`. Keep `unknown` in `byAgent` and `total` but exclude it from every story decision.

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedAgents.ts frontend/src/data/unwrapped/unwrappedAgents.test.ts
git commit -m "feat(unwrapped): derive the monthly agent series and second-agent story"
```

---

## Task 5: Trail phases and the planning-trail pick

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedTrails.ts`
- Create: `frontend/src/data/unwrapped/unwrappedTrails.test.ts`

**Interfaces:**
- Consumes: the trail list shape already used by `listMyProjectTrails` in `@/gen/api-sdk/sdk.gen` (`{ number, url, title, phase }`).
- Produces:
  - `interface TrailPhaseCounts { complete: number; building: number; planning: number }`
  - `countPhases(trails): TrailPhaseCounts`
  - `pickStalledTrails(trails, limit = 3): Array<{ number: number; url: string; title: string }>`

`pickStalledTrails` returns `phase === "planning"` trails whose titles have **three or more words**, shortest title first, capped at `limit`. The three-word floor keeps placeholder trails named `test` and `trail` out of the joke. Returns `[]` when nothing qualifies, which the card must handle without rendering an empty quote block. This is Review Focus item 5.

- [ ] **Step 1: Write the failing tests**

```ts
it("counts trails by phase", () => {
  expect(countPhases(trails)).toEqual({ complete: 26, building: 13, planning: 11 })
})

it("picks the shortest multi-word planning trails", () => {
  expect(pickStalledTrails(trails).map((t) => t.number)).toEqual([29, 45, 51])
})

it("excludes placeholder titles shorter than three words", () => {
  const picked = pickStalledTrails([
    { number: 59, url: "u", title: "test", phase: "planning" },
    { number: 29, url: "u", title: "make background red", phase: "planning" },
  ])
  expect(picked.map((t) => t.number)).toEqual([29])
})

it("returns nothing when every trail is complete", () => {
  expect(pickStalledTrails([{ number: 1, url: "u", title: "ship the thing", phase: "complete" }])).toEqual([])
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedTrails.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `countPhases` and `pickStalledTrails` in `frontend/src/data/unwrapped/unwrappedTrails.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedTrails.ts frontend/src/data/unwrapped/unwrappedTrails.test.ts
git commit -m "feat(unwrapped): count trail phases and pick the stalled planning trails"
```

---

## Task 6: Skills, labels and the builder personality

> Ordered after trails because `derivePersona` consumes `TrailPhaseCounts`, which Task 5 defines.

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedPersona.ts`
- Create: `frontend/src/data/unwrapped/unwrappedPersona.test.ts`

**Interfaces:**
- Consumes: `RecapResponse` (Task 1), `AgentStory` (Task 4), `TrailPhaseCounts` (Task 5).
- Produces:
  - `interface SkillCount { skill: string; count: number }`
  - `mergeSkills(recap: RecapResponse): SkillCount[]` — summed across agents, descending, ties broken by name.
  - `interface Persona { title: string; why: string; basis: string[] }`
  - `derivePersona(input: { skills: SkillCount[]; phases: TrailPhaseCounts; story: AgentStory; nightShare: number }): Persona`

Title rules, in priority order. Each must name the figures that produced it in `basis`:
- `THE PLANNER` — the #1 skill by count is planning-oriented, AND at least two of the top three are, AND at least one trail sits in `planning`. Planning-oriented means `brainstorming`, `writing-plans`, or any skill whose name (or its part after a `namespace:` prefix) ends `-plans`.
  An earlier draft said "the top two by count", which is factually false for the very account this title was built from: the reference skills rank brainstorming 219, subagent-driven-development 207, writing-plans 204, so the #2 slot is an execution skill. The rule above is the strictest reading that still fires for that account, and it requires corroboration from trail phases so the title never rests on skills alone.
- `THE SWITCH-HITTER` — `story.kind === "second-agent"` and the newcomer leads at least one month outright.
- `THE NIGHT SHIFT` — `nightShare >= 0.25`.
- `THE FINISHER` — `phases.complete / total >= 0.7`.
- `THE BUILDER` — fallback, always available.

- [ ] **Step 1: Write the failing tests**

```ts
it("sums skill counts across agents and ranks them", () => {
  expect(mergeSkills(recap)[0]).toEqual({ skill: "superpowers:brainstorming", count: 219 })
})

it("names the planner when planning skills lead and trails sit in planning", () => {
  const p = derivePersona({ skills: plannerSkills, phases: { complete: 26, building: 13, planning: 11 }, story: loyalStory, nightShare: 0.12 })
  expect(p.title).toBe("THE PLANNER")
  expect(p.basis).toContain("skills")
  expect(p.basis).toContain("trail-phases")
})

it("does not name the planner when no trail is in planning", () => {
  const p = derivePersona({ skills: plannerSkills, phases: { complete: 40, building: 0, planning: 0 }, story: loyalStory, nightShare: 0.12 })
  expect(p.title).not.toBe("THE PLANNER")
})

it("falls back to the builder when no rule fires", () => {
  expect(derivePersona({ skills: [], phases: { complete: 0, building: 1, planning: 0 }, story: noneStory, nightShare: 0 }).title).toBe("THE BUILDER")
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedPersona.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `mergeSkills` and `derivePersona` in `frontend/src/data/unwrapped/unwrappedPersona.ts`**

Evaluate the rules in the listed order and return on the first match.

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedPersona.ts frontend/src/data/unwrapped/unwrappedPersona.test.ts
git commit -m "feat(unwrapped): rank skills and derive the builder personality"
```

---

## Task 7: Hour histogram from the activity window

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedHours.ts`
- Create: `frontend/src/data/unwrapped/unwrappedHours.test.ts`

**Interfaces:**
- Consumes: `HourlyContribution` from `@/data/activity/activityTypes`, and a narrow local stats type.
- Produces:
  - `interface HourProfile { hours: number[]; peakHour: number; lateShare: number; midnightCount: number; firstEmptySmallHour: number | null; busiestLateHour: number | null; peakSessionHours: number | null }`
  - `deriveHours(hourly: Array<Pick<HourlyContribution, "hour" | "value">>, stats?: { continuity_hours: number }): HourProfile`

**There is no `ContributionStats` type on `origin/main`.** An earlier draft of this plan named one, because its author read `activityTypes.ts` in a different checkout that was on another branch. The real activity stats shape is flat (`types.gen.ts`, `GetApiV1MeActivityResponses`): `tasks`, `orchestration`, `iteration`, `throughput`, `continuity_hours`, `streak`, `current_streak`, `lifetime_streak`, `lifetime_current_streak`. There is no nested `continuity: { hours, streak, currentStreak }`. Take the narrowest input that does the job rather than adding a shared type, which would be outside this task's files.

`hours` is always length 24. `lateShare` covers hours 22 through 04 inclusive and is `0` when the total is zero, never `NaN`. `firstEmptySmallHour` scans 01 through 05 and is `null` when none is empty.

`peakSessionHours` comes from `stats.continuity.hours` and is `null` when `stats` is absent. It is the spec's "peak session length". **Never compute it from `lastActivityAt - startedAt`**, which is wall clock and reaches 264.7 hours on the reference account for a tab left open.

This is the only function in the data layer permitted to read `/me/activity`, and it may read only `hourly_contributions` and `stats.continuity`.

- [ ] **Step 1: Write the failing tests**

```ts
it("buckets 24 hours and finds the peak", () => {
  const p = deriveHours(hourly) // 424 at 16, 94 at 23, 0 at 04
  expect(p.hours).toHaveLength(24)
  expect(p.peakHour).toBe(16)
  expect(p.busiestLateHour).toBe(22)
  expect(p.firstEmptySmallHour).toBe(4)
})

it("computes the late share over hours 22 to 04", () => {
  expect(deriveHours(hourly).lateShare).toBeCloseTo(0.127, 3)
})

it("returns a zero share rather than NaN for an empty record", () => {
  const p = deriveHours([])
  expect(p.lateShare).toBe(0)
  expect(p.hours.every((h) => h === 0)).toBe(true)
  expect(p.peakSessionHours).toBeNull()
})

it("takes peak session length from continuity, not wall clock", () => {
  expect(deriveHours(hourly, { continuity_hours: 2.8 }).peakSessionHours).toBe(2.8)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedHours.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `deriveHours` in `frontend/src/data/unwrapped/unwrappedHours.ts`**

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedHours.ts frontend/src/data/unwrapped/unwrappedHours.test.ts
git commit -m "feat(unwrapped): derive the hour-of-day profile from the activity window"
```

---

## Task 8: Assemble the profile

**Files:**
- Create: `frontend/src/data/unwrapped/unwrappedProfile.ts`
- Create: `frontend/src/data/unwrapped/unwrappedProfile.test.ts`

**Interfaces:**
- Consumes: every `derive*` from Tasks 2 to 7.
- Produces:
  - `interface UnwrappedProfile { handle: string; window: UnwrappedWindow | null; windowLabel: string; totals: UnwrappedTotals; calendar: {...}; agentMonths: AgentMonth[]; story: AgentStory; monthDrift: number; skills: SkillCount[]; persona: Persona; trails: {...}; hours: HourProfile; hoursWindowLabel: string; isEmpty: boolean }`
  - `buildProfile(input: {...}): UnwrappedProfile`
  - `formatWindowLabel(window: UnwrappedWindow | null): string` — e.g. `"11 Apr to 10 Nov 2026"`, and `"no tracked activity"` when null.

`isEmpty` is true when `window` is null or `totals.checkpoints === 0`, and every card consumes it rather than deciding emptiness for itself.

- [ ] **Step 1: Write the failing tests**

```ts
it("formats the covered window from real bounds", () => {
  expect(formatWindowLabel({ firstDate: "2026-04-11", lastDate: "2026-11-10", totalDays: 214, activeDays: 88, idleDays: 126 }))
    .toBe("11 Apr to 10 Nov 2026")
})

it("marks a profile with no activity as empty", () => {
  expect(buildProfile(emptyInput).isEmpty).toBe(true)
  expect(formatWindowLabel(null)).toBe("no tracked activity")
})

it("carries the month drift through to the profile", () => {
  expect(buildProfile(referenceInput).monthDrift).toBe(3)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/data/unwrapped/unwrappedProfile.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `buildProfile` and `formatWindowLabel` in `frontend/src/data/unwrapped/unwrappedProfile.ts`**

Pure composition. No fetching here.

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/data/unwrapped/unwrappedProfile.ts frontend/src/data/unwrapped/unwrappedProfile.test.ts
git commit -m "feat(unwrapped): assemble the unwrapped profile from the derivations"
```

---

## Task 9: Route, deck shell and navigation

**Files:**
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/index.tsx`
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/UnwrappedDeck.tsx`
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/index.test.tsx`

**Interfaces:**
- Consumes: `unwrappedWindowQueryOptions`/`unwrappedMonthQueryOptions` (Task 1), `buildProfile` (Task 8), `useAuthenticatedUser` and `resolveDisplayName` from `@/app/auth/`, `SuspenseQueryBoundary`, `createDocumentHead`.
- Produces: `UnwrappedDeck({ profile }: { profile: UnwrappedProfile })`, rendering `<section>` per card with scroll-snap, progress segments, prev/next controls and a counter.

Follow `frontend/src/routes/_app/_authenticated/home/index.tsx`: `createFileRoute`, `staticData: { breadcrumb: "Unwrapped" }`, `head: () => createDocumentHead("Unwrapped")`, loader prefetch (not awaited for body queries), card components reading from the React Query cache. Motion must sit behind `prefers-reduced-motion` and every card must be readable with no JavaScript-driven animation.

- [ ] **Step 1: Write the failing test**

```tsx
it("renders one section per card and starts on the first", () => {
  render(<UnwrappedDeck profile={referenceProfile} />)
  expect(screen.getAllByRole("region")).toHaveLength(11)
  expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 11")
})

it("advances to the next card", async () => {
  render(<UnwrappedDeck profile={referenceProfile} />)
  await userEvent.click(screen.getByRole("button", { name: /next card/i }))
  expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("02 / 11")
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/routes/_app/_authenticated/unwrapped/index.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement the route and `UnwrappedDeck`**

The loader prefetches the window query and the per-month queries. The deck owns only navigation state; each card is a child component receiving `profile`.

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/routes/_app/_authenticated/unwrapped/
git commit -m "feat(unwrapped): add the authenticated unwrapped route and deck shell"
```

---

## Task 10: The eleven cards

**Files:**
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/cards/` (one component per card, named `CoverCard`, `YearCard`, `TrailsCard`, `RhythmCard`, `NightCard`, `AgentsCard`, `WordsCard`, `SkillsCard`, `PersonaCard`, `ShareCard`, `ColophonCard`)
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/cards/cards.test.tsx`

**Interfaces:**
- Consumes: `UnwrappedProfile` (Task 8).
- Produces: eleven named exports, each `({ profile }: { profile: UnwrappedProfile }) => JSX.Element`.

Copy, visual direction and motion come from the spec's "The cards" and "Visual direction" sections and the reference prototype. Every card renders a proof line naming its source. `RhythmCard` states the mixed-window disclosure; `AgentsCard` states the unattributed band and the `monthDrift` figure.

- [ ] **Step 1: Write the failing tests**

```tsx
it("shows the covered window verbatim on the cover", () => {
  render(<CoverCard profile={referenceProfile} />)
  expect(screen.getByText(/11 Apr to 10 Nov 2026/)).toBeInTheDocument()
})

it("discloses the mixed window on the rhythm card", () => {
  render(<RhythmCard profile={referenceProfile} />)
  expect(screen.getByText(/activity window/i)).toBeInTheDocument()
})

it("discloses the month bucket drift on the agents card", () => {
  render(<AgentsCard profile={referenceProfile} />)
  expect(screen.getByText(/782/)).toBeInTheDocument()
})

it("renders no quote block when no trail is stalled", () => {
  render(<TrailsCard profile={allCompleteProfile} />)
  expect(screen.queryByTestId("stalled-trails")).not.toBeInTheDocument()
})

it("renders an empty state instead of NaN for a user with no activity", () => {
  render(<YearCard profile={emptyProfile} />)
  expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/routes/_app/_authenticated/unwrapped/-components/cards/cards.test.tsx`
Expected: FAIL

- [ ] **Step 3: Implement the eleven card components**

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/routes/_app/_authenticated/unwrapped/-components/cards/
git commit -m "feat(unwrapped): add the eleven unwrapped cards"
```

---

## Task 11: Share card, privacy toggles and export

**Files:**
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/ShareComposer.tsx`
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/shareFields.ts`
- Create: `frontend/src/routes/_app/_authenticated/unwrapped/-components/shareFields.test.ts`

**Interfaces:**
- Consumes: `UnwrappedProfile` (Task 8).
- Produces:
  - `type ShareFieldId = "handle" | "checkpoints" | "activeDays" | "trails" | "streak" | "repos" | "peakHour" | "persona"`
  - `const SHARE_FIELDS: Array<{ id: ShareFieldId; label: string; defaultOn: boolean }>`
  - `buildSharePayload(profile, enabled: Set<ShareFieldId>): Array<{ label: string; value: string }>`
  - `ShareComposer({ profile })` rendering the card, a toggle per field, and square/vertical export buttons.

`buildSharePayload` must never emit a repository name, project name, trail title, prompt text or session title regardless of which toggles are on. This is the export boundary from the spec and it is enforced here, not in the component.

- [ ] **Step 1: Write the failing tests**

```ts
it("omits fields whose toggle is off", () => {
  const p = buildSharePayload(referenceProfile, new Set(["checkpoints"]))
  expect(p.map((f) => f.label)).toEqual(["checkpoints"])
})

it("never emits repository or trail names even with every field on", () => {
  const all = new Set(SHARE_FIELDS.map((f) => f.id))
  const text = JSON.stringify(buildSharePayload(referenceProfile, all))
  expect(text).not.toMatch(/demos3idkman|sf-voter-guides|background red/)
})

it("always carries the covered window", () => {
  expect(JSON.stringify(buildSharePayload(referenceProfile, new Set()))).toContain("11 Apr to 10 Nov 2026")
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm --dir frontend exec vitest run --project frontend-jsdom src/routes/_app/_authenticated/unwrapped/-components/shareFields.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement `shareFields.ts` and `ShareComposer.tsx`**

Render the export at 1080x1080 and 1080x1920 from the same tokens as the on-screen card. Choose the rendering approach (canvas in page versus a server-side render) per the spec's "Left to the builder".

- [ ] **Step 4: Run tests to verify they pass**

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add frontend/src/routes/_app/_authenticated/unwrapped/-components/
git commit -m "feat(unwrapped): add the share composer with per-field privacy toggles"
```

---

## Task 12: Full verification pass

**Files:** none created.

- [ ] **Step 1: Run the full frontend suite**

Run: `pnpm --dir frontend test:run`
Expected: PASS, no new failures against the pre-task baseline.

- [ ] **Step 2: Typecheck**

Run: `pnpm --dir frontend typecheck`
Expected: no errors.

- [ ] **Step 3: Lint and format**

Run: `pnpm --dir frontend lint && pnpm --dir frontend format:check`
Expected: clean.

- [ ] **Step 4: Grep for the forbidden unit and for em dashes**

Run: `grep -rn "daily_contributions\|stats.tasks" frontend/src/data/unwrapped frontend/src/routes/_app/_authenticated/unwrapped; grep -rn "—" frontend/src/data/unwrapped frontend/src/routes/_app/_authenticated/unwrapped`
Expected: no matches for either.

- [ ] **Step 5: Commit**

```bash
git commit --allow-empty -m "chore(unwrapped): full verification pass"
```

---

## Notes for the executor

- **Worktree.** `lizzie/grok-integration` has uncommitted work. Create an isolated worktree off `origin/main` via `superpowers:using-git-worktrees` before Task 1 and do not touch that checkout.
- **Read first:** `AGENTS.md`, `frontend/AGENTS.md`. The frontend has firm rules about route loaders owning initial queries and components reading from the cache rather than initiating fetches.
- **Reference data for fixtures.** The spec's tables carry the reference account's real figures: 779 checkpoints, 117 sessions, 45 repos, 88 active days of 214, window 11 Apr to 10 Nov 2026, agents claude 481 / codex 130 / unknown 168, skills brainstorming 219 / subagent-driven-development 207 / writing-plans 204, trails 26 complete / 13 building / 11 planning. Use them as test fixtures so the tests fail loudly if a derivation drifts.
- **Open questions in the spec that may change Tasks 7 and 10.** Whether Entire stores a per-user IANA timezone (Task 1 falls back to the browser zone, which the rhythm card must state), and whether transcripts are reachable server-side at all. The words card (card 6 in the deck, `WordsCard` in Task 10) depends on the latter; if transcripts are not reachable, build it against an empty source and let it render its own absent state rather than blocking the deck.
