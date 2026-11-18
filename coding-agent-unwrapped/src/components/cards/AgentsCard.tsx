import type { AgentMonth, AgentStory } from "@/data/unwrappedAgents"
import { getAgent } from "@/lib/agents"
import { formatCalendarDate } from "@/lib/date"

import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

const UNKNOWN = "unknown"

function label(id: string | null): string {
  return id === null ? "Your agent" : getAgent(id).label
}

function seriesIds(months: AgentMonth[]): string[] {
  const totals = new Map<string, number>()
  for (const month of months) {
    for (const [id, n] of Object.entries(month.byAgent)) {
      totals.set(id, (totals.get(id) ?? 0) + n)
    }
  }
  return [...totals.entries()]
    .filter(([, n]) => n > 0)
    .toSorted(([aId, a], [bId, b]) => {
      if (aId === UNKNOWN) return 1
      if (bId === UNKNOWN) return -1
      return b - a || aId.localeCompare(bId)
    })
    .map(([id]) => id)
}

/**
 * Branches on how many named agents actually logged checkpoints, not on `story.kind`:
 * "loyal" also covers two agents running side by side from the first month, and telling those
 * users they stayed loyal would contradict the two bands in the chart below.
 *
 * The same reason guards the arrival line. `deriveAgentStory` reports the earliest clean
 * arrival, which on a three-agent account is whichever agent arrived cleanly, not necessarily
 * the second. Calling that "a second agent" would contradict the cover, which counts the named
 * agents, so the count has to agree here before the word "second" is used.
 */
function headlineFor(story: AgentStory, namedAgents: string[]): string {
  if (story.kind === "second-agent" && story.arrivedMonth !== null && namedAgents.length === 2) {
    return `In ${formatCalendarDate(story.arrivedMonth, "monthYear")} a second agent turned up.`
  }
  if (namedAgents.length === 0) return "No agent has been attributed yet."
  if (namedAgents.length === 1) return "You stayed loyal all year."
  return `You ran ${namedAgents.length} agents side by side.`
}

/**
 * `leadAgent` is the agent that led before the newcomer arrived, which is not always the agent
 * that finished ahead. The comparison below reads the two totals rather than trusting the name.
 *
 * Both totals are window totals, so the copy claims only what a window total proves. "Stayed
 * ahead across the whole window" read as "was ahead in every month", which 481 to 130 does not
 * establish: the monthly bars sit directly under this sentence and could show a month the
 * newcomer won.
 */
function leadFor(story: AgentStory, namedAgents: string[]): string {
  if (story.kind === "none" || namedAgents.length === 0) {
    return "No agent-attributed checkpoints in this window."
  }
  if (story.kind === "loyal") {
    return `${label(story.leadAgent)} logged ${story.leadTotal} checkpoints across the window.`
  }
  if (story.leadTotal > story.newcomerTotal) {
    return `${label(story.leadAgent)} finished the window ahead: ${story.leadTotal} checkpoints to ${story.newcomerTotal}.`
  }
  if (story.newcomerTotal > story.leadTotal) {
    return `${label(story.newcomer)} finished the window in front: ${story.newcomerTotal} checkpoints to ${story.leadTotal}.`
  }
  return `${label(story.leadAgent)} and ${label(story.newcomer)} finished level on ${story.leadTotal} checkpoints each.`
}

function arrivalSub(story: AgentStory, months: AgentMonth[]): string {
  if (story.kind !== "second-agent" || story.newcomer === null) return ""
  const ordered = months.toSorted((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))
  const index = ordered.findIndex((m) => m.month === story.arrivedMonth)
  if (index === -1) return ""
  const first = ordered[index]!
  const next = ordered[index + 1]
  const firstCount = first.byAgent[story.newcomer] ?? 0
  const arrival = `${label(story.newcomer)} logged nothing until ${formatCalendarDate(first.month, "month")}, then ${firstCount} that month`
  if (next === undefined) return `${arrival}.`
  return `${arrival} and ${next.byAgent[story.newcomer] ?? 0} in ${formatCalendarDate(next.month, "month")}.`
}

function bandClass(id: string): string {
  return id === UNKNOWN ? "bg-neutral-400/60 dark:bg-neutral-500/60" : getAgent(id).colorClass
}

function MonthlyChart({ months, ids }: { months: AgentMonth[]; ids: string[] }) {
  const max = Math.max(...months.map((m) => m.total), 1)
  return (
    <div className="flex flex-col gap-2">
      <div aria-hidden="true" className="flex h-28 items-end gap-2">
        {months.map((month) => (
          <div key={month.month} className="flex h-full flex-1 flex-col justify-end gap-px">
            {ids.map((id) => {
              const value = month.byAgent[id] ?? 0
              if (value <= 0) return null
              return (
                <div
                  key={id}
                  className={bandClass(id)}
                  style={{
                    height: `${Math.max(2, Math.round((value / max) * 100))}%`,
                    backgroundColor: id === UNKNOWN ? undefined : "var(--agent)",
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex gap-2 font-mono text-[0.6rem] tracking-[0.14em] text-muted"
      >
        {months.map((month) => (
          <span key={month.month} className="flex-1 text-center">
            {month.label}
          </span>
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[0.65rem] text-muted">
        {ids.map((id) => (
          <li key={id} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`size-2 ${bandClass(id)}`}
              style={{ backgroundColor: id === UNKNOWN ? undefined : "var(--agent)" }}
            />
            {id === UNKNOWN ? "unattributed" : label(id)}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function AgentsCard({ profile }: UnwrappedCardProps) {
  const { agentMonths, story, monthDrift, agentTotal, namedAgents } = profile
  const { monthsMissing } = profile
  const ids = seriesIds(agentMonths)
  const monthsTotal = agentTotal + monthDrift
  const unattributed = agentMonths.reduce((sum, m) => sum + (m.byAgent[UNKNOWN] ?? 0), 0)

  // Both figures below come from sum(recap.agents): never from summary.me.checkpoints, which is
  // a different field and would make the two halves of the sentence incomparable.
  //
  // A month that failed to load also moves the bars away from the window total, and that gap is
  // not a boundary effect. Blaming it on month boundaries would be a confident explanation of a
  // number with a different cause, so a missing month is named as the cause instead.
  const driftSentence =
    monthsMissing > 0
      ? `${monthsMissing} of the twelve month reads did not come back, so the bars below are missing ${monthsMissing === 1 ? "a month" : "those months"} and total ${monthsTotal} against ${agentTotal} for the window.`
      : monthDrift === 0
        ? `The monthly bars and the window agree at ${agentTotal} checkpoints.`
        : `The monthly bars total ${monthsTotal} against ${agentTotal} for the window: ${Math.abs(monthDrift)} checkpoint${Math.abs(monthDrift) === 1 ? "" : "s"} sit on a month boundary.`

  return (
    <CardFrame
      label="Agents"
      index={5}
      mark="square"
      colour="pine"
      proof={
        <span data-testid="agents-proof">
          {agentMonths.length === 0
            ? monthsMissing > 0
              ? "Per-agent counts come from /me/recap, one call per calendar month. None of those calls came back on this visit, so there are no bars to draw."
              : "Per-agent counts come from /me/recap. There are no monthly buckets for this window yet."
            : `Per-agent counts from /me/recap, one call per calendar month. ${unattributed} checkpoints predate harness identification, so they sit in their own unattributed band rather than being guessed at. ${driftSentence}`}
        </span>
      }
    >
      <Headline>
        <span data-testid="agents-headline">{headlineFor(story, namedAgents)}</span>
      </Headline>

      <Sub>
        {arrivalSub(story, agentMonths)}{" "}
        <span data-testid="agents-lead" className="text-default">
          {leadFor(story, namedAgents)}
        </span>
      </Sub>

      {ids.length > 0 ? <MonthlyChart months={agentMonths} ids={ids} /> : null}
    </CardFrame>
  )
}
