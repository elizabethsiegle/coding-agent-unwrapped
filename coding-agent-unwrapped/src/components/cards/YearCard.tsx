import { formatNumber } from "@/lib/format"

import { CardFrame, Headline, StatRows, Sub, type UnwrappedCardProps } from "./CardFrame"

export function YearCard({ profile }: UnwrappedCardProps) {
  const { window, totals } = profile

  const rows = [
    { label: "Checkpoints", value: String(totals.checkpoints) },
    { label: "Sessions", value: String(totals.sessions) },
    { label: "Repos", value: String(totals.repos) },
    { label: "Tokens (rounded)", value: formatNumber(totals.tokens) },
  ]

  return (
    <CardFrame
      label="Your year"
      index={1}
      mark="square"
      colour="blue"
      proof={
        <>
          Day rows, checkpoints, sessions, repos and tokens from /me/recap. Days on and days off
          count rows inside your window, which is why they are not a calendar span.
        </>
      }
    >
      <Headline>
        {profile.isEmpty || window === null
          ? "No days on yet."
          : `${window.activeDays} days on, ${window.idleDays} days off.`}
      </Headline>

      <Sub testId="year-sub">
        {profile.isEmpty || window === null
          ? "Entire has no checkpoint rows for you yet, so there is no rate to report and nothing here is estimated."
          : `Entire holds a row for each of the ${window.totalDays} days from ${profile.windowLabel}, and you built on ${window.activeDays} of them${
              totals.perActiveDay === null
                ? "."
                : `, averaging ${totals.perActiveDay} checkpoints each time you turned up.`
            }`}
      </Sub>

      <StatRows rows={rows} />
    </CardFrame>
  )
}
