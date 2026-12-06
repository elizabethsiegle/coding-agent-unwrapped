import type { HourlyContribution } from "@/data/apiTypes"

export interface HourProfile {
  hours: number[]
  peakHour: number
  lateShare: number
  midnightCount: number
  firstEmptySmallHour: number | null
  busiestLateHour: number | null
  peakSessionHours: number | null
  /**
   * True when no hourly row carried a value. Cards gate every hour-derived claim on this, not on
   * the profile's `isEmpty`: /me/activity covers a shorter window than recap, so an account can
   * have checkpoints and no hour rows at all, and `peakHour` is 0 for that record.
   */
  isEmpty: boolean
}

const LATE_HOURS = [22, 23, 0, 1, 2, 3, 4]
const SMALL_HOURS = [1, 2, 3, 4, 5]

/**
 * Hour-of-day profile. Reads only hour and value from the hourly rows, and
 * the longest-stretch estimate only from stats.continuity_hours (never wall clock).
 */
export function deriveHours(
  hourly: Array<Pick<HourlyContribution, "hour" | "value">>,
  stats?: { continuity_hours: number },
): HourProfile {
  const hours = Array.from({ length: 24 }, () => 0)
  for (const row of hourly) {
    if (Number.isInteger(row.hour) && row.hour >= 0 && row.hour < 24) hours[row.hour] += row.value
  }

  const total = hours.reduce((a, b) => a + b, 0)
  const lateTotal = LATE_HOURS.reduce((a, h) => a + hours[h], 0)

  let peakHour = 0
  for (let h = 1; h < 24; h++) if (hours[h] > hours[peakHour]) peakHour = h

  let busiestLateHour: number | null = null
  for (const h of LATE_HOURS) {
    if (hours[h] > 0 && (busiestLateHour === null || hours[h] > hours[busiestLateHour])) {
      busiestLateHour = h
    }
  }

  return {
    hours,
    peakHour,
    lateShare: total === 0 ? 0 : lateTotal / total,
    midnightCount: hours[0],
    firstEmptySmallHour: SMALL_HOURS.find((h) => hours[h] === 0) ?? null,
    busiestLateHour,
    peakSessionHours: stats ? stats.continuity_hours : null,
    isEmpty: total === 0,
  }
}
