import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { CardFrame, Headline, pad2, Sub, type UnwrappedCardProps } from "./CardFrame"
import { BASIS_SOURCES } from "./PersonaCard"

/**
 * This card's whole job is naming where each card's numbers came from, so every row it can get
 * wrong has to be derived rather than written down. The persona row is the one that varies by
 * account: `derivePersona` has four outcomes resting on three different bases, so a fixed
 * "skill counts" tells a NIGHT SHIFT user their title came from somewhere it did not.
 *
 * One row per card, numbered from position rather than by hand. The hand-written numbers went
 * stale the moment a card was removed, and a provenance card that misnumbers its own rows is
 * wrong about the one thing it exists to be right about.
 */
function ledgerFor(profile: UnwrappedProfile): Array<{ card: string; source: string }> {
  const basis = profile.persona.basis
  const personaSource =
    basis.length === 0
      ? "no source decided this one"
      : basis.map((b) => BASIS_SOURCES[b] ?? b).join(" ")
  // A source that did not answer is still this card's business. Naming an endpoint without
  // saying it returned nothing is the one failure this card exists to prevent: the reader goes
  // looking for figures the deck never had.
  const noHours = profile.hoursUnavailable
  const didNotLoad = (source: string) => `${source}: did not load on this visit`
  const hourSource = "/me/activity: hourly_contributions"
  const rhythmSource = "/me/recap for months and streaks, /me/activity for the hour bars"
  const rows: Array<{ card: string; source: string }> = [
    { card: "Cover", source: "/me/recap: summary.me, repoCount, daily" },
    { card: "Your year", source: "/me/recap: daily rows inside the window" },
    { card: "Rhythm", source: noHours ? didNotLoad(rhythmSource) : rhythmSource },
    { card: "Night shift", source: noHours ? didNotLoad(hourSource) : hourSource },
    {
      card: "Agents",
      source:
        profile.monthsMissing > 0
          ? `/me/recap: agents[].me.checkpoints, one call per month, ${profile.monthsMissing} of which did not load`
          : "/me/recap: agents[].me.checkpoints, one call per month",
    },
    { card: "Words", source: "no source: transcript text is not available here" },
    { card: "Skills", source: "/me/recap: agents[].me.skills" },
    { card: "Persona", source: personaSource },
    {
      // Every source `buildSharePayload` can draw on, not only the one this row used to name.
      card: "Share",
      source:
        "/me/recap, and /me/activity for the peak hour when that toggle is on: the card names each row",
    },
  ]
  rows.push({
    card: "Colophon",
    source: `this card: written from the ${rows.length} above, nothing fetched`,
  })
  return rows.map((row, i) => ({ ...row, card: `${pad2(i)} ${row.card}` }))
}

export function ColophonCard({ profile }: UnwrappedCardProps) {
  const ledger = ledgerFor(profile)

  return (
    <CardFrame
      label="Colophon"
      index={9}
      mark="square"
      colour="slate"
      proof={
        <>
          Every figure in this deck is rendered from the values those endpoints returned, for{" "}
          {profile.windowLabel}. No projections, no rankings, no estimates of time saved.
        </>
      }
    >
      <Headline>How this was made.</Headline>

      <Sub>
        One line per card, naming where its numbers came from. Where two cards use different
        windows, the card says so rather than this page.
      </Sub>

      <dl
        data-testid="colophon-ledger"
        className="flex flex-col divide-y divide-subtle border-y border-subtle font-mono text-xs"
      >
        {ledger.map((row) => (
          <div key={row.card} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-6">
            <dt className="w-36 shrink-0 tracking-[0.1em] text-muted uppercase">{row.card}</dt>
            <dd className="text-default">{row.source}</dd>
          </div>
        ))}
      </dl>

      <p className="max-w-prose font-mono text-xs leading-6 text-muted">
        The session that designed this deck is itself a checkpoint in your {UNWRAPPED_YEAR}. It will
        show up in next year&apos;s.
      </p>
    </CardFrame>
  )
}
