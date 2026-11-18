import { queryOptions } from "@tanstack/react-query"

import type {
  ActivityResponse,
  ProjectTrailsResponse,
  RecapResponse,
  UserSessionsResponse,
} from "@/data/apiTypes"
import { request } from "@/lib/api/client"
import { addMonthsToKey, getBrowserTimeZone, toUtcMonthKey } from "@/lib/date"

import type { TrailLike } from "./unwrappedTrails"

export type { ActivityResponse, RecapResponse }

/**
 * Where the deck's figures come from in this deployment.
 *
 * On entire.com the page rode the signed-in browser session and read the
 * `/api/v1/cache/user/*` endpoints. Standing on its own origin it has no such session, so it
 * calls this Worker instead (worker/index.ts), which holds an Entire token and spends it on
 * `/api/v1/me/recap` and `/api/v1/me/activity`. Same figures, same account; the credential is
 * the only thing that changed.
 *
 * Two of the five reads did not survive the move. `/me/project-trails` and the user-sessions
 * endpoint are guarded by `requireAuth` on a router mounted ahead of the bearer one, so a token
 * is answered 401 there however it is presented. Both were already optional reads, and both now
 * resolve unavailable without a request: see UNREACHABLE_WITH_TOKEN below.
 */
const RECAP_PATH = "/api/recap"
const ACTIVITY_PATH = "/api/activity"

export interface RecapWindow {
  label: string
  since: string
  until: string
}

const STALE_TIME = 5 * 60 * 1000
const MONTH_INITIALS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]

export function resolveTimezone(): string {
  try {
    return getBrowserTimeZone() || "UTC"
  } catch {
    return "UTC"
  }
}

/**
 * Splits [since, until] into the UTC calendar months that overlap it (whole months, not
 * clipped to the bounds). Labels are single-letter month initials and intentionally
 * collide (March/May, June/July, April/August).
 * Returns [] when the bounds are invalid or until <= since.
 */
export function monthWindows(since: string, until: string): RecapWindow[] {
  const start = new Date(since)
  const end = new Date(until)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) return []

  const lastKey = toUtcMonthKey(end)
  const windows: RecapWindow[] = []
  for (let key = toUtcMonthKey(start); key <= lastKey; key = addMonthsToKey(key, 1)) {
    const monthStart = new Date(`${key}-01T00:00:00.000Z`)
    const nextStart = new Date(`${addMonthsToKey(key, 1)}-01T00:00:00.000Z`)
    windows.push({
      label: MONTH_INITIALS[Number(key.slice(5, 7)) - 1]!,
      since: monthStart.toISOString(),
      until: new Date(nextStart.getTime() - 1).toISOString(),
    })
  }
  return windows
}

/**
 * The outcome of a read the deck can do without.
 *
 * Four reads sit behind this page, and three of them are parts of it rather than the page
 * itself: the trail list, the hour rows, and one recap call per month. Every one of those is a
 * read somebody's account can legitimately refuse. A trail list comes back 403 for an account
 * whose projects live somewhere this session cannot see; /me/activity rejects a time zone it
 * does not recognise; any one month of twelve can time out. Behind a single suspense boundary,
 * a `useSuspenseQuery` on any of them throws, and the whole year renders as "Could not load
 * your year" for someone whose year loaded fine.
 *
 * So these reads resolve to an outcome instead of throwing, and the cards that draw on a
 * missing one say it is missing rather than printing a zero nobody measured. Only the window
 * recap may still fail the page: without it there are no figures to show at all.
 *
 * A failed read is not retried. Nothing here throws, so React Query's retry never fires, and
 * the deck prefers to render now and name the gap over holding the whole page for a read it
 * can live without.
 */
export type OptionalRead<T> = { ok: true; data: T } | { ok: false }

/**
 * Suffix on an optional read's cache key, so these entries never collide with a plain read of
 * the same URL from another route. The outcome wrapper means the cached value has a different
 * shape from everything the generated options put under the generated key.
 */
const OPTIONAL_KEY = "unwrapped-optional"

function optionalReadOptions<T>(
  key: readonly unknown[],
  read: (signal: AbortSignal) => Promise<{ data?: T }>,
) {
  const queryKey = [...key, OPTIONAL_KEY]
  return queryOptions({
    queryKey,
    queryFn: async ({ signal, client }): Promise<OptionalRead<T>> => {
      try {
        const { data } = await read(signal)
        if (data !== undefined) return { ok: true, data }
      } catch {
        // A rejected request, an aborted one, a response the client could not parse: the card
        // that wanted this says so either way, and none of them is the page's problem.
      }
      // Because a failed read resolves rather than throws, React Query treats it as fresh data
      // and writes it over whatever was cached. On a background refetch that would wipe figures
      // already on screen and silently recompute the persona underneath the reader, which
      // frontend/AGENTS.md forbids: keep rendering cached data when a background refetch fails.
      // A previous success therefore stands until a later read actually succeeds.
      const cached = client.getQueryData<OptionalRead<T>>(queryKey)
      return cached?.ok === true ? cached : { ok: false }
    },
    staleTime: STALE_TIME,
  })
}

/**
 * A read this deployment cannot make.
 *
 * `/me/project-trails` and the user-sessions endpoint are both guarded by `requireAuth`, on a
 * router mounted ahead of the bearer-auth one so that its session check wins. A token gets 401
 * there, every time, so asking would spend a round trip to learn what is already known.
 *
 * This resolves to the same `{ ok: false }` a failed request would have produced, which is
 * what the cards already handle: they say the figure is unavailable rather than print a zero.
 * Restoring either card means giving the Worker a browser session, not a wider token.
 */
const UNREACHABLE_WITH_TOKEN = async (): Promise<{ data?: never }> => ({})

// Recap accepts no timezone parameter (its daily buckets are server-side).
function recapKey(since: string, until: string) {
  return [{ _id: "recap", since, until }] as const
}

async function fetchRecap(since: string, until: string, signal?: AbortSignal) {
  const query = `since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
  return await request<RecapResponse>(`${RECAP_PATH}?${query}`, { signal })
}

/** The one read the deck cannot do without, so the only one still allowed to throw. */
export function unwrappedWindowQueryOptions(year: number) {
  const since = `${year}-01-01T00:00:00Z`
  const until = `${year}-12-31T23:59:59Z`
  return queryOptions({
    queryKey: recapKey(since, until),
    queryFn: ({ signal }) => fetchRecap(since, until, signal),
    staleTime: STALE_TIME,
  })
}

/** One month of the year. Optional: a month that does not load is a bar the chart omits. */
export function unwrappedMonthQueryOptions(window: { since: string; until: string }) {
  return optionalReadOptions(recapKey(window.since, window.until), async (signal) => ({
    data: await fetchRecap(window.since, window.until, signal),
  }))
}

type ActivityTimeframe =
  "last-7-days" | "last-30-days" | "last-3-months" | "last-6-months" | "last-12-months"

// The hourly read has a fixed server-side window. The label is keyed by the timeframe value
// sent in the request, so the two cannot drift apart.
const ACTIVITY_TIMEFRAME = "last-6-months" satisfies ActivityTimeframe
/** Row cap sent upstream. The Worker clamps to the same ceiling, so neither side can widen it. */
const ACTIVITY_LIMIT = 2000
// The server caps aggregation at this many checkpoints, so the requested timeframe is only an
// upper bound on coverage. The real coverage is read from the response dates.

// The only permitted activity read: hourly_contributions and stats.continuity_hours.
// Its key carries the browser timezone, so the server cannot prefetch it. The URL and the row
// cap come from data/activity/userActivitySeries.ts, which reads the same endpoint for Home.
export function unwrappedActivityQueryOptions(timezone: string) {
  return optionalReadOptions(
    [{ _id: "activity", timezone, timeframe: ACTIVITY_TIMEFRAME }] as const,
    async (signal) => ({
      data: await request<ActivityResponse>(
        `${ACTIVITY_PATH}?timeframe=${ACTIVITY_TIMEFRAME}` +
          `&timezone=${encodeURIComponent(timezone)}&limit=${ACTIVITY_LIMIT}`,
        { signal },
      ),
    }),
  )
}

// The endpoint is a bounded first-page summary (max 100, no cursor exposed), so it can never be
// proven complete from the client.
export const TRAILS_PAGE_SIZE = 100

/** True when the trail list may be truncated. Counts from a partial list are not totals. */
export function trailsMayBePartial(response: ProjectTrailsResponse): boolean {
  return response.partial.length > 0 || response.items.length >= TRAILS_PAGE_SIZE
}

/**
 * Keyed inside the project-trail family, so the existing invalidation contract reaches it.
 * `projectTrailMutations` invalidates `projectTrailKeys.recentList()` and `projectTrailKeys.all`
 * after an edit, and React Query matches by key prefix: keyed outside that family, this read
 * kept its own snapshot for the full five-minute freshness window, so editing a trail and
 * coming back to the deck showed phase counts and a persona computed from the stale copy.
 */
export function unwrappedTrailsQueryOptions() {
  return optionalReadOptions<ProjectTrailsResponse>(
    ["me-project-trails", TRAILS_PAGE_SIZE] as const,
    UNREACHABLE_WITH_TOKEN,
  )
}

/**
 * The caller's own sessions, read only for the visibility split behind the publicity card.
 *
 * Its window is the endpoint's own and is NOT the deck's window: recap covers a whole calendar
 * year, this covers the last six months and is capped at 1000 rows. Mixing the two silently is
 * exactly the mistake the design spec's "do not silently mix windows" rule exists to stop, so
 * the card states its window and compares nothing across the two.
 *
 * Optional, like the trail and hour reads: a deck whose visibility split did not load still has
 * a year to show.
 */
export const PUBLICITY_TIMEFRAME = "last-6-months" as const
export const PUBLICITY_LIMIT = 1000
export const PUBLICITY_WINDOW_LABEL = "your last six months"

export function unwrappedUserSessionsQueryOptions() {
  return optionalReadOptions<UserSessionsResponse>(
    ["user-sessions", PUBLICITY_TIMEFRAME, PUBLICITY_LIMIT] as const,
    UNREACHABLE_WITH_TOKEN,
  )
}

/**
 * True when the visibility read may be truncated, so its counts are a sample and not totals.
 * The endpoint caps rows, exposes no cursor, and a full page is the only signal of a cut-off
 * list, exactly as `trailsMayBePartial` reads the trail list.
 */
export function publicityMayBePartial(response: UserSessionsResponse): boolean {
  return response.sessions.length >= PUBLICITY_LIMIT
}

export function unwrappedTrailLikes(items: ProjectTrailsResponse["items"]): TrailLike[] {
  return items.map((t) => ({
    id: t.id,
    number: t.number,
    title: t.title,
    phase: t.phase,
    url: `/${t.project.reference.forge}/${t.project.reference.project}/-/trails/${t.number}`,
  }))
}
