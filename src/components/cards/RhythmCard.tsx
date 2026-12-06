import { useLayoutEffect, useRef } from "react"
import { mountRhythmPlot } from "../rhythmPlot"
import "../rhythmPlot.css"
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

export function RhythmCard({ profile }: UnwrappedCardProps) {
  const { calendar, hours, hoursUnavailable } = profile
  const biggest = biggestMonth(calendar.monthTotals)
  const { streak, busiest } = calendar

  const plot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!plot.current) return
    mountRhythmPlot(plot.current, [
      {
        interval: "month",
        title: "Checkpoints by month",
        unit: "checkpoints",
        period: profile.windowLabel,
        points: calendar.monthTotals.map((m) => ({
          label: formatCalendarDate(m.month, "month"),
          value: m.count,
        })),
      },
      {
        interval: "hour",
        title: "Contributions by hour",
        unit: "contributions",
        period: `${profile.hoursWindowLabel} · ${profile.timezone}`,
        points: hours.isEmpty
          ? []
          : hours.hours.map((value, i) => ({ label: hourLabel(i), value })),
      },
    ])
  }, [calendar, hours, profile.windowLabel, profile.hoursWindowLabel, profile.timezone])

  const rows = [
    {
      label: "Longest streak",
      value:
        streak === null
          ? "not recorded"
          : `${streak.days} ${streak.days === 1 ? "day" : "days"} to ${formatCalendarDate(streak.endedOn, "dateGB")}`,
    },
    {
      label: "Longest stretch (est.)",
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
      index={2}
      mark="diamond"
      colour="brass"
      proof={
        <>
          Checkpoints and streaks come from the recap calendar.{" "}
          {hoursUnavailable
            ? "The activity feed did not load."
            : `Hourly contributions cover a separate activity window, bucketed in ${profile.timezone}.`}{" "}
          Recap days use the server’s timezone.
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

      <div ref={plot} />
      {hours.isEmpty ? (
        <p className="border border-dashed border-subtle px-4 py-5 font-mono text-note leading-6 text-muted">
          {hoursUnavailable
            ? "The hourly read did not come back. Hourly contributions are unavailable."
            : "No hour rows for this window."}
        </p>
      ) : null}

      <StatRows rows={rows} />
    </CardFrame>
  )
}
