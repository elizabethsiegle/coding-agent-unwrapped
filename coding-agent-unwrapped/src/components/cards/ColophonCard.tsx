import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"
import { BASIS_SOURCES } from "./PersonaCard"

/**
 * This card's whole job is naming where each card's numbers came from, so every row it can get
 * wrong has to be derived rather than written down. The persona row is the one that varies by
 * account: `derivePersona` has five outcomes resting on four different bases, so a fixed
 * "skill counts and trail phases" tells a NIGHT SHIFT user their title came from somewhere it
 * did not. One line per card, eleven cards, eleven rows.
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
  return [
    { card: "00 Cover", source: "/me/recap: summary.me, repoCount, daily" },
    { card: "01 Your year", source: "/me/recap: daily rows inside the window" },
    {
      card: "02 Trails",
      source: profile.trails.isUnavailable
        ? didNotLoad("your trail list")
        : "your trail list, counted by phase",
    },
    { card: "03 Rhythm", source: noHours ? didNotLoad(rhythmSource) : rhythmSource },
    { card: "04 Night shift", source: noHours ? didNotLoad(hourSource) : hourSource },
    {
      card: "05 Agents",
      source:
        profile.monthsMissing > 0
          ? `/me/recap: agents[].me.checkpoints, one call per month, ${profile.monthsMissing} of which did not load`
          : "/me/recap: agents[].me.checkpoints, one call per month",
    },
    { card: "06 Words", source: "no source: transcript text is not available here" },
    { card: "07 Skills", source: "/me/recap: agents[].me.skills" },
    { card: "08 Persona", source: personaSource },
    {
      // Every source `buildSharePayload` can draw on, not only the two this row used to name.
      // The trails row reads the trail list, and a provenance card that omits one of its own
      // three sources is wrong about the single thing it exists to be right about.
      card: "09 Share",
      source:
        "/me/recap, your trail list for the trails row, and /me/activity for the peak hour when that toggle is on: the card names each row",
    },
    { card: "10 Colophon", source: "this card: written from the ten above, nothing fetched" },
  ]
}

export function ColophonCard({ profile }: UnwrappedCardProps) {
  const ledger = ledgerFor(profile)

  return (
    <CardFrame
      label="Colophon"
      index={11}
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
