import { useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query"
import { useMemo } from "react"

import { SuspenseQueryBoundary } from "@/components/SuspenseQueryBoundary"
import { UnwrappedDeck, UnwrappedDeckSkeleton } from "@/components/UnwrappedDeck"
import { UNWRAPPED_USER } from "@/config"
import { resolveUnwrappedHandle } from "@/data/unwrappedHandle"
import { buildProfile, formatHoursWindowLabel } from "@/data/unwrappedProfile"
import {
  monthWindows,
  publicityMayBePartial,
  resolveTimezone,
  trailsMayBePartial,
  unwrappedActivityQueryOptions,
  unwrappedMonthQueryOptions,
  unwrappedTrailLikes,
  unwrappedTrailsQueryOptions,
  unwrappedUserSessionsQueryOptions,
  unwrappedWindowQueryOptions,
} from "@/data/unwrappedQueries"
import { UNWRAPPED_LABEL, UNWRAPPED_YEAR } from "@/data/unwrappedYear"
import { ApiError } from "@/lib/api/client"

/** The twelve month windows of the covered year. Constant, so it is built once. */
const YEAR_MONTHS = monthWindows(
  `${UNWRAPPED_YEAR}-01-01T00:00:00Z`,
  `${UNWRAPPED_YEAR}-12-31T23:59:59Z`,
)

export function App() {
  // Capped, not stretched. On a tall desktop window an uncapped card pools its content in the
  // middle of a lot of nothing; the cap keeps the sign poster-shaped and lets the page centre
  // it. On a phone the viewport is the smaller of the two, so nothing changes there.
  return (
    <main className="mx-auto flex h-dvh max-h-[46rem] w-full max-w-4xl flex-col px-4 pt-5 pb-6 sm:px-6">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-4">
        <h1 className="font-headline text-3xl text-default sm:text-4xl">Coding Agent Unwrapped</h1>
        <p className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
          {UNWRAPPED_LABEL}
        </p>
      </header>
      <SuspenseQueryBoundary
        pendingFallback={<UnwrappedDeckSkeleton />}
        renderError={(error, retry) => <LoadFailure error={error} retry={retry} />}
      >
        <UnwrappedBody />
      </SuspenseQueryBoundary>
    </main>
  )
}

/**
 * The one read that is allowed to fail the page. It names the cause where it can, because the
 * two likely ones need different fixes: an expired token is redeployed, an unreachable
 * upstream is waited out.
 */
function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  const detail = error instanceof ApiError ? error.detail : undefined
  return (
    <div role="alert" className="flex flex-1 flex-col justify-center gap-4">
      <p className="font-headline text-2xl text-default">Could not load the year.</p>
      <p className="max-w-prose font-mono text-sm leading-6 text-muted">
        {detail ?? "The recap read did not come back."}
      </p>
      <button
        type="button"
        onClick={retry}
        className="self-start border border-default px-3 py-1.5 font-mono text-xs text-default hover:bg-[var(--surface-muted)]"
      >
        Try again
      </button>
    </div>
  )
}

function UnwrappedBody() {
  const { data: recap } = useSuspenseQuery(unwrappedWindowQueryOptions(UNWRAPPED_YEAR))
  const monthRecaps = useSuspenseQueries({
    queries: YEAR_MONTHS.map((w) => unwrappedMonthQueryOptions(w)),
  })
  const { data: trails } = useSuspenseQuery(unwrappedTrailsQueryOptions())
  const { data: userSessions } = useSuspenseQuery(unwrappedUserSessionsQueryOptions())
  // One resolution, used for the read and printed on the hour cards, so the two cannot drift.
  const timezone = resolveTimezone()
  const { data: activity } = useSuspenseQuery(unwrappedActivityQueryOptions(timezone))

  const profile = useMemo(() => {
    // Each optional read is unwrapped once, here, so a card can never reach a figure without
    // passing the fact that its source is missing.
    const trailList = trails.ok ? trails.data : null
    const hours = activity.ok ? activity.data : null
    const sessionRead = userSessions.ok ? userSessions.data : null
    const sessionRows = sessionRead?.sessions ?? null
    return buildProfile({
      handle: resolveUnwrappedHandle(UNWRAPPED_USER),
      recap,
      months: YEAR_MONTHS.map((w, i) => ({
        label: w.label,
        month: w.since.slice(0, 7),
        recap: monthRecaps[i]!.data.ok ? monthRecaps[i]!.data.data : null,
      })),
      trails: trailList === null ? [] : unwrappedTrailLikes(trailList.items),
      trailsPartial: trailList !== null && trailsMayBePartial(trailList),
      trailsUnavailable: trailList === null,
      hourly: hours?.hourly_contributions ?? [],
      hourStats: hours ? { continuity_hours: hours.stats.continuity_hours } : undefined,
      hoursUnavailable: hours === null,
      // From the dates the response actually covers: the server caps checkpoints, so the
      // requested timeframe is not proof of coverage.
      hoursWindowLabel: formatHoursWindowLabel(hours?.hourly_contributions ?? []),
      timezone,
      publicitySessions: sessionRows ?? [],
      publicityUnavailable: sessionRead === null,
      publicityPartial: sessionRead !== null && publicityMayBePartial(sessionRead),
    })
  }, [recap, monthRecaps, trails, activity, userSessions, timezone])

  return <UnwrappedDeck profile={profile} />
}
