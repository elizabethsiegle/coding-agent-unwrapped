import { trailTotal } from "@/data/unwrappedTrails"

import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

/** Trails live on entire.com; this deck does not host them. */
const ENTIRE_ORIGIN = "https://entire.com"

export function TrailsCard({ profile }: UnwrappedCardProps) {
  const { phases, stalled, isPartial, isUnavailable } = profile.trails
  const total = trailTotal(phases)
  const atLeast = isPartial ? "At least " : ""
  // Closed trails are part of the total the user can count in their own list, so the card says
  // what happened to them rather than leaving them as the gap between the total and the other
  // three figures.
  const closedSentence =
    phases.closed === 0 ? "" : ` ${phases.closed} ${phases.closed === 1 ? "was" : "were"} closed.`

  return (
    <CardFrame
      label="Trails"
      index={2}
      mark="circle"
      colour="green"
      proof={
        <span data-testid="trails-proof">
          {isUnavailable
            ? "Your trail list did not come back on this visit, so this card counts nothing. Zeros here would be a count nobody took: the trails may well be there."
            : isPartial
              ? "Counted from your trail list by phase, never by status. Every phase is counted, closed ones included. That list comes back as a bounded first page with no cursor, so it may be truncated: read these as floors, not totals."
              : "Counted from your trail list by phase, never by status: every trail can sit at status open, so status carries no signal. Every phase is counted, closed ones included. The list was not flagged as truncated."}
        </span>
      }
    >
      <Headline>
        {isUnavailable
          ? "Your trails didn't load."
          : total === 0
            ? "No trails yet."
            : `${atLeast}${total} trails. ${phases.complete} finished. ${phases.planning} never started.`}
      </Headline>

      <Sub>
        {isUnavailable
          ? "The rest of the deck is unaffected: every other card reads a different endpoint. Reload the page to try this one again."
          : total === 0
            ? "Nothing to map yet. A trail appears here once you open one."
            : `${phases.building} are still being built.${closedSentence}${
                isPartial ? " The list may be truncated, so each count is a floor." : ""
              }`}
      </Sub>

      {stalled.length > 0 ? (
        <div data-testid="stalled-trails" className="flex flex-col gap-2">
          <p className="font-mono text-[0.7rem] tracking-[0.14em] text-muted uppercase">
            {stalled.length === 1
              ? "One that never left planning"
              : `${stalled.length} that never left planning`}
          </p>
          <ul className="flex flex-col border-t border-subtle">
            {stalled.map((trail) => (
              <li key={trail.id} className="border-b border-subtle">
                {/* An external link now. In the app these were internal routes reached
                    through the router; off that origin the only place a trail exists is
                    entire.com, so it opens there, in its own tab. */}
                <a
                  href={`${ENTIRE_ORIGIN}${trail.url}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-baseline gap-3 py-2 font-mono text-sm text-default hover:text-link motion-safe:transition-colors"
                >
                  <span className="shrink-0 text-emerald-700 tabular-nums dark:text-emerald-400">
                    #{trail.number}
                  </span>
                  <span className="truncate">{trail.title}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </CardFrame>
  )
}
