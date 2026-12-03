import type { AgentStory } from "@/data/unwrappedAgents"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"
import { getAgent } from "@/lib/agents"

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
  if (namedAgents.length === 0) return "Unattributed"
  if (namedAgents.length === 1) return getAgent(namedAgents[0]).label
  if (story.kind === "second-agent" && story.arrivedMonth !== null && namedAgents.length === 2) {
    return "One agent, then two"
  }
  return `${namedAgents.length} agents, side by side`
}

export function CoverCard({ profile }: UnwrappedCardProps) {
  const { totals, story, namedAgents, isEmpty, windowLabel } = profile

  return (
    <CardFrame
      label="Cover"
      heading={`${UNWRAPPED_YEAR} recap`}
      mark="diamond"
      colour="blaze"
      proof={
        isEmpty
          ? "Based on your Entire checkpoint history."
          : "Dates span the first and last checkpoints in your Entire recap."
      }
    >
      {isEmpty ? (
        <div className="cover-entry">
          <img className="cover-marmot" src="/trail-marmot.webp" alt="" width="360" height="270" />
          <p className="cover-count">No tracked checkpoints yet.</p>
        </div>
      ) : (
        <div className="grid items-center gap-4 sm:grid-cols-2 sm:gap-10">
          <div className="cover-entry">
            <img
              className="cover-marmot"
              src="/trail-marmot.webp"
              alt=""
              width="360"
              height="270"
            />
            <h3 className="cover-count">
              {totals.sessions.toLocaleString("en")}{" "}
              {totals.sessions === 1 ? "session" : "sessions"}
            </h3>
            <p className="mt-2 text-body text-muted">{windowLabel}</p>
          </div>
          <div>
            <dl className="divide-y divide-default border-y border-default">
              <div className="flex items-baseline justify-between gap-4 py-1.5 sm:py-2.5">
                <dt className="text-body text-muted">Checkpoints</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {totals.checkpoints.toLocaleString("en")}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 sm:py-2.5">
                <dt className="text-body text-muted">Repositories</dt>
                <dd className="text-lg font-semibold tabular-nums">
                  {totals.repos.toLocaleString("en")}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-1.5 sm:py-2.5">
                <dt className="text-body text-muted">Agents</dt>
                <dd className="text-right text-body font-medium [overflow-wrap:anywhere]">
                  {agentLine(namedAgents, story)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}
    </CardFrame>
  )
}
