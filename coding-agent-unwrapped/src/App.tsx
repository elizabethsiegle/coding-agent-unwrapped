import { useSuspenseQueries, useSuspenseQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"

import { LandingPage } from "@/components/LandingPage"
import { SuspenseQueryBoundary } from "@/components/SuspenseQueryBoundary"
import { UnwrappedDeck, UnwrappedDeckSkeleton } from "@/components/UnwrappedDeck"
import { viewerQueryOptions, type Viewer } from "@/data/session"
import { buildProfile, formatHoursWindowLabel } from "@/data/unwrappedProfile"
import {
  monthWindows,
  resolveTimezone,
  unwrappedActivityQueryOptions,
  unwrappedMonthQueryOptions,
  unwrappedWindowQueryOptions,
} from "@/data/unwrappedQueries"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"
import { ApiError } from "@/lib/api/client"

/** The twelve month windows of the covered year. Constant, so it is built once. */
const YEAR_MONTHS = monthWindows(
  `${UNWRAPPED_YEAR}-01-01T00:00:00Z`,
  `${UNWRAPPED_YEAR}-12-31T23:59:59Z`,
)

/** A read that needs a sign-in the visitor does not have. Not a fault: they just signed out. */
export function needsSignIn(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

export function App() {
  // The callback puts any failure in the query string rather than in a flash message, so a
  // refresh does not resurrect an error the visitor has already read and moved past.
  const [signInError] = useState(() => new URLSearchParams(window.location.search).get("error"))

  return (
    <SuspenseQueryBoundary
      pendingFallback={<Booting />}
      renderError={() => <LandingPage signInAvailable={false} error="bad_callback" />}
    >
      <Routed signInError={signInError} />
    </SuspenseQueryBoundary>
  )
}

function Routed({ signInError }: { signInError: string | null }) {
  const { data: viewer } = useSuspenseQuery(viewerQueryOptions())

  useEffect(() => {
    document.title = viewer.handle
      ? `@${viewer.handle} — Coding Agent Unwrapped`
      : "Coding Agent Unwrapped"
  }, [viewer.handle])

  if (!viewer.handle) {
    return (
      <LandingPage
        signInAvailable={viewer.signInAvailable}
        signInProblem={viewer.signInProblem}
        error={signInError}
      />
    )
  }
  return <DeckPage viewer={viewer} handle={viewer.handle} />
}

/** Holds the page's shape for the one read that happens before anything can be drawn. */
function Booting() {
  return (
    <main className="mx-auto flex h-dvh max-h-[46rem] w-full max-w-4xl flex-col px-4 pt-5 pb-6 sm:px-6">
      <div className="pb-4">
        <div className="h-8 w-72 bg-skeleton" />
      </div>
      <UnwrappedDeckSkeleton />
    </main>
  )
}

function DeckPage({ viewer, handle }: { viewer: Viewer; handle: string }) {
  // In owner mode nobody signed in, so "Sign out" would offer to end a session that does not
  // exist. What a reader actually wants there is their own year.
  const owned = viewer.mode === "owner"
  const signInAvailable = viewer.signInAvailable

  return (
    <main className="mx-auto flex h-dvh max-h-[46rem] w-full max-w-4xl flex-col px-4 pt-5 pb-6 sm:px-6">
      <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1 pb-4">
        <h1 className="font-sign text-lede leading-none font-semibold tracking-tight text-default uppercase">
          Coding Agent Unwrapped
        </h1>
        {/* Was "@handle · Unwrapped 2026" in tracked capitals. A middle-dot meta string is
            template chrome; the handle is the one thing here worth reading, so it is set as
            data and the year lives on the cover, which is the card that announces it. */}
        <p className="font-mono text-legend text-muted">@{handle}</p>
        <span className="ml-auto flex items-baseline gap-4">
          {owned ? (
            signInAvailable ? (
              <a
                href="/auth/login"
                className="font-mono text-note text-muted underline-offset-4 hover:text-default hover:underline"
              >
                See your own year
              </a>
            ) : null
          ) : (
            <a
              href="/auth/logout"
              className="font-mono text-note text-muted underline-offset-4 hover:text-default hover:underline"
            >
              Sign out
            </a>
          )}
        </span>
      </header>
      <SuspenseQueryBoundary
        // Remounting on the handle matters: without it React keeps the old deck's state, and
        // somebody signing in after a sign-out sees the previous card position and toggles.
        key={handle}
        pendingFallback={<UnwrappedDeckSkeleton />}
        // A 401 is this deck asking for a sign-in, not a crash.
        shouldLog={(error) => !needsSignIn(error)}
        renderError={(error, retry) => <LoadFailure error={error} retry={retry} />}
      >
        <UnwrappedBody handle={handle} />
      </SuspenseQueryBoundary>
    </main>
  )
}
/** The one read that is allowed to fail the page. */
function LoadFailure({ error, retry }: { error: Error; retry: () => void }) {
  const detail = error instanceof ApiError ? error.detail : undefined

  if (needsSignIn(error)) {
    return (
      <div role="alert" className="flex flex-1 flex-col justify-center gap-5">
        <p className="font-headline text-sign leading-tight text-default">
          That sign-in has expired.
        </p>
        <p className="max-w-prose font-mono text-body leading-6 text-muted">
          {detail ?? "Sign in again to read your year."}
        </p>
        <a
          href="/auth/login"
          className="self-start border border-default px-3 py-1.5 font-mono text-note text-default hover:bg-[var(--surface-muted)]"
        >
          Sign in again
        </a>
      </div>
    )
  }

  return (
    <div role="alert" className="flex flex-1 flex-col justify-center gap-4">
      <p className="font-headline text-lede text-default">Could not load the year.</p>
      <p className="max-w-prose font-mono text-body leading-6 text-muted">
        {detail ?? "The recap read did not come back."}
      </p>
      <button
        type="button"
        onClick={retry}
        className="self-start border border-default px-3 py-1.5 font-mono text-note text-default hover:bg-[var(--surface-muted)]"
      >
        Try again
      </button>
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
