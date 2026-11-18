import { describe, expect, it } from "vitest"

import { deriveAgentMonths, deriveAgentStory, monthBucketDrift } from "./unwrappedAgents"
import type { RecapResponse } from "./unwrappedQueries"

function makeRecap(counts: Record<string, number>): RecapResponse {
  const agents: Record<string, unknown> = {}
  let total = 0
  for (const [id, checkpoints] of Object.entries(counts)) {
    total += checkpoints
    agents[id] = {
      agentId: id,
      agentLabel: id,
      me: { sessions: 0, checkpoints, tokens: 0 },
    }
  }
  return { agents, summary: { me: { checkpoints: total } } } as unknown as RecapResponse
}

const LABELS = ["A", "M", "J", "J", "A", "S", "O", "N"]
const KEYS = [
  "2026-04",
  "2026-05",
  "2026-06",
  "2026-07",
  "2026-08",
  "2026-09",
  "2026-10",
  "2026-11",
]

// Real per-month checkpoints, [claude, codex, unknown].
const REAL: Array<[number, number, number]> = [
  [1, 0, 1],
  [32, 0, 19],
  [101, 0, 21],
  [34, 0, 22],
  [109, 0, 67],
  [71, 48, 26],
  [137, 76, 3],
  [6, 8, 0],
]

function makeRawMonths(rows: Array<[number, number, number]>) {
  return rows.map(([claude, codex, unknown], i) => ({
    label: LABELS[i]!,
    month: KEYS[i]!,
    recap: makeRecap({ claude, codex, unknown }),
  }))
}

// The window total is 779 while the months sum to 782: full calendar months overlap the edges.
const windowRecap = makeRecap({ claude: 481, codex: 130, unknown: 168 })

describe("deriveAgentMonths", () => {
  it("reads checkpoints per agent from recap and totals every band", () => {
    const months = deriveAgentMonths(makeRawMonths(REAL))
    expect(months).toHaveLength(8)
    expect(months[6]).toEqual({
      label: "O",
      month: "2026-10",
      byAgent: { claude: 137, codex: 76, unknown: 3 },
      total: 216,
    })
  })
})

describe("deriveAgentStory", () => {
  const months = deriveAgentMonths(makeRawMonths(REAL))

  it("detects a second agent arriving mid-window", () => {
    expect(deriveAgentStory(months, windowRecap)).toMatchObject({
      kind: "second-agent",
      leadAgent: "claude",
      newcomer: "codex",
      arrivedMonth: "2026-09",
      leadTotal: 481,
      newcomerTotal: 130,
    })
  })

  it("reports loyalty when only one named agent ever ran", () => {
    const rows = REAL.map(([claude, , unknown]): [number, number, number] => [claude, 0, unknown])
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ claude: 481, unknown: 168 }),
    )
    expect(story).toMatchObject({
      kind: "loyal",
      leadAgent: "claude",
      newcomer: null,
      arrivedMonth: null,
    })
  })

  it("does not treat an agent present from the first month as a newcomer", () => {
    const rows: Array<[number, number, number]> = [
      [5, 3, 0],
      [4, 6, 0],
      [7, 2, 0],
    ]
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ claude: 16, codex: 11 }),
    )
    expect(story.kind).toBe("loyal")
    expect(story.newcomer).toBeNull()
  })

  it("keeps unknown out of the story but in the bands", () => {
    const [first] = deriveAgentMonths(makeRawMonths(REAL))
    expect(first!.byAgent.unknown).toBe(1)
    expect(first!.total).toBe(2)
    expect(deriveAgentStory(months, windowRecap).newcomer).not.toBe("unknown")
  })

  it("never lets unknown be the newcomer or the lead", () => {
    const rows: Array<[number, number, number]> = [
      [4, 0, 0],
      [4, 0, 50],
      [4, 0, 90],
    ]
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ claude: 12, unknown: 140 }),
    )
    expect(story).toMatchObject({ kind: "loyal", leadAgent: "claude", newcomer: null })
  })

  it("reports none when no named agent ran", () => {
    const rows: Array<[number, number, number]> = [[0, 0, 5]]
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ unknown: 5 }),
    )
    expect(story).toMatchObject({ kind: "none", leadAgent: null, newcomer: null })
  })

  it("reports none for an empty series", () => {
    expect(deriveAgentStory([], makeRecap({})).kind).toBe("none")
  })

  it("does not call an agent a newcomer when it goes quiet again", () => {
    const rows: Array<[number, number, number]> = [
      [5, 0, 0],
      [5, 3, 0],
      [5, 0, 0],
    ]
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ claude: 15, codex: 3 }),
    )
    expect(story.kind).toBe("loyal")
  })

  it("does not call the first named agent a newcomer after unknown-only months", () => {
    const rows: Array<[number, number, number]> = [
      [0, 0, 9],
      [4, 0, 0],
      [6, 0, 0],
    ]
    const story = deriveAgentStory(
      deriveAgentMonths(makeRawMonths(rows)),
      makeRecap({ claude: 10, unknown: 9 }),
    )
    expect(story.kind).toBe("loyal")
  })
})

describe("monthBucketDrift", () => {
  it("reports the month-bucket drift against the window total", () => {
    const months = deriveAgentMonths(makeRawMonths(REAL))
    expect(months.reduce((n, m) => n + m.total, 0)).toBe(782)
    expect(monthBucketDrift(months, windowRecap)).toBe(3)
  })
})

describe("deriveAgentStory across a whole calendar year", () => {
  // What the page actually asks for: twelve calendar months, read in November. January to March
  // predate the account's first checkpoint and December has not happened. Those empty months
  // are not evidence about an agent, and treating them as evidence cancelled a real arrival on
  // the live account: a second agent that arrived in September and was still running was
  // reported as no arrival at all, because December was empty.
  const YEAR_KEYS = [
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
    "2026-06",
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
  ]
  const YEAR_LABELS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]
  // The live account's real counts, [claude, codex, unknown], padded to the full year.
  const YEAR: Array<[number, number, number]> = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [1, 0, 1],
    [32, 0, 19],
    [101, 0, 21],
    [34, 0, 22],
    [109, 0, 67],
    [71, 48, 26],
    [137, 76, 3],
    [6, 11, 0],
    [0, 0, 0],
  ]
  const yearMonths = deriveAgentMonths(
    YEAR.map(([claude, codex, unknown], i) => ({
      label: YEAR_LABELS[i]!,
      month: YEAR_KEYS[i]!,
      recap: makeRecap({ claude, codex, unknown }),
    })),
  )
  const yearWindow = makeRecap({ claude: 482, codex: 133, unknown: 167 })

  it("still sees the September arrival with empty months on both ends", () => {
    expect(deriveAgentStory(yearMonths, yearWindow)).toMatchObject({
      kind: "second-agent",
      leadAgent: "claude",
      newcomer: "codex",
      arrivedMonth: "2026-09",
    })
  })

  it("does not invent an arrival out of a quiet patch mid-year", () => {
    // Here the newcomer really does stop: August has named activity and no codex in it.
    const broken = [...YEAR]
    broken[9] = [137, 0, 3]
    const months = deriveAgentMonths(
      broken.map(([claude, codex, unknown], i) => ({
        label: YEAR_LABELS[i]!,
        month: YEAR_KEYS[i]!,
        recap: makeRecap({ claude, codex, unknown }),
      })),
    )
    expect(deriveAgentStory(months, yearWindow).kind).toBe("loyal")
  })

  it("ignores a month that only holds unattributed checkpoints", () => {
    // `unknown` is never the lead or the newcomer, so a month holding nothing else says nothing
    // about whether an agent kept running.
    const withUnknownOnly = [...YEAR]
    withUnknownOnly[11] = [0, 0, 40]
    const months = deriveAgentMonths(
      withUnknownOnly.map(([claude, codex, unknown], i) => ({
        label: YEAR_LABELS[i]!,
        month: YEAR_KEYS[i]!,
        recap: makeRecap({ claude, codex, unknown }),
      })),
    )
    expect(deriveAgentStory(months, yearWindow).kind).toBe("second-agent")
  })
})

describe("deriveAgentStory with incomplete month coverage", () => {
  // Codex ran in January, January's read failed, and February onward has both agents. Reading
  // the remaining months as a complete series says Codex arrived in March, which is false.
  const months = [
    { label: "F", month: "2026-02", total: 10, byAgent: { claude: 10 } },
    { label: "M", month: "2026-03", total: 12, byAgent: { claude: 8, codex: 4 } },
    { label: "A", month: "2026-04", total: 14, byAgent: { claude: 9, codex: 5 } },
  ] as unknown as Parameters<typeof deriveAgentStory>[0]

  const recap = {
    agents: {
      claude: { me: { checkpoints: 27 } },
      codex: { me: { checkpoints: 9 } },
    },
  } as unknown as Parameters<typeof deriveAgentStory>[1]

  it("names the arrival month when every month was read", () => {
    const story = deriveAgentStory(months, recap, 0)
    expect(story.kind).toBe("second-agent")
    expect(story.arrivedMonth).toBe("2026-03")
  })

  it("withholds the arrival month when a month did not come back", () => {
    const story = deriveAgentStory(months, recap, 1)
    expect(story.arrivedMonth).toBeNull()
    // The totals are from the window read, which is one call and complete, so they still stand.
    expect(story.leadTotal).toBe(27)
    expect(story.newcomerTotal).toBe(9)
  })
})
