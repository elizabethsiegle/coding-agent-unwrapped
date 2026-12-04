import { describe, expect, it } from "vitest"

import {
  busiestDay,
  deriveWindow,
  longestGap,
  longestStreak,
  monthTotals,
} from "./unwrappedCalendar"

const daily = [
  { date: "2026-01-01", count: 0 },
  { date: "2026-04-11", count: 2 },
  { date: "2026-04-12", count: 0 },
  { date: "2026-04-13", count: 5 },
  { date: "2026-04-14", count: 1 },
  { date: "2026-12-31", count: 0 },
]

describe("unwrappedCalendar", () => {
  it("bounds the window to dates that actually have activity", () => {
    expect(deriveWindow(daily)).toEqual({
      firstDate: "2026-04-11",
      lastDate: "2026-04-14",
      totalDays: 4,
      activeDays: 3,
      idleDays: 1,
    })
  })

  it("returns null when nothing is active", () => {
    expect(deriveWindow([{ date: "2026-01-01", count: 0 }])).toBeNull()
    expect(longestStreak([{ date: "2026-01-01", count: 0 }])).toBeNull()
    expect(longestGap([{ date: "2026-01-01", count: 0 }])).toBeNull()
    expect(busiestDay([{ date: "2026-01-01", count: 0 }])).toBeNull()
  })

  it("counts the longest run of consecutive active days", () => {
    expect(longestStreak(daily)).toEqual({ days: 2, endedOn: "2026-04-14" })
  })

  it("ignores the zero-filled tail when measuring the longest gap", () => {
    expect(longestGap(daily)).toEqual({ days: 1, endedOn: "2026-04-12" })
  })

  it("reports no gap when every day in the window is active", () => {
    expect(
      longestGap([
        { date: "2026-04-11", count: 1 },
        { date: "2026-04-12", count: 1 },
      ]),
    ).toBeNull()
  })

  it("finds the single busiest day", () => {
    expect(busiestDay(daily)).toEqual({ date: "2026-04-13", count: 5 })
  })

  it("totals months inside the observed activity window", () => {
    expect(
      monthTotals([
        { date: "2026-03-31", count: 1 },
        { date: "2026-04-15", count: 0 },
        { date: "2026-05-01", count: 2 },
      ]),
    ).toEqual([
      { month: "2026-03", count: 1 },
      { month: "2026-04", count: 0 },
      { month: "2026-05", count: 2 },
    ])
    expect(monthTotals(daily)).toEqual([{ month: "2026-04", count: 8 }])
  })
})
