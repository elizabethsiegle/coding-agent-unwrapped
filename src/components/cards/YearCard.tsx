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
          /me/recap
          {window &&
            !profile.isEmpty &&
            ` · ${window.totalDays} recorded ${window.totalDays === 1 ? "date" : "dates"}, ${profile.windowLabel}`}
        </>
      }
    >
      <Headline>
        {profile.isEmpty || window === null
          ? "No checkpoints recorded."
          : `Checkpoints on ${window.activeDays} ${window.activeDays === 1 ? "day" : "days"}.`}
      </Headline>

      <Sub testId="year-sub">
        {!profile.isEmpty &&
          totals.perActiveDay !== null &&
          `You averaged ${totals.perActiveDay} ${totals.perActiveDay === 1 ? "checkpoint" : "checkpoints"} per checkpoint day. `}
        Days with commits but no Entire checkpoint fall outside this count.
      </Sub>

      <StatRows rows={rows} />
    </CardFrame>
  )
}
