import { describe, expect, it } from "vitest"

import { buildProfile, formatHoursWindowLabel, formatWindowLabel } from "./unwrappedProfile"
import type { RecapResponse } from "./unwrappedQueries"
import type { TrailLike } from "./unwrappedTrails"

type Row = { date: string; count: number }

function dayKey(index: number): string {
  return new Date(Date.UTC(2026, 3, 11 + index)).toISOString().slice(0, 10)
}

// 214 zero-filled rows from 2026-04-11 to 2026-11-10: 88 active, longest streak 10 days
// (2026-04-11 to 2026-04-20), busiest day 2026-09-09 with 53.
function referenceDaily(): Row[] {
  const rows: Row[] = Array.from({ length: 214 }, (_, i) => ({ date: dayKey(i), count: 0 }))
  const active = new Set<number>()
  for (let i = 0; i < 10; i++) active.add(i)
  active.add(213)
  for (let i = 20; active.size < 89; i += 2) if (i !== 151) active.add(i)
  for (const i of active) rows[i]!.count = 5
  const busiest = rows.findIndex((r) => r.date === "2026-09-09")
  rows[busiest]!.count = 53
  rows[busiest - 1]!.count = 0
  rows[busiest + 1]!.count = 0
  return rows
}

function recapOf(args: {
  daily: Row[]
  agents?: Record<string, { checkpoints: number; skills?: Array<{ skill: string; count: number }> }>
  checkpoints: number
}): RecapResponse {
  const agents: Record<string, unknown> = {}
  for (const [id, a] of Object.entries(args.agents ?? {})) {
    agents[id] = { me: { checkpoints: a.checkpoints, skills: a.skills ?? [] } }
  }
  return {
    daily: args.daily,
    agents,
    summary: {
      me: { checkpoints: args.checkpoints, sessions: 117, tokens: 96_882_403 },
      repoCount: 45,
    },
  } as unknown as RecapResponse
}

const referenceRecap = recapOf({
  daily: referenceDaily(),
  checkpoints: 779,
  agents: {
    "claude-code": {
      checkpoints: 779,
      skills: [
        { skill: "superpowers:brainstorming", count: 219 },
        { skill: "superpowers:writing-plans", count: 90 },
        { skill: "superpowers:subagent-driven-development", count: 150 },
      ],
    },
  },
})

// Monthly buckets sum to 782 against a window total of 779.
const referenceMonths = [
  {
    label: "A",
    month: "2026-04",
    recap: recapOf({ daily: [], checkpoints: 0, agents: { "claude-code": { checkpoints: 300 } } }),
  },
  {
    label: "M",
    month: "2026-05",
    recap: recapOf({ daily: [], checkpoints: 0, agents: { "claude-code": { checkpoints: 482 } } }),
  },
]

const trails: TrailLike[] = [
  ...Array.from({ length: 26 }, (_, i) => ({
    id: `c-${i}`,
    number: i + 1,
    url: `u${i}`,
    title: "done thing",
    phase: "complete" as const,
  })),
  ...Array.from({ length: 13 }, (_, i) => ({
    id: `b-${i}`,
    number: 100 + i,
    url: `b${i}`,
    title: "build thing",
    phase: "building" as const,
  })),
  ...Array.from({ length: 11 }, (_, i) => ({
    id: `p-${i}`,
    number: 200 + i,
    url: `p${i}`,
    title: `plan the big thing ${i}`,
    phase: "planning" as const,
  })),
]

const referenceInput = {
  handle: "lizzie",
  recap: referenceRecap,
  months: referenceMonths,
  trails,
  hourly: [{ hour: 16, value: 424 }],
  hoursWindowLabel: "last 12 months",
  timezone: "Europe/London",
}

const emptyInput = {
  handle: "newbie",
  recap: recapOf({ daily: [{ date: "2026-11-10", count: 0 }], checkpoints: 0 }),
  months: [],
  trails: [],
  hourly: [],
  hoursWindowLabel: "no tracked activity",
  timezone: "UTC",
}

describe("formatWindowLabel", () => {
  it("formats the covered window from real bounds", () => {
    expect(
      formatWindowLabel({
        firstDate: "2026-04-11",
        lastDate: "2026-11-10",
        totalDays: 214,
        activeDays: 88,
        idleDays: 126,
      }),
    ).toBe("11 Apr to 10 Nov 2026")
  })

  it("states both years when the window crosses a year boundary", () => {
    expect(
      formatWindowLabel({
        firstDate: "2025-12-30",
        lastDate: "2026-01-02",
        totalDays: 4,
        activeDays: 2,
        idleDays: 2,
      }),
    ).toBe("30 Dec 2025 to 2 Jan 2026")
  })

  it("says so when there is no window", () => {
    expect(formatWindowLabel(null)).toBe("no tracked activity")
  })
})

describe("buildProfile", () => {
  it("marks a profile with no activity as empty and keeps null semantics", () => {
    const p = buildProfile(emptyInput)
    expect(p.isEmpty).toBe(true)
    expect(p.window).toBeNull()
    expect(p.windowLabel).toBe("no tracked activity")
    expect(p.totals.perActiveDay).toBeNull()
  })

  it("is empty when checkpoints are zero even if a window exists", () => {
    const p = buildProfile({
      ...emptyInput,
      recap: recapOf({ daily: [{ date: "2026-11-10", count: 3 }], checkpoints: 0 }),
    })
    expect(p.window).not.toBeNull()
    expect(p.isEmpty).toBe(true)
  })

  it("composes the reference account", () => {
    const p = buildProfile(referenceInput)
    expect(p.isEmpty).toBe(false)
    expect(p.handle).toBe("lizzie")
    expect(p.windowLabel).toBe("11 Apr to 10 Nov 2026")
    expect(p.window).toMatchObject({ totalDays: 214, activeDays: 88, idleDays: 126 })
    expect(p.totals).toMatchObject({
      checkpoints: 779,
      sessions: 117,
      repos: 45,
      tokens: 96_882_403,
      perActiveDay: 8.9,
    })
    expect(p.calendar.streak?.days).toBe(10)
    expect(p.calendar.busiest).toEqual({ date: "2026-09-09", count: 53 })
    expect(p.skills[0]).toEqual({ skill: "superpowers:brainstorming", count: 219 })
    expect(p.persona.title).toBe("THE PLANNER")
    expect(p.trails.phases).toEqual({ complete: 26, building: 13, planning: 11, closed: 0 })
    expect(p.trails.stalled.length).toBeGreaterThan(0)
    expect(p.hours.peakHour).toBe(16)
    expect(p.hoursWindowLabel).toBe("last 12 months")
  })

  it("names the agents that actually logged checkpoints, not the story kind", () => {
    const p = buildProfile({
      ...referenceInput,
      recap: recapOf({
        daily: referenceDaily(),
        checkpoints: 779,
        agents: {
          claude: { checkpoints: 16 },
          codex: { checkpoints: 11 },
          unknown: { checkpoints: 9 },
        },
      }),
      months: [
        {
          label: "A",
          month: "2026-04",
          recap: recapOf({
            daily: [],
            checkpoints: 0,
            agents: { claude: { checkpoints: 5 }, codex: { checkpoints: 3 } },
          }),
        },
        {
          label: "M",
          month: "2026-05",
          recap: recapOf({
            daily: [],
            checkpoints: 0,
            agents: { claude: { checkpoints: 11 }, codex: { checkpoints: 8 } },
          }),
        },
      ],
    })
    // Two agents from the first month leaves no clean arrival, so the story falls back to loyal.
    expect(p.story.kind).toBe("loyal")
    expect(p.namedAgents).toEqual(["claude", "codex"])
  })

  it("carries the hour zone through so the hour cards can state it", () => {
    expect(buildProfile(referenceInput).timezone).toBe("Europe/London")
  })

  it("carries the month drift through to the profile", () => {
    const p = buildProfile(referenceInput)
    expect(p.monthDrift).toBe(3)
    expect(p.agentTotal).toBe(779)
  })
})

describe("formatHoursWindowLabel", () => {
  it("reports the dates the hourly rows actually span", () => {
    expect(
      formatHoursWindowLabel([
        { date: "2026-09-03" },
        { date: "2026-05-14" },
        { date: "2026-11-10" },
      ]),
    ).toBe("14 May to 10 Nov 2026")
  })

  it("claims nothing for an empty response", () => {
    expect(formatHoursWindowLabel([])).toBe("no hourly activity")
  })
})

describe("trails partial flag", () => {
  it("defaults to complete and carries the caller's partial flag", () => {
    expect(buildProfile(referenceInput).trails.isPartial).toBe(false)
    expect(buildProfile({ ...referenceInput, trailsPartial: true }).trails.isPartial).toBe(true)
  })
})

describe("buildProfile with reads that did not come back", () => {
  it("defaults every source to present, so a full read is unchanged", () => {
    const profile = buildProfile(referenceInput)
    expect(profile.trails.isUnavailable).toBe(false)
    expect(profile.hoursUnavailable).toBe(false)
    expect(profile.monthsMissing).toBe(0)
  })

  it("drops a month that did not load rather than folding it in as zero", () => {
    const profile = buildProfile({
      ...referenceInput,
      months: [referenceMonths[0]!, { label: "M", month: "2026-05", recap: null }],
    })
    expect(profile.monthsMissing).toBe(1)
    expect(profile.agentMonths).toHaveLength(1)
    expect(profile.agentMonths[0]!.month).toBe("2026-04")
  })

  it("keeps the deck standing when every month read fails", () => {
    const profile = buildProfile({
      ...referenceInput,
      months: referenceMonths.map((m) => ({ ...m, recap: null })),
    })
    expect(profile.monthsMissing).toBe(2)
    expect(profile.agentMonths).toEqual([])
    // The window recap still carries the totals, which is the whole point of letting it stand.
    expect(profile.totals.checkpoints).toBe(779)
    expect(profile.isEmpty).toBe(false)
  })

  it("marks a missing trail list rather than reporting an account with no trails", () => {
    const profile = buildProfile({ ...referenceInput, trails: [], trailsUnavailable: true })
    expect(profile.trails.isUnavailable).toBe(true)
    expect(profile.trails.phases).toMatchObject({ complete: 0, planning: 0, building: 0 })
  })

  it("marks a missing hour read, which otherwise looks like an account that never works", () => {
    const profile = buildProfile({ ...referenceInput, hourly: [], hoursUnavailable: true })
    expect(profile.hoursUnavailable).toBe(true)
    expect(profile.hours.isEmpty).toBe(true)
    // peakHour is 0 for an empty record, which is a confident midnight nobody measured.
    expect(profile.hours.peakHour).toBe(0)
  })

  it("still builds a whole profile when all three optional reads fail at once", () => {
    const profile = buildProfile({
      ...referenceInput,
      months: referenceMonths.map((m) => ({ ...m, recap: null })),
      trails: [],
      trailsUnavailable: true,
      hourly: [],
      hoursUnavailable: true,
    })
    expect(profile.windowLabel).toBe("11 Apr to 10 Nov 2026")
    expect(profile.totals.checkpoints).toBe(779)
    expect(profile.persona.title).not.toBe("")
  })
})
