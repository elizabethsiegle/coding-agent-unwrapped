import { planningMatchup } from "../recapHighlights"
import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

const SHOWN = 5

/** Skill ids are namespaced ("superpowers:writing-plans"); the bare name is what a user reads. */
function bareName(skill: string): string {
  return skill.slice(skill.lastIndexOf(":") + 1)
}

export function SkillsCard({ profile }: UnwrappedCardProps) {
  const matchup = planningMatchup(profile.skills)
  const ranked = profile.skills.slice(0, SHOWN)
  const top = ranked[0]
  const last = ranked[ranked.length - 1]

  return (
    <CardFrame
      label="Skills"
      index={6}
      mark="square"
      colour="blue"
      proof={
        <>
          Skill counts from /me/recap (agents[].me.skills), summed across your agents. These count
          invocations, not sessions, and the list is yours alone: no ranking against anyone else.
        </>
      }
    >
      <Headline>
        {matchup?.headline ??
          (top === undefined
            ? "No skills recorded yet."
            : `You reached for ${bareName(top.skill)} ${top.count} times.`)}
      </Headline>

      <Sub>
        {matchup?.detail ??
          (top === undefined || last === undefined
            ? "Skills show up here once an agent records one against a checkpoint."
            : ranked.length === 1
              ? `That is the only skill recorded against your checkpoints so far.`
              : `Your top ${ranked.length} run from ${bareName(top.skill)} at ${top.count} down to ${bareName(last.skill)} at ${last.count}.`)}
      </Sub>

      {ranked.length > 0 ? (
        <ol data-testid="skills-list" className="flex flex-col border-t border-subtle">
          {ranked.map((skill, i) => (
            <li
              key={skill.skill}
              className="flex items-center gap-3 border-b border-subtle py-2.5 font-mono"
            >
              <span className="w-5 shrink-0 text-note text-muted tabular-nums">{i + 1}</span>
              <span className="min-w-0 wrap-anywhere text-body text-default">
                {bareName(skill.skill)}
              </span>
              <span
                aria-hidden="true"
                className="ml-auto h-[3px] bg-pine/70 motion-safe:transition-[width] motion-safe:duration-500 dark:bg-emerald-300/75"
                style={{ width: `${Math.round((skill.count / (top?.count ?? 1)) * 28)}%` }}
              />
              <span className="w-12 shrink-0 text-right text-body text-default tabular-nums">
                {skill.count}
              </span>
            </li>
          ))}
        </ol>
      ) : null}
    </CardFrame>
  )
}
