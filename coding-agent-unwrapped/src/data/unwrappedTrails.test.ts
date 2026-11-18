import { describe, expect, it } from "vitest"

import { countPhases, pickStalledTrails, trailTotal, type TrailPhase } from "./unwrappedTrails"

interface FixtureTrail {
  id: string
  number: number
  url: string
  title: string
  phase: TrailPhase
}

function trail(number: number, title: string, phase: TrailPhase): FixtureTrail {
  return { id: `trail-${number}`, number, url: `https://entire.com/t/${number}`, title, phase }
}

// Mirrors the reference account: 26 complete, 13 building, 11 planning out of 50.
const trails: FixtureTrail[] = [
  ...Array.from({ length: 26 }, (_, i) => trail(100 + i, `shipped change number ${i}`, "complete")),
  ...Array.from({ length: 13 }, (_, i) =>
    trail(200 + i, `in flight change number ${i}`, "building"),
  ),
  trail(59, "test", "planning"),
  trail(60, "trail", "planning"),
  trail(29, "make background red", "planning"),
  trail(45, "change background to green", "planning"),
  trail(51, "swap the paper background for a soft bay blue", "planning"),
  trail(70, "rework the onboarding flow for first time visitors", "planning"),
  trail(71, "add a settings page with notification preferences", "planning"),
  trail(72, "investigate flaky checkpoint sync on large repositories", "planning"),
  trail(73, "migrate the legacy session export to the new format", "planning"),
  trail(74, "document the agent hook lifecycle for contributors", "planning"),
  trail(75, "explore a cheaper way to index transcripts overnight", "planning"),
]

// The phase enum has four values, and `closed` is the one that used to be dropped on the floor:
// a list of 50 with 10 closed was counted as 40, which the user can disprove from their own
// trail list.
const trailsWithClosed: FixtureTrail[] = [
  ...trails,
  ...Array.from({ length: 10 }, (_, i) => trail(300 + i, `abandoned idea number ${i}`, "closed")),
]

describe("unwrappedTrails", () => {
  it("counts trails by phase", () => {
    expect(countPhases(trails)).toEqual({ complete: 26, building: 13, planning: 11, closed: 0 })
  })

  it("counts closed trails rather than dropping them", () => {
    expect(countPhases(trailsWithClosed)).toEqual({
      complete: 26,
      building: 13,
      planning: 11,
      closed: 10,
    })
  })

  it("counts every trail in the list towards the total", () => {
    expect(trailTotal(countPhases(trailsWithClosed))).toBe(trailsWithClosed.length)
    expect(trailTotal(countPhases(trailsWithClosed))).toBe(60)
  })

  it("leaves closed trails out of the stalled list, which is a planning list", () => {
    expect(pickStalledTrails(trailsWithClosed).map((t) => t.number)).toEqual([29, 45, 51])
  })

  it("picks the shortest multi-word planning trails", () => {
    expect(pickStalledTrails(trails).map((t) => t.number)).toEqual([29, 45, 51])
  })

  it("passes through only id, number, url and title", () => {
    expect(pickStalledTrails(trails, 1)).toEqual([
      { id: "trail-29", number: 29, url: "https://entire.com/t/29", title: "make background red" },
    ])
  })

  it("excludes placeholder titles shorter than three words", () => {
    const picked = pickStalledTrails([
      { id: "a", number: 59, url: "u", title: "test", phase: "planning" },
      { id: "b", number: 29, url: "u", title: "make background red", phase: "planning" },
    ])
    expect(picked.map((t) => t.number)).toEqual([29])
  })

  it("returns nothing when every trail is complete", () => {
    expect(
      pickStalledTrails([
        { id: "c", number: 1, url: "u", title: "ship the thing", phase: "complete" },
      ]),
    ).toEqual([])
  })

  it("handles an empty list", () => {
    expect(countPhases([])).toEqual({ complete: 0, building: 0, planning: 0, closed: 0 })
    expect(trailTotal(countPhases([]))).toBe(0)
    expect(pickStalledTrails([])).toEqual([])
  })
})
