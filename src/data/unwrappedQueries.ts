import { queryOptions } from "@tanstack/react-query"

import type { ActivityResponse, RecapResponse } from "@/data/apiTypes"
import { request } from "@/lib/api/client"
import { addMonthsToKey, getBrowserTimeZone, toUtcMonthKey } from "@/lib/date"

export type { ActivityResponse, RecapResponse }

/**
 * Where the deck's figures come from.
 *
 * On entire.com the page rode the signed-in browser session and read the
 * `/api/v1/cache/user/*` endpoints. Standing on its own origin it has its own sign-in instead:
 * the visitor authorises this deck against the Entire login server, the Worker keeps their
 * token, and these reads go through it to `/api/v1/me/recap` and `/api/v1/me/activity`.
 *
 * So no read here names a user. `/me/...` means whoever is signed in, which is the only way
 * this works for more than one person: those endpoints report on the holder of the credential
 * and take no user parameter.
 *
 * Those two are the whole surface the cards draw on. A trail list and the user-sessions read
 * used to sit here as well; on entire.com both are guarded by `requireAuth` on a router mounted
 * ahead of the bearer one, so a token is answered 401 there however it is presented, and their
 * cards were removed rather than left to render an unavailable state on every visit.
 *
 * `/me/project-trails` on the regional API is a different matter and does answer a bearer
 * token. The command pane reads it through `/api/trails`; no card does.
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
 * Two kinds of read sit behind this page that are parts of it rather than the page itself: the
 * hour rows, and one recap call per month. Either is a read somebody's account can legitimately
 * refuse. /me/activity rejects a time zone it does not recognise; any one month of twelve can
 * time out. Behind a single suspense boundary, a `useSuspenseQuery` on either throws, and the
 * whole year renders as "Could not load your year" for someone whose year loaded fine.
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

// Recap accepts no timezone parameter (its daily buckets are server-side).
//
// The handle is in the key but NOT in the URL. The Worker decides whose year this is from the
// session cookie, so sending a handle would be decoration at best and a lie at worst. It stays
// in the key because the cache outlives a sign-out: without it, signing in as somebody else
// would redraw the deck from the previous visitor's cached figures.
function recapKey(handle: string, since: string, until: string) {
  return [{ _id: "recap", handle, since, until }] as const
}

async function fetchRecap(since: string, until: string, signal?: AbortSignal) {
  const query = `since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
  return await request<RecapResponse>(`${RECAP_PATH}?${query}`, { signal })
}

/** The one read the deck cannot do without, so the only one still allowed to throw. */
export function unwrappedWindowQueryOptions(handle: string, year: number) {
  const since = `${year}-01-01T00:00:00Z`
  const until = `${year}-12-31T23:59:59Z`
  return queryOptions({
    queryKey: recapKey(handle, since, until),
    queryFn: ({ signal }) => fetchRecap(since, until, signal),
    staleTime: STALE_TIME,
  })
}

/** One month of the year. Optional: a month that does not load is a bar the chart omits. */
export function unwrappedMonthQueryOptions(
  handle: string,
  window: { since: string; until: string },
) {
  return optionalReadOptions(recapKey(handle, window.since, window.until), async (signal) => ({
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
export function unwrappedActivityQueryOptions(handle: string, timezone: string) {
  return optionalReadOptions(
    [{ _id: "activity", handle, timezone, timeframe: ACTIVITY_TIMEFRAME }] as const,
    async (signal) => ({
      data: await request<ActivityResponse>(
        `${ACTIVITY_PATH}?timeframe=${ACTIVITY_TIMEFRAME}` +
          `&timezone=${encodeURIComponent(timezone)}&limit=${ACTIVITY_LIMIT}`,
        { signal },
      ),
    }),
  )
}
