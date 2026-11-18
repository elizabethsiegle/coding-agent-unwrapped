/**
 * The date helpers the deck uses, ported from the monorepo's `lib/date` with the same
 * behaviour and the same UTC discipline. Only the formats the cards print are defined.
 */

const DATE_FORMATS = {
  /** Mar */
  month: { locale: "en-US", options: { month: "short" } },
  /** Mar 5 */
  monthDay: { locale: "en-US", options: { month: "short", day: "numeric" } },
  /** Mar 5, 2026 */
  date: { locale: "en-US", options: { month: "short", day: "numeric", year: "numeric" } },
  /** March 2026 */
  monthYear: { locale: "en-US", options: { month: "long", year: "numeric" } },
  /** 5 Mar 2026 */
  dateGB: { locale: "en-GB", options: { day: "numeric", month: "short", year: "numeric" } },
} as const satisfies Record<string, { locale: string; options: Intl.DateTimeFormatOptions }>

export type DateFormat = keyof typeof DATE_FORMATS

const formatters = new Map<string, Intl.DateTimeFormat>()

function getFormatter(format: DateFormat, timeZone: string): Intl.DateTimeFormat {
  const key = `${format}|${timeZone}`
  let formatter = formatters.get(key)
  if (!formatter) {
    const { locale, options } = DATE_FORMATS[format]
    formatter = new Intl.DateTimeFormat(locale, { ...options, timeZone })
    formatters.set(key, formatter)
  }
  return formatter
}

/**
 * Format a "YYYY-MM" or "YYYY-MM-DD" key. Always read as UTC, because the keys come from the
 * server already bucketed in UTC: parsing them locally would shift a date across a boundary.
 * Returns an en dash for anything that is not a valid key, rather than "Invalid Date".
 */
export function formatCalendarDate(dateKey: string, format: DateFormat): string {
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(dateKey)
  if (!match) return "n/a"
  const [, year, month, day] = match
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day ?? 1)))
  return getFormatter(format, "UTC").format(date)
}

export function getBrowserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

function asDate(value: Date | string | number): Date {
  return value instanceof Date ? value : new Date(value)
}

/** "YYYY-MM" in UTC. */
export function toUtcMonthKey(value: Date | string | number): string {
  return asDate(value).toISOString().slice(0, 7)
}

/** Shift a "YYYY-MM" key by whole months. */
export function addMonthsToKey(monthKey: string, months: number): string {
  const [year, month] = monthKey.split("-").map(Number)
  return toUtcMonthKey(new Date(Date.UTC(year!, month! - 1 + months, 1)))
}
