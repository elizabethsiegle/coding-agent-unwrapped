import type { HourlyContribution } from "@/data/apiTypes"
import { formatCalendarDate } from "@/lib/date"

import {
  deriveAgentMonths,
  deriveAgentStory,
  monthBucketDrift,
  namedAgentIds,
  type AgentMonth,
  type AgentStory,
} from "./unwrappedAgents"
import {
  busiestDay,
  deriveWindow,
  longestGap,
  longestStreak,
  monthTotals,
  type UnwrappedWindow,
} from "./unwrappedCalendar"
import { deriveHours, type HourProfile } from "./unwrappedHours"
import { derivePersona, mergeSkills, type Persona, type SkillCount } from "./unwrappedPersona"
import {
  derivePublicity,
  unavailablePublicity,
  type PublicitySession,
  type UnwrappedPublicity,
} from "./unwrappedPublicity"
import type { RecapResponse } from "./unwrappedQueries"
import { deriveTotals, type UnwrappedTotals } from "./unwrappedTotals"
import {
  countPhases,
  pickStalledTrails,
  type StalledTrail,
  type TrailLike,
  type TrailPhaseCounts,
} from "./unwrappedTrails"

const NO_ACTIVITY_LABEL = "no tracked activity"

export interface UnwrappedProfile {
  handle: string
  /** Null when the user has no tracked activity. Never papered over. */
  window: UnwrappedWindow | null
  /** Plain-text dates of the covered window. Never implies a full calendar year. */
  windowLabel: string
  totals: UnwrappedTotals
  calendar: {
    streak: { days: number; endedOn: string } | null
    gap: { days: number; endedOn: string } | null
    busiest: { date: string; count: number } | null
    monthTotals: Array<{ month: string; count: number }>
  }
  agentMonths: AgentMonth[]
  story: AgentStory
  /**
   * Named agents (never `unknown`) with checkpoints in the window or its months, best first.
   * Any copy about how many agents someone ran counts these. `story.kind === "loyal"` only
   * means no newcomer arrived cleanly, which two agents running side by side also produce.
   */
  namedAgents: string[]
  /** Sum of the monthly agent buckets minus `agentTotal`. Reported, not reconciled. */
  monthDrift: number
  /**
   * Window total from the sum of recap.agents, the same basis `monthDrift` uses. Pair the drift
   * with this, not with `totals.checkpoints` (summary.me.checkpoints), which is a different field.
   */
  agentTotal: number
  skills: SkillCount[]
  persona: Persona
  trails: {
    phases: TrailPhaseCounts
    stalled: StalledTrail[]
    /** True when the trail list may be truncated, so phase counts are not totals. */
    isPartial: boolean
    /**
     * True when the trail read did not come back at all. The phase counts are then all zero,
     * which is indistinguishable from an account that has no trails, so anything printing a
     * trail figure checks this first. The persona included: PLANNER and FINISHER both rest on
     * phase counts, and an account with neither gets a title it did not earn.
     */
    isUnavailable: boolean
  }
  /** Check `isEmpty` first: `peakHour` is 0 for an empty record. */
  hours: HourProfile
  /**
   * True when the hourly read did not come back. `hours.isEmpty` is then true as well, but the
   * two mean different things: no rows measured, versus no measurement taken. Cards say which.
   */
  hoursUnavailable: boolean
  /**
   * How many month reads did not come back. Those months are absent from `agentMonths` rather
   * than sitting there at zero, so the chart draws no bar for them and the card says how many.
   */
  monthsMissing: number
  /** Describes the window the hourly data covers, which may differ from `windowLabel`. */
  hoursWindowLabel: string
  /**
   * The IANA zone the hourly buckets were requested in, which is the browser's resolved zone or
   * the "UTC" fallback when it could not be read. The hour cards print it, because a wrong zone
   * silently moves somebody's 11pm.
   */
  timezone: string
  /**
   * How much of your own year a stranger could reach, from a different read over a different
   * window. It answers "what would anybody else see?", which is a question only the person who
   * owns the private work is entitled to ask.
   */
  publicity: UnwrappedPublicity
  /** True when there is no window or no checkpoints. Cards read this, never decide for themselves. */
  isEmpty: boolean
}

export interface UnwrappedProfileInput {
  handle: string
  /** The whole-window recap. */
  recap: RecapResponse
  /**
   * One entry per calendar month bucket. `recap: null` is a month whose read failed: it is
   * counted into `monthsMissing` and then left out, never folded in as a zero month.
   */
  months: Array<{ label: string; month: string; recap: RecapResponse | null }>
  trails: readonly TrailLike[]
  /** Whether `trails` may be a truncated list. Defaults to false. */
  trailsPartial?: boolean
  /** Whether the trail read failed. `trails` is then empty for want of an answer. */
  trailsUnavailable?: boolean
  hourly: Array<Pick<HourlyContribution, "hour" | "value">>
  hourStats?: { continuity_hours: number }
  /** Whether the hourly read failed. `hourly` is then empty for want of an answer. */
  hoursUnavailable?: boolean
  hoursWindowLabel: string
  /** The zone the hourly read was made in. Stated on the hour cards, never characterised. */
  timezone: string
  /** The caller's own session rows, for the visibility split. Absent means nothing was read. */
  publicitySessions?: readonly PublicitySession[]
  /** Whether that read failed, which is a different thing from reading no sessions. */
  publicityUnavailable?: boolean
  /** Whether that read may be truncated, so its counts are a sample rather than totals. */
  publicityPartial?: boolean
}

function dayMonthLabel(dateKey: string): string {
  return `${Number(dateKey.slice(8, 10))} ${formatCalendarDate(dateKey, "month")}`
}

/**
 * Shows the real first and last dates, e.g. "11 Apr to 10 Nov 2026". The year is stated once
 * when both ends share it, otherwise on each end. `totalDays` is deliberately not used: it counts
 * rows inside the window, not the calendar span.
 */
export function formatWindowLabel(window: UnwrappedWindow | null): string {
  if (window === null) return NO_ACTIVITY_LABEL
  const firstYear = window.firstDate.slice(0, 4)
  const lastYear = window.lastDate.slice(0, 4)
  const first = dayMonthLabel(window.firstDate)
  const last = dayMonthLabel(window.lastDate)
  return firstYear === lastYear
    ? `${first} to ${last} ${lastYear}`
    : `${first} ${firstYear} to ${last} ${lastYear}`
}

/**
 * Label for the span the hourly rows actually cover, from their own min and max dates. Empty
 * input claims nothing. Formats like `formatWindowLabel`.
 */
export function formatHoursWindowLabel(hourly: ReadonlyArray<{ date: string }>): string {
  let first = ""
  let last = ""
  for (const row of hourly) {
    const d = row.date.slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue
    if (first === "" || d < first) first = d
    if (last === "" || d > last) last = d
  }
  if (first === "") return "no hourly activity"
  return formatWindowLabel({
    firstDate: first,
    lastDate: last,
    totalDays: 0,
    activeDays: 0,
    idleDays: 0,
  })
}

export function buildProfile(input: UnwrappedProfileInput): UnwrappedProfile {
  const { recap } = input
  const window = deriveWindow(recap.daily)
  const totals = deriveTotals(recap, window)
  // A month that did not load is dropped, not zeroed. Zeroing it would draw an empty bar under
  // a chart whose whole claim is "this is what that month looked like".
  const loadedMonths = input.months.flatMap((m) =>
    m.recap === null ? [] : [{ label: m.label, month: m.month, recap: m.recap }],
  )
  const monthsMissing = input.months.length - loadedMonths.length
  const agentMonths = deriveAgentMonths(loadedMonths)
  const story = deriveAgentStory(agentMonths, recap, monthsMissing)
  const skills = mergeSkills(recap)
  const phases = countPhases(input.trails)
  const hours = deriveHours(input.hourly, input.hourStats)
  const monthDrift = monthBucketDrift(agentMonths, recap)
  const monthsTotal = agentMonths.reduce((sum, m) => sum + m.total, 0)
  const publicity = input.publicityUnavailable
    ? unavailablePublicity()
    : derivePublicity(input.publicitySessions ?? [], { isPartial: input.publicityPartial })

  return {
    handle: input.handle,
    window,
    windowLabel: formatWindowLabel(window),
    totals,
    calendar: {
      streak: longestStreak(recap.daily),
      gap: longestGap(recap.daily),
      busiest: busiestDay(recap.daily),
      monthTotals: monthTotals(recap.daily),
    },
    agentMonths,
    story,
    namedAgents: namedAgentIds(agentMonths, recap),
    monthDrift,
    agentTotal: monthsTotal - monthDrift,
    skills,
    persona: derivePersona({ skills, phases, story, nightShare: hours.lateShare }),
    trails: {
      phases,
      stalled: pickStalledTrails(input.trails),
      isPartial: input.trailsPartial ?? false,
      isUnavailable: input.trailsUnavailable ?? false,
    },
    hours,
    hoursUnavailable: input.hoursUnavailable ?? false,
    monthsMissing,
    hoursWindowLabel: input.hoursWindowLabel,
    timezone: input.timezone,
    publicity,
    isEmpty: window === null || totals.checkpoints === 0,
  }
}
