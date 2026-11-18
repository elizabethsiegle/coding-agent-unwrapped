import { describe, expect, it } from "vitest"

import type { HourlyContribution } from "@/data/apiTypes"

import { deriveHours } from "./unwrappedHours"

const COUNTS = [
  39, 9, 2, 7, 0, 21, 17, 42, 46, 81, 205, 133, 232, 43, 57, 77, 424, 78, 70, 38, 63, 101, 100, 94,
]
const hourly: Array<Pick<HourlyContribution, "hour" | "value">> = COUNTS.map((value, hour) => ({
  hour,
  value,
}))

describe("deriveHours", () => {
  it("buckets 24 hours and finds the peak", () => {
    const p = deriveHours(hourly)
    expect(p.hours).toHaveLength(24)
    expect(p.peakHour).toBe(16)
    expect(p.busiestLateHour).toBe(22)
    expect(p.firstEmptySmallHour).toBe(4)
    expect(p.midnightCount).toBe(39)
  })

  it("computes the late share over hours 22 to 04", () => {
    expect(deriveHours(hourly).lateShare).toBeCloseTo(0.127, 3)
  })

  it("returns a zero share rather than NaN for an empty record", () => {
    const p = deriveHours([])
    expect(p.lateShare).toBe(0)
    expect(p.hours).toHaveLength(24)
    expect(p.hours.every((h) => h === 0)).toBe(true)
    expect(p.peakSessionHours).toBeNull()
    expect(p.busiestLateHour).toBeNull()
    expect(p.isEmpty).toBe(true)
  })

  it("flags a record with rows as not empty, so cards can gate on the hour series", () => {
    expect(deriveHours(hourly).isEmpty).toBe(false)
    expect(deriveHours([{ hour: 11, value: 0 }]).isEmpty).toBe(true)
  })

  it("sums several rows for the same hour", () => {
    const p = deriveHours([
      { hour: 3, value: 2 },
      { hour: 3, value: 5 },
    ])
    expect(p.hours[3]).toBe(7)
  })

  it("returns null when no small hour is empty", () => {
    const rows = [1, 2, 3, 4, 5].map((hour) => ({ hour, value: 1 }))
    expect(deriveHours(rows).firstEmptySmallHour).toBeNull()
  })

  it("takes peak session length from continuity, not wall clock", () => {
    expect(deriveHours(hourly, { continuity_hours: 2.8 }).peakSessionHours).toBe(2.8)
  })
})
