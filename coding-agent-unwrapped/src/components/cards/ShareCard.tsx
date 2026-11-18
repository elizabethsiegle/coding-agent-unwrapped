import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { ShareComposer } from "../ShareComposer"
import { CardFrame, Eyebrow, type UnwrappedCardProps } from "./CardFrame"

/**
 * Position 10 owns its layout and its registry slot only. The composed image, the per-stat
 * privacy toggles and the download belong to ShareComposer, which mounts in the seam below.
 * Nothing that names a repo, a trail or a prompt appears on this card.
 */
export function ShareCard({ profile }: UnwrappedCardProps) {
  const { totals, window } = profile

  const cells = [
    { label: "Checkpoints", value: String(totals.checkpoints) },
    { label: "Sessions", value: String(totals.sessions) },
    { label: "Repos", value: String(totals.repos) },
    { label: "Days on", value: window === null ? "0" : String(window.activeDays) },
    { label: "Days off", value: window === null ? "0" : String(window.idleDays) },
    {
      label: "Per active day",
      value: totals.perActiveDay === null ? "not yet" : String(totals.perActiveDay),
    },
  ]

  return (
    <CardFrame
      label="Share"
      index={10}
      mark="circle"
      colour="green"
      proof={
        <>
          The six figures above come from /me/recap for {profile.windowLabel}. The image can carry
          two more: a trails row counted from your trail list, and a peak hour from /me/activity,
          which covers a shorter window. Every row on the image names its own figure. The deck is
          private to you; the composer below is the boundary. Each stat has its own toggle, the
          covered window is carried whatever you switch off, and no repository name, trail title or
          prompt text can reach an export.
        </>
      }
    >
      <Eyebrow>Your {UNWRAPPED_YEAR}, in one card</Eyebrow>

      <dl className="grid grid-cols-2 gap-px border border-subtle bg-sunken sm:grid-cols-3">
        {cells.map((cell) => (
          <div key={cell.label} className="flex flex-col gap-1 bg-raised px-4 py-3">
            <dt className="font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">
              {cell.label}
            </dt>
            <dd className="font-headline text-3xl leading-none text-default tabular-nums">
              {cell.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 font-mono text-xs text-muted">
        <span className="text-emerald-700 dark:text-emerald-400">{profile.persona.title}</span>
        <span>{profile.handle}</span>
        <span>{profile.windowLabel}</span>
        <span className="tracking-[0.18em] uppercase">entire.com</span>
      </div>

      <div data-testid="share-composer-slot" className="border-t border-subtle pt-6">
        <ShareComposer profile={profile} />
      </div>
    </CardFrame>
  )
}
