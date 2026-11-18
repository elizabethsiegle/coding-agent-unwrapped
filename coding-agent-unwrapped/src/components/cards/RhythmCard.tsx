import { formatCalendarDate } from "@/lib/date"

import { CardFrame, Headline, StatRows, Sub, hourLabel, type UnwrappedCardProps } from "./CardFrame"

type MonthTotal = { month: string; count: number }

function biggestMonth(months: MonthTotal[]): MonthTotal | null {
  let best: MonthTotal | null = null
  for (const m of months) if (best === null || m.count > best.count) best = m
  return best
}

function joinNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/**
 * " more than Apr, May and Jul combined", and only when the three quietest months really do
 * add up to less than the biggest one. Otherwise the clause is dropped rather than softened.
 */
function combinedClause(months: MonthTotal[], biggest: MonthTotal): string {
  const others = months
    .filter((m) => m.month !== biggest.month)
    .toSorted((a, b) => a.count - b.count)
  if (others.length < 3) return ""
  const three = others.slice(0, 3)
  const sum = three.reduce((s, m) => s + m.count, 0)
  if (sum >= biggest.count) return ""
  return `, more than ${joinNames(three.map((m) => formatCalendarDate(m.month, "month")))} combined`
}

function HourHistogram({ hours }: { hours: number[] }) {
  const max = Math.max(...hours, 1)
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden="true" className="flex h-24 items-end gap-[3px]">
        {hours.map((value, hour) => (
          <div
            key={hour}
            className="flex-1 bg-amber-600/80 motion-safe:transition-[height] motion-safe:duration-500 dark:bg-amber-400/70"
            style={{ height: `${Math.max(2, Math.round((value / max) * 100))}%` }}
          />
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex justify-between font-mono text-[0.6rem] tracking-[0.14em] text-muted"
      >
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  )
}

export function RhythmCard({ profile }: UnwrappedCardProps) {
  const { calendar, hours, hoursUnavailable } = profile
  const biggest = biggestMonth(calendar.monthTotals)
  const { streak, busiest } = calendar

  const rows = [
    {
      label: "Longest streak",
      value:
        streak === null
          ? "not recorded"
          : `${streak.days} days to ${formatCalendarDate(streak.endedOn, "dateGB")}`,
    },
    {
      label: "Peak session length",
      value:
        hours.peakSessionHours === null
          ? // Both read null, so the row has to name which null this is.
            hoursUnavailable
            ? "did not load"
            : "not reported"
          : `${hours.peakSessionHours}h`,
    },
  ]

  return (
    <CardFrame
      label="Rhythm"
      index={3}
      mark="diamond"
      colour="brass"
      proof={
        <>
          Monthly totals, the streak and the biggest day come from /me/recap
          {profile.isEmpty ? "" : ` for ${profile.windowLabel}`}.{" "}
          {hoursUnavailable ? (
            <>
              The hour bars come from /me/activity, which did not answer on this visit, so this card
              is the recap half only.
            </>
          ) : (
            <>
              The hour bars come from /me/activity, a different activity window
              {hours.isEmpty ? "" : ` (${profile.hoursWindowLabel})`}, bucketed in{" "}
              {profile.timezone}, and they count contributions rather than checkpoints.
            </>
          )}{" "}
          Recap buckets its days server-side, so a busiest day or a streak boundary can sit a day
          away from your own clock.
        </>
      }
    >
      <Headline>
        {biggest === null
          ? "No months to compare yet."
          : `${formatCalendarDate(biggest.month, "monthYear")} ate your year.`}
      </Headline>

      <Sub>
        {biggest === null
          ? "Once a month has checkpoints in it, this card compares them."
          : `${biggest.count} checkpoints in ${formatCalendarDate(biggest.month, "month")}${combinedClause(calendar.monthTotals, biggest)}.`}
        {busiest !== null
          ? ` Your single biggest day was ${formatCalendarDate(busiest.date, "dateGB")}: ${busiest.count} checkpoints.`
          : ""}
        {hours.isEmpty ? "" : ` Across the day, you peak at ${hourLabel(hours.peakHour)}.`}
      </Sub>

      {hours.isEmpty ? (
        <p className="border border-dashed border-subtle px-4 py-5 font-mono text-xs leading-6 text-muted">
          {hoursUnavailable
            ? "The hourly read did not come back, so there are no bars to draw. The months above are unaffected."
            : "No hour rows for this window, so there are no bars to draw and no peak hour to name."}
        </p>
      ) : (
        <HourHistogram hours={hours.hours} />
      )}

      <StatRows rows={rows} />
    </CardFrame>
  )
}
