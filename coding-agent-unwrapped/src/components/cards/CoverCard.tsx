import type { AgentStory } from "@/data/unwrappedAgents"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { CardFrame, type UnwrappedCardProps } from "./CardFrame"

/**
 * Counted from the named agents, never from `story.kind`: "loyal" only means no newcomer
 * arrived cleanly, so two agents running side by side from the first month land there too.
 *
 * "One agent, then two" is a claim about sequence, so it needs an arrival month that was
 * actually established. A story with months missing carries no arrival month, and this falls
 * back to the count, which the window totals prove on their own.
 */
function agentLine(namedAgents: string[], story: AgentStory): string {
  if (namedAgents.length === 0) return ""
  if (namedAgents.length === 1) return "one agent, all year"
  if (story.kind === "second-agent" && story.arrivedMonth !== null && namedAgents.length === 2) {
    return "one agent, then two"
  }
  return `${namedAgents.length} agents, side by side`
}

/**
 * The title block of a trail map, and the one place in this deck allowed to be loud.
 *
 * Everything here is either very large or very small, with nothing in between, because that is
 * how a map is set: a wordmark you read across the car park, and a legend you read with the
 * map on your knees. The old cover ran a headline, a sentence and a sub-line all within a few
 * points of each other, which is the flat rhythm that makes a page read as generated.
 *
 * The year is the only blaze element on the card. The headline used to put one word of itself
 * in orange, which says nothing about the content and is the commonest typographic tell there
 * is. A year is a different kind of thing from a title, so it may be a different colour.
 */
export function CoverCard({ profile }: UnwrappedCardProps) {
  const { totals, story, namedAgents } = profile

  const legend = profile.isEmpty
    ? []
    : [
        { figure: String(totals.checkpoints), key: "checkpoints" },
        { figure: String(totals.sessions), key: "sessions" },
        { figure: String(totals.repos), key: "repos" },
      ]

  return (
    <CardFrame
      label="Cover"
      index={0}
      mark="diamond"
      colour="blaze"
      proof={
        <>
          Totals and dates from your recap read. The window is your first and last day with a
          tracked checkpoint, not a calendar year.
        </>
      }
    >
      <div className="relative isolate">
        {/* Behind the title only. Contours under body copy cost legibility for nothing. */}
        <span
          aria-hidden
          className="contours pointer-events-none absolute -inset-x-6 -inset-y-8 -z-10"
        />

        <p className="font-text text-legend text-muted">Trail map for {profile.handle}</p>

        <div className="flex flex-wrap items-baseline gap-x-4">
          <h2 className="font-sign text-peak leading-[0.84] font-bold tracking-[-0.025em] text-default uppercase sm:text-summit">
            Coding agent
            <br />
            Unwrapped
          </h2>
          <span className="font-sign text-sign leading-none font-semibold text-blaze tabular-nums sm:text-peak">
            {UNWRAPPED_YEAR}
          </span>
        </div>
      </div>

      {profile.isEmpty ? (
        <p className="max-w-[58ch] font-text text-body text-muted">
          No checkpoints tracked yet. This deck fills in as you build.
        </p>
      ) : (
        /* The legend: figures large and tabular, keys small and quiet, packed tight against the
           title's air. The jump in density is the point. */
        <dl className="flex flex-wrap items-end gap-x-8 gap-y-3 border-t border-subtle pt-3">
          {legend.map((entry) => (
            <div key={entry.key} className="flex flex-col">
              <dd className="font-sign text-lede leading-none font-semibold text-default tabular-nums">
                {entry.figure}
              </dd>
              <dt className="font-text text-legend text-muted">{entry.key}</dt>
            </div>
          ))}
          <div className="flex flex-col">
            <dd className="font-text text-note text-default">
              {agentLine(namedAgents, story) || "no agents named"}
            </dd>
            <dt className="font-mono text-legend text-muted">{profile.windowLabel}</dt>
          </div>
        </dl>
      )}
    </CardFrame>
  )
}
