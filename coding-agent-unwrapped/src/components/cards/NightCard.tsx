import { CardFrame, Headline, Sub, hourLabel, type UnwrappedCardProps } from "./CardFrame"

export function NightCard({ profile }: UnwrappedCardProps) {
  const { hours, hoursUnavailable } = profile
  // Every claim here is derived from the hour series, so it is the hour series that decides
  // whether there is anything to claim. The profile's own isEmpty covers recap, not these rows.
  // `hoursUnavailable` splits the empty case in two: rows that came back with nothing in them,
  // and a read that never came back. Both leave the card silent; only one is about the person.
  const noHours = hours.isEmpty
  const pct = Math.round(hours.lateShare * 100)
  // Only state a ratio the reader can hold in their head, and only when it is a whole-ish one.
  const ratio = hours.lateShare >= 0.05 ? Math.round(1 / hours.lateShare) : null

  return (
    <CardFrame
      label="Night shift"
      index={3}
      mark="double-diamond"
      colour="black"
      proof={
        <span data-testid="night-proof">
          {hoursUnavailable
            ? `The /me/activity read failed for this visit, in ${profile.timezone}. No hour rows means no claim about your hours, and nothing else on the deck depends on them.`
            : `Hour rows from /me/activity${noHours ? "" : ` for ${profile.hoursWindowLabel}`}, bucketed in ${profile.timezone}. They count contributions, not checkpoints: the two series use different units, so no checkpoint figure is derived here. Late means 22:00 to 04:59.`}
        </span>
      }
    >
      <Headline>
        {hoursUnavailable
          ? "Your hours didn't load."
          : noHours
            ? "No hours to read yet."
            : `${pct}% of your tracked activity lands after 10pm.`}
      </Headline>

      <Sub>
        {hoursUnavailable
          ? "This card reads one endpoint, and that endpoint did not answer. Reload to try again."
          : noHours
            ? "/me/activity returned no hour rows for this window, so this card makes no claim about when you work. A zero here would be a measurement nobody took."
            : ratio === null
              ? "That is a thin slice of the day, measured against every hour row in the window."
              : `About one hour row in ${ratio} lands in that band, counted against every hour row in the window.`}
      </Sub>

      {noHours ? null : (
        <dl className="flex flex-col gap-3 border-y border-subtle py-4">
          <div className="flex flex-col gap-1" data-testid="night-late-hour">
            <dt className="font-mono text-[0.7rem] tracking-[0.14em] text-muted uppercase">
              Busiest late hour
            </dt>
            <dd className="font-headline text-4xl leading-none text-violet-700 tabular-nums dark:text-violet-400">
              {hours.busiestLateHour === null ? "none" : hourLabel(hours.busiestLateHour)}
            </dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="font-mono text-[0.7rem] tracking-[0.14em] text-muted uppercase">
              First small hour you never touched
            </dt>
            <dd className="font-mono text-lg text-default tabular-nums">
              {hours.firstEmptySmallHour === null
                ? "you touched every hour from 01:00 to 05:00"
                : hourLabel(hours.firstEmptySmallHour)}
            </dd>
          </div>
        </dl>
      )}
    </CardFrame>
  )
}
