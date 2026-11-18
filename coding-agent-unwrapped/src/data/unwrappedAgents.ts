import type { RecapResponse } from "./unwrappedQueries"

// Source of truth is /me/recap only (agents[id].me.checkpoints). Never derive agent counts
// from any other endpoint: other series use different units and can reverse the result.

const UNKNOWN_AGENT = "unknown"

export interface AgentMonth {
  label: string
  /** "YYYY-MM" (UTC). */
  month: string
  byAgent: Record<string, number>
  total: number
}

export interface AgentStory {
  kind: "second-agent" | "loyal" | "none"
  leadAgent: string | null
  newcomer: string | null
  arrivedMonth: string | null
  leadTotal: number
  newcomerTotal: number
}

function checkpointsByAgent(recap: RecapResponse): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, agent] of Object.entries(recap.agents ?? {})) {
    const n = agent?.me?.checkpoints
    out[id] = typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0
  }
  return out
}

export function deriveAgentMonths(
  months: Array<{ label: string; month: string; recap: RecapResponse }>,
): AgentMonth[] {
  return months.map(({ label, month, recap }) => {
    const byAgent = checkpointsByAgent(recap)
    const total = Object.values(byAgent).reduce((sum, n) => sum + n, 0)
    return { label, month, byAgent, total }
  })
}

function isNamed(id: string): boolean {
  return id !== UNKNOWN_AGENT
}

// Highest total first, id as a stable tie-break.
function byTotalDesc(totals: Record<string, number>) {
  return (a: string, b: string) => (totals[b] ?? 0) - (totals[a] ?? 0) || a.localeCompare(b)
}

/**
 * Named agents (never `unknown`) with checkpoints anywhere in the window or in its monthly
 * buckets, highest window total first.
 *
 * Copy that claims how many agents someone ran must count these. `story.kind === "loyal"` is
 * not that count: it only means no newcomer had a clean arrival, which is also what two agents
 * running side by side from the first month produce.
 */
export function namedAgentIds(months: AgentMonth[], windowRecap: RecapResponse): string[] {
  const windowTotals = checkpointsByAgent(windowRecap)
  const named = new Set<string>()
  for (const id of Object.keys(windowTotals)) {
    if (isNamed(id) && windowTotals[id]! > 0) named.add(id)
  }
  for (const month of months) {
    for (const [id, n] of Object.entries(month.byAgent)) {
      if (isNamed(id) && n > 0) named.add(id)
    }
  }
  return [...named].sort(byTotalDesc(windowTotals))
}

/** What a month holds for named agents only, which is the evidence this story reads. */
function namedTotal(month: AgentMonth): number {
  let total = 0
  for (const [id, n] of Object.entries(month.byAgent)) if (isNamed(id)) total += n
  return total
}

/**
 * Reports only the story the data supports. A "second-agent" needs a named agent with zero
 * checkpoints in every month before some month M and checkpoints in every month from M on,
 * with another named agent already active before M. `unknown` (checkpoints from before the
 * harness could be identified) is never the lead or the newcomer.
 *
 * Months holding nothing for any named agent are dropped before any of that is tested. The
 * deck asks for all twelve calendar months, so a year read in November carries empty months
 * before the account's first checkpoint and empty months that have not happened yet. Left in,
 * an empty December reads as "the newcomer went quiet again" and cancels a real arrival: on
 * the account this was built from, a second agent that arrived in September and was still
 * running in November was reported as no arrival at all, purely because December had not
 * happened. A month nobody worked is not evidence about an agent.
 *
 * `monthsMissing` is how many month reads did not come back, and it is the other half of that
 * rule. An arrival is an argument from absence: "this agent logged nothing until March" is only
 * true if March's predecessors were actually read. A month that failed to load looks exactly
 * like a month with no activity in it, so with any month missing the arrival month is withheld
 * rather than guessed, and the copy built on it falls back to claims the window totals carry on
 * their own.
 */
export function deriveAgentStory(
  months: AgentMonth[],
  windowRecap: RecapResponse,
  monthsMissing = 0,
): AgentStory {
  const windowTotals = checkpointsByAgent(windowRecap)
  const ordered = [...months]
    .filter((month) => namedTotal(month) > 0)
    .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0))

  const ids = namedAgentIds(ordered, windowRecap)

  if (ids.length === 0) {
    return {
      kind: "none",
      leadAgent: null,
      newcomer: null,
      arrivedMonth: null,
      leadTotal: 0,
      newcomerTotal: 0,
    }
  }

  const loyal: AgentStory = {
    kind: "loyal",
    leadAgent: ids[0]!,
    newcomer: null,
    arrivedMonth: null,
    leadTotal: windowTotals[ids[0]!] ?? 0,
    newcomerTotal: 0,
  }
  if (ids.length < 2) return loyal

  interface Arrival {
    id: string
    index: number
  }
  const arrivals: Arrival[] = []
  for (const id of ids) {
    const counts = ordered.map((m) => m.byAgent[id] ?? 0)
    const first = counts.findIndex((n) => n > 0)
    if (first <= 0) continue // never seen, or present from the first month
    if (counts.slice(first).some((n) => n === 0)) continue // went quiet again: no clean arrival
    // Some other named agent must already have been active before the arrival.
    const earlier = ids.some(
      (other) => other !== id && ordered.slice(0, first).some((m) => (m.byAgent[other] ?? 0) > 0),
    )
    if (earlier) arrivals.push({ id, index: first })
  }
  if (arrivals.length === 0) return loyal

  arrivals.sort((a, b) => a.index - b.index) // ids already ordered by total, sort is stable
  const { id: newcomer, index } = arrivals[0]!
  const lead = ids.find(
    (id) => id !== newcomer && ordered.slice(0, index).some((m) => (m.byAgent[id] ?? 0) > 0),
  )!
  return {
    kind: "second-agent",
    leadAgent: lead,
    newcomer,
    arrivedMonth: monthsMissing > 0 ? null : ordered[index]!.month,
    leadTotal: windowTotals[lead] ?? 0,
    newcomerTotal: windowTotals[newcomer] ?? 0,
  }
}

/**
 * Sum of the monthly totals minus the window total. Full calendar months overlap the window
 * edges, so this is usually small and non-zero. It is reported, not reconciled.
 */
export function monthBucketDrift(months: AgentMonth[], windowRecap: RecapResponse): number {
  const monthsTotal = months.reduce((sum, m) => sum + m.total, 0)
  const windowTotal = Object.values(checkpointsByAgent(windowRecap)).reduce((s, n) => s + n, 0)
  return monthsTotal - windowTotal
}
