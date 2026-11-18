import type { UnwrappedWindow } from "./unwrappedCalendar"
import type { RecapResponse } from "./unwrappedQueries"

export interface UnwrappedTotals {
  checkpoints: number
  sessions: number
  repos: number
  tokens: number
  perActiveDay: number | null
}

// Checkpoints per active day, to one decimal. Null when there is no active day to
// divide by, so the page never renders NaN or Infinity.
function perActiveDay(checkpoints: number, window: UnwrappedWindow | null): number | null {
  if (window === null || window.activeDays <= 0) return null
  const rate = checkpoints / window.activeDays
  return Number.isFinite(rate) ? Math.round(rate * 10) / 10 : null
}

export function deriveTotals(
  recap: RecapResponse,
  window: UnwrappedWindow | null,
): UnwrappedTotals {
  const { me, repoCount } = recap.summary
  return {
    checkpoints: me.checkpoints,
    sessions: me.sessions,
    repos: repoCount,
    tokens: me.tokens,
    perActiveDay: perActiveDay(me.checkpoints, window),
  }
}
