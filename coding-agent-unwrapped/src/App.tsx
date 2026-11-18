import { useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useState } from "react"

import { LandingPage } from "@/components/LandingPage"
import { SuspenseQueryBoundary } from "@/components/SuspenseQueryBoundary"
import { UnwrappedDeck, UnwrappedDeckSkeleton } from "@/components/UnwrappedDeck"
import { buildProfile, formatHoursWindowLabel } from "@/data/unwrappedProfile"
import {
  monthWindows,
  resolveTimezone,
  unwrappedActivityQueryOptions,
  unwrappedMonthQueryOptions,
  unwrappedWindowQueryOptions,
} from "@/data/unwrappedQueries"
import { UNWRAPPED_LABEL, UNWRAPPED_YEAR } from "@/data/unwrappedYear"
import { handleFromPath, pathForHandle } from "@/handle"
import { ApiError } from "@/lib/api/client"

/**
 * The deck refusing a handle it has no credential for. Not a fault: see the Worker's 501.
 */
export function isUnsupportedHandle(error: unknown): boolean {
  return error instanceof ApiError && error.status === 501
}

/** The twelve month windows of the covered year. Constant, so it is built once. */
const YEAR_MONTHS = monthWindows(
  `${UNWRAPPED_YEAR}-01-01T00:00:00Z`,
  `${UNWRAPPED_YEAR}-12-31T23:59:59Z`,
)

/**
 * The handle lives in the path, so a deck is a link somebody can send. This is the whole router:
 * read it on mount, push on submit, and listen for back and forward.
 */
function useHandleRoute(): [string | null, (handle: string | null) => void] {
  const [handle, setHandle] = useState(() => handleFromPath(window.location.pathname))

  useEffect(() => {
    const onPop = () => setHandle(handleFromPath(window.location.pathname))
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const navigate = useCallback((next: string | null) => {
    window.history.pushState(null, "", next === null ? "/" : pathForHandle(next))
    setHandle(next)
  }, [])

  return [handle, navigate]
}

export function App() {
  const [handle, navigate] = useHandleRoute()

  useEffect(() => {
    document.title = handle ? `@${handle} · Coding Agent Unwrapped` : "Coding Agent Unwrapped"
  }, [handle])

  if (handle === null) return <LandingPage onSubmit={(h) => navigate(h)} />
  return <DeckPage handle={handle} onBack={() => navigate(null)} />
}

function DeckPage({ handle, onBack }: { handle: string; onBack: () => void }) {
  return (
    // Capped, not stretched. On a tall desktop window an uncapped card pools its content in the
    // middle of a lot of nothing; the cap keeps the sign poster-shaped and lets the page centre
    // it. On a phone the viewport is the smaller of the two, so nothing changes there.
    <main className="mx-auto flex h-dvh max-h-[46rem] w-full max-w-4xl flex-col px-4 pt-5 pb-6 sm:px-6">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-4">
        <h1 className="font-headline text-2xl text-default sm:text-3xl">Coding Agent Unwrapped</h1>
        <p className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
          @{handle} · {UNWRAPPED_LABEL}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="ml-auto font-mono text-xs text-muted underline-offset-4 hover:text-default hover:underline"
        >
          Another year
        </button>
      </header>
      <SuspenseQueryBoundary
        // Remounting on the handle matters: without it React keeps the old deck's state, and a
        // reader who switches handles sees the previous account's card position and toggles.
        key={handle}
        pendingFallback={<UnwrappedDeckSkeleton />}
        // A 501 is this deck answering correctly, not failing, so it is not logged as a crash.
        shouldLog={(error) => !isUnsupportedHandle(error)}
        renderError={(error, retry) => (
          <LoadFailure error={error} retry={retry} handle={handle} onBack={onBack} />
        )}
      >
        <UnwrappedBody handle={handle} />
      </SuspenseQueryBoundary>
    </main>
  )
}

/**
 * The one read that is allowed to fail the page.
 *
 * 501 is its own screen, because it is not a failure: it is the honest answer that this deck
 * holds one account's credential and cannot read anybody else's year. Telling somebody their
 * deck "failed to load" when nothing failed would send them off reloading forever.
 */
function LoadFailure({
  error,
  retry,
  handle,
  onBack,
}: {
  error: Error
  retry: () => void
  handle: string
  onBack: () => void
}) {
  const detail = error instanceof ApiError ? error.detail : undefined

  if (isUnsupportedHandle(error)) {
    return (
      <div role="alert" className="flex flex-1 flex-col justify-center gap-5">
        <p className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
          Not available yet
        </p>
        <p className="font-headline text-3xl leading-tight text-default sm:text-4xl">
          No deck for @{handle} yet.
        </p>
        <p className="max-w-prose font-mono text-sm leading-6 text-muted">
          This site reads a year through one account's credential, and entire.com has no public,
          handle-keyed endpoint it could use to read somebody else's. That endpoint is designed but
          not built, so until it ships every handle but one answers exactly this, whether or not the
          account exists.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="self-start border border-default px-3 py-1.5 font-mono text-xs text-default hover:bg-[var(--surface-muted)]"
        >
          Try another username
        </button>
      </div>
    )
  }

  return (
    <div role="alert" className="flex flex-1 flex-col justify-center gap-4">
      <p className="font-headline text-2xl text-default">Could not load the year.</p>
      <p className="max-w-prose font-mono text-sm leading-6 text-muted">
        {detail ?? "The recap read did not come back."}
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={retry}
          className="border border-default px-3 py-1.5 font-mono text-xs text-default hover:bg-[var(--surface-muted)]"
        >
          Try again
        </button>
        <button
          type="button"
          onClick={onBack}
          className="px-3 py-1.5 font-mono text-xs text-muted hover:text-default"
        >
          Another username
        </button>
      </div>
    </div>
  )
}

function UnwrappedBody({ handle }: { handle: string }) {
  const { data: recap } = useSuspenseQuery(unwrappedWindowQueryOptions(handle, UNWRAPPED_YEAR))
  const monthRecaps = useSuspenseQueries({
    queries: YEAR_MONTHS.map((w) => unwrappedMonthQueryOptions(handle, w)),
  })
  // One resolution, used for the read and printed on the hour cards, so the two cannot drift.
  const timezone = resolveTimezone()
  const { data: activity } = useSuspenseQuery(unwrappedActivityQueryOptions(handle, timezone))

  const profile = useMemo(() => {
    // The optional read is unwrapped once, here, so a card can never reach a figure without
    // passing the fact that its source is missing.
    const hours = activity.ok ? activity.data : null
    return buildProfile({
      handle: `@${handle}`,
      recap,
      months: YEAR_MONTHS.map((w, i) => ({
        label: w.label,
        month: w.since.slice(0, 7),
        recap: monthRecaps[i]!.data.ok ? monthRecaps[i]!.data.data : null,
      })),
      hourly: hours?.hourly_contributions ?? [],
      hourStats: hours ? { continuity_hours: hours.stats.continuity_hours } : undefined,
      hoursUnavailable: hours === null,
      // From the dates the response actually covers: the server caps checkpoints, so the
      // requested timeframe is not proof of coverage.
      hoursWindowLabel: formatHoursWindowLabel(hours?.hourly_contributions ?? []),
      timezone,
    })
  }, [handle, recap, monthRecaps, activity, timezone])

  return <UnwrappedDeck profile={profile} />
}
