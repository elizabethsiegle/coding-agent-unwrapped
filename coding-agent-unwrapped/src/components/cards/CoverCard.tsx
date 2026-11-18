import type { AgentStory } from "@/data/unwrappedAgents"

import { CardFrame, Eyebrow, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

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
  if (namedAgents.length === 1) return " One agent, all year."
  if (story.kind === "second-agent" && story.arrivedMonth !== null && namedAgents.length === 2) {
    return " One agent, then two."
  }
  return ` ${namedAgents.length} agents, side by side.`
}

export function CoverCard({ profile }: UnwrappedCardProps) {
  const { totals, story, namedAgents } = profile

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
      <Eyebrow>Trail map for {profile.handle}</Eyebrow>

      <Headline className="uppercase">
        My coding agent <span className="text-orange-600 dark:text-orange-400">Unwrapped</span>
      </Headline>

      <p className="max-w-prose font-mono text-base leading-7 text-default">
        {profile.isEmpty
          ? "No checkpoints tracked yet. This deck fills in as you build."
          : `${totals.checkpoints} checkpoints. ${totals.sessions} sessions. ${totals.repos} repos.${agentLine(namedAgents, story)}`}
      </p>

      <Sub className="text-default">
        Covered window:{" "}
        <span className="border-b border-orange-600/60 pb-0.5 dark:border-orange-400/60">
          {profile.windowLabel}
        </span>
      </Sub>
    </CardFrame>
  )
}
