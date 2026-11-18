import type { RecapResponse } from "./unwrappedQueries"

type Daily = RecapResponse["daily"]

export interface UnwrappedWindow {
  firstDate: string
  lastDate: string
  totalDays: number
  activeDays: number
  idleDays: number
}

const MS_PER_DAY = 86_400_000

// Day number for a "YYYY-MM-DD" key. Used only to test adjacency between rows.
function dayIndex(date: string): number {
  const [y, m, d] = date.split("-").map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / MS_PER_DAY)
}

// Rows from the first to the last date with activity. The zero-filled leading
// and trailing emptiness of the calendar is outside the window, so it is never
// counted as time off.
function windowRows(daily: Daily): Daily {
  const first = daily.findIndex((r) => r.count > 0)
  if (first === -1) return []
  let last = daily.length - 1
  while (daily[last].count <= 0) last--
  return daily.slice(first, last + 1)
}

export function deriveWindow(daily: Daily): UnwrappedWindow | null {
  const rows = windowRows(daily)
  if (rows.length === 0) return null
  const activeDays = rows.filter((r) => r.count > 0).length
  return {
    firstDate: rows[0].date,
    lastDate: rows[rows.length - 1].date,
    totalDays: rows.length,
    activeDays,
    idleDays: rows.length - activeDays,
  }
}

function longestRun(
  rows: Daily,
  matches: (count: number) => boolean,
): { days: number; endedOn: string } | null {
  let best: { days: number; endedOn: string } | null = null
  let run = 0
  let prev: string | null = null
  for (const row of rows) {
    if (!matches(row.count)) {
      run = 0
      prev = null
      continue
    }
    // A missing row is absence of data, so it breaks the run rather than extending it.
    run = prev !== null && dayIndex(row.date) === dayIndex(prev) + 1 ? run + 1 : 1
    prev = row.date
    if (best === null || run > best.days) best = { days: run, endedOn: row.date }
  }
  return best
}

export function longestStreak(daily: Daily): { days: number; endedOn: string } | null {
  return longestRun(windowRows(daily), (c) => c > 0)
}

export function longestGap(daily: Daily): { days: number; endedOn: string } | null {
  return longestRun(windowRows(daily), (c) => c <= 0)
}

export function busiestDay(daily: Daily): { date: string; count: number } | null {
  let best: { date: string; count: number } | null = null
  for (const row of daily) {
    if (row.count > 0 && (best === null || row.count > best.count)) {
      best = { date: row.date, count: row.count }
    }
  }
  return best
}

export function monthTotals(daily: Daily): Array<{ month: string; count: number }> {
  const totals = new Map<string, number>()
  for (const row of daily) {
    if (row.count <= 0) continue
    const month = row.date.slice(0, 7)
    totals.set(month, (totals.get(month) ?? 0) + row.count)
  }
  return [...totals.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([month, count]) => ({ month, count }))
}
