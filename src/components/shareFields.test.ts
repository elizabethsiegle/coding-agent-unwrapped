import { describe, expect, it } from "vitest"

import { buildProfile, type UnwrappedProfile } from "@/data/unwrappedProfile"
import type { RecapResponse } from "@/data/unwrappedQueries"

import {
  buildSharePayload,
  peakHourLabel,
  SHARE_FIELDS,
  SHARE_LABELS,
  type ShareFieldId,
} from "./shareFields"

// ─── Fixtures ────────────────────────────────────────────────────────────────
// Shaped after the reference account: window 11 Apr to 10 Nov 2026. The trail titles and the
// handle below are the private strings the leak test asserts against, so they are deliberately
// recognisable: real repository names and a real stalled trail title.

function datesBetween(first: string, last: string): string[] {
  const out: string[] = []
  const day = new Date(`${first}T00:00:00Z`)
  const end = new Date(`${last}T00:00:00Z`)
  while (day.getTime() <= end.getTime()) {
    out.push(day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return out
}

// Both edges of the window are active, so the label pins to 11 Apr and 10 Nov.
function referenceDaily(): Array<{ date: string; count: number }> {
  return datesBetween("2026-04-11", "2026-11-10").map((date, i) => {
    if (date === "2026-04-11" || date === "2026-11-10") return { date, count: 3 }
    return { date, count: i % 3 === 0 ? 5 : 0 }
  })
}

type Skills = Array<{ skill: string; count: number }>

const PLANNER_SKILLS: Skills = [
  { skill: "superpowers:brainstorming", count: 219 },
  { skill: "superpowers:subagent-driven-development", count: 207 },
  { skill: "superpowers:writing-plans", count: 204 },
]

function recapOf(input: {
  daily: Array<{ date: string; count: number }>
  agents: Record<string, number>
  skills?: Skills
  summary?: { checkpoints: number; sessions: number; tokens: number; repoCount: number }
}): RecapResponse {
  const summary = input.summary ?? {
    checkpoints: 779,
    sessions: 117,
    tokens: 48_200_000,
    repoCount: 45,
  }
  return {
    daily: input.daily,
    agents: Object.fromEntries(
      Object.entries(input.agents).map(([id, checkpoints]) => [
        id,
        {
          agentId: id,
          agentLabel: id,
          me: { checkpoints, sessions: 0, tokens: 0, skills: id === "claude" ? input.skills : [] },
        },
      ]),
    ),
    summary: {
      me: { checkpoints: summary.checkpoints, sessions: summary.sessions, tokens: summary.tokens },
      repoCount: summary.repoCount,
    },
  } as unknown as RecapResponse
}

const REFERENCE_HOURS = [
  { hour: 9, value: 88 },
  { hour: 14, value: 121 },
  { hour: 16, value: 140 },
  { hour: 22, value: 40 },
]

function profileOf(overrides: Partial<Parameters<typeof buildProfile>[0]> = {}): UnwrappedProfile {
  return buildProfile({
    handle: "lizzie",
    recap: recapOf({
      daily: referenceDaily(),
      agents: { claude: 481, codex: 130, unknown: 168 },
      skills: PLANNER_SKILLS,
    }),
    months: [],
    hourly: REFERENCE_HOURS,
    hourStats: { continuity_hours: 2.8 },
    hoursWindowLabel: "13 May to 10 Nov 2026",
    timezone: "Europe/London",
    ...overrides,
  })
}

const referenceProfile = profileOf()
const noHourRowsProfile = profileOf({
  hourly: [],
  hourStats: undefined,
  hoursWindowLabel: "no hourly activity",
})
const emptyProfile = profileOf({
  recap: recapOf({
    daily: datesBetween("2026-01-01", "2026-01-31").map((date) => ({ date, count: 0 })),
    agents: {},
    summary: { checkpoints: 0, sessions: 0, tokens: 0, repoCount: 0 },
  }),
  hourly: [],
  hourStats: undefined,
  hoursWindowLabel: "no hourly activity",
})

const ALL_FIELDS = new Set<ShareFieldId>(SHARE_FIELDS.map((f) => f.id))

function labelsOf(profile: UnwrappedProfile, enabled: Set<ShareFieldId>): string[] {
  return buildSharePayload(profile, enabled).map((row) => row.label)
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("the share payload", () => {
  it("omits fields whose toggle is off", () => {
    // The covered window is carried whatever the toggles say, so it rides along with the one
    // field that is on.
    expect(labelsOf(referenceProfile, new Set(["checkpoints"]))).toEqual([
      SHARE_LABELS.checkpoints,
      SHARE_LABELS.window,
    ])
  })

  it("never emits repository or skill names even with every field on", () => {
    const text = JSON.stringify(buildSharePayload(referenceProfile, ALL_FIELDS))
    // Paired with the negatives so an empty payload cannot pass this test by doing nothing.
    expect(text).toContain(String(referenceProfile.totals.checkpoints))
    expect(text).not.toMatch(/demos3idkman|sf-voter-guides|background red/)
    for (const skill of referenceProfile.skills) {
      expect(text).not.toContain(skill.skill)
    }
  })

  // `persona.why` quotes skill names and their counts, which say what somebody works on.
  it("never emits the persona sentence, only the title", () => {
    const text = JSON.stringify(buildSharePayload(referenceProfile, ALL_FIELDS))
    expect(referenceProfile.persona.title).toBe("THE PLANNER")
    expect(text).toContain("THE PLANNER")
    expect(text).not.toContain(referenceProfile.persona.why)
  })

  it("always carries the covered window", () => {
    expect(JSON.stringify(buildSharePayload(referenceProfile, new Set()))).toContain(
      "11 Apr to 10 Nov 2026",
    )
  })

  it("does not export a peak hour when there are no hourly rows", () => {
    expect(labelsOf(referenceProfile, ALL_FIELDS)).toContain(peakHourLabel(referenceProfile))
    expect(noHourRowsProfile.hours.peakHour).toBe(0)
    expect(labelsOf(noHourRowsProfile, ALL_FIELDS).join(" ")).not.toContain(SHARE_LABELS.peakHour)
  })

  it("says which span the peak hour was measured over when it is not the window", () => {
    // /me/activity covers a shorter span than recap, which is the ordinary case in production:
    // an unqualified peak hour next to the window in the footer would assert the wrong basis.
    expect(referenceProfile.hoursWindowLabel).not.toBe(referenceProfile.windowLabel)
    expect(peakHourLabel(referenceProfile)).toBe("Peak hour, since 13 May")
    expect(labelsOf(referenceProfile, new Set(["peakHour"]))).toEqual([
      "Peak hour, since 13 May",
      SHARE_LABELS.window,
    ])
  })

  it("leaves the peak hour unqualified when the two spans agree", () => {
    const sameSpan = profileOf({ hoursWindowLabel: "11 Apr to 10 Nov 2026" })
    expect(sameSpan.hoursWindowLabel).toBe(sameSpan.windowLabel)
    expect(labelsOf(sameSpan, new Set(["peakHour"]))).toEqual([
      SHARE_LABELS.peakHour,
      SHARE_LABELS.window,
    ])
  })

  it("carries the handle only while its toggle is on", () => {
    expect(SHARE_FIELDS.find((f) => f.id === "handle")?.defaultOn).toBe(true)
    expect(labelsOf(referenceProfile, new Set(["handle"]))).toContain(SHARE_LABELS.handle)
    const without = buildSharePayload(referenceProfile, new Set(["checkpoints", "persona"]))
    expect(JSON.stringify(without)).not.toContain("lizzie")
  })

  it("states the window and nothing else for an account with no tracked activity", () => {
    const rows = buildSharePayload(emptyProfile, ALL_FIELDS)
    expect(rows.map((r) => r.label)).toEqual([SHARE_LABELS.handle, SHARE_LABELS.window])
    expect(rows.at(-1)?.value).toBe("no tracked activity")
  })

  it("never emits NaN, Infinity or an empty value", () => {
    for (const profile of [referenceProfile, noHourRowsProfile, emptyProfile])
      for (const row of buildSharePayload(profile, ALL_FIELDS)) {
        expect(row.value).not.toMatch(/NaN|Infinity/)
        expect(row.value.length).toBeGreaterThan(0)
        expect(row.label.length).toBeGreaterThan(0)
      }
  })

  it("offers one toggle per field, each with a label", () => {
    expect(SHARE_FIELDS).toHaveLength(8)
    expect(new Set(SHARE_FIELDS.map((f) => f.id)).size).toBe(8)
    for (const field of SHARE_FIELDS) expect(field.label.length).toBeGreaterThan(0)
  })
})

describe("a public image from an account whose reads did not all come back", () => {
  // This is the one place where a missing source would become permanent. A deck card can be
  // reloaded; a posted PNG cannot. So a row whose source failed is absent from the payload, not
  // present at zero, whatever the toggles say.
  const everyField = new Set<ShareFieldId>(SHARE_FIELDS.map((f) => f.id))

  it("omits the peak hour when the hourly read did not load", () => {
    const rows = buildSharePayload(
      profileOf({ hourly: [], hourStats: undefined, hoursUnavailable: true }),
      everyField,
    )
    // peakHour is 0 for an empty record, so the row would have painted a confident 00:00.
    expect(rows.map((r) => r.label)).not.toContain(SHARE_LABELS.peakHour)
    expect(rows.map((r) => r.value).join(" ")).not.toContain("00:00")
  })

  it("still exports the rows whose own source came back", () => {
    const rows = buildSharePayload(
      profileOf({
        hourly: [],
        hourStats: undefined,
        hoursUnavailable: true,
      }),
      everyField,
    )
    const labels = rows.map((r) => r.label)
    expect(labels).toContain(SHARE_LABELS.checkpoints)
    expect(labels).toContain(SHARE_LABELS.handle)
    // The window is carried whatever else is missing: a December card with no dates implies a
    // calendar year it cannot support.
    expect(labels).toContain(SHARE_LABELS.window)
  })
})

describe("the handle on a public image", () => {
  it("paints the handle it was given, @ and all", () => {
    const rows = buildSharePayload(
      profileOf({ handle: "@elizabethsiegle" }),
      new Set<ShareFieldId>(["handle"]),
    )
    expect(rows[0]).toEqual({ label: SHARE_LABELS.handle, value: "@elizabethsiegle" })
  })
})

describe("the persona caption and the count toggles", () => {
  const valuesOf = (enabled: Set<ShareFieldId>) =>
    buildSharePayload(referenceProfile, enabled)
      .filter((row) => row.label === SHARE_LABELS.personaBasis)
      .map((row) => row.value)

  it("carries the caption when both counts are on the card", () => {
    expect(valuesOf(ALL_FIELDS)).toHaveLength(1)
    expect(valuesOf(ALL_FIELDS)[0]).toBe(
      `779 checkpoints on ${referenceProfile.window?.activeDays} days`,
    )
    expect(labelsOf(referenceProfile, ALL_FIELDS)).toContain("Checkpoint days")
  })

  it("drops the caption when checkpoints are switched off", () => {
    // The caption repeats the exact checkpoint count and is painted into the downloaded PNG,
    // so leaving it on exported the number the toggle was turned off to withhold.
    const enabled = new Set(ALL_FIELDS)
    enabled.delete("checkpoints")
    expect(valuesOf(enabled)).toEqual([])
    expect(labelsOf(referenceProfile, enabled)).toContain(SHARE_LABELS.persona)
  })

  it("drops the caption when active days are switched off", () => {
    const enabled = new Set(ALL_FIELDS)
    enabled.delete("activeDays")
    expect(valuesOf(enabled)).toEqual([])
  })

  it("keeps the persona title itself, which is not a count", () => {
    const enabled = new Set<ShareFieldId>(["persona"])
    expect(labelsOf(referenceProfile, enabled)).toContain(SHARE_LABELS.persona)
    expect(valuesOf(enabled)).toEqual([])
  })
})
