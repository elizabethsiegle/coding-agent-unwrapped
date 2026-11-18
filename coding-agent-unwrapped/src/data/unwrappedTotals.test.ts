import { describe, expect, it } from "vitest"

import type { RecapResponse } from "./unwrappedQueries"
import { deriveTotals } from "./unwrappedTotals"

describe("deriveTotals", () => {
  it("reads totals from recap summary and rounds the daily rate", () => {
    const t = deriveTotals(
      {
        summary: { me: { checkpoints: 779, sessions: 117, tokens: 96882403 }, repoCount: 45 },
      } as RecapResponse,
      {
        firstDate: "2026-04-11",
        lastDate: "2026-11-10",
        totalDays: 214,
        activeDays: 88,
        idleDays: 126,
      },
    )
    expect(t).toMatchObject({
      checkpoints: 779,
      sessions: 117,
      repos: 45,
      tokens: 96882403,
      perActiveDay: 8.9,
    })
  })

  it("returns null rather than NaN when there are no active days", () => {
    const t = deriveTotals(
      {
        summary: { me: { checkpoints: 0, sessions: 0, tokens: 0 }, repoCount: 0 },
      } as RecapResponse,
      null,
    )
    expect(t.perActiveDay).toBeNull()
    expect(Number.isNaN(t.checkpoints)).toBe(false)
  })

  it("returns null when the window has zero active days", () => {
    const t = deriveTotals(
      {
        summary: { me: { checkpoints: 5, sessions: 1, tokens: 10 }, repoCount: 1 },
      } as RecapResponse,
      { firstDate: "2026-01-01", lastDate: "2026-01-01", totalDays: 1, activeDays: 0, idleDays: 1 },
    )
    expect(t.perActiveDay).toBeNull()
  })
})
