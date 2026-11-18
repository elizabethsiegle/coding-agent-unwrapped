import { CardFrame, Eyebrow, Sub, type UnwrappedCardProps } from "./CardFrame"

/**
 * One line per `persona.basis` value, exported so the colophon names the source this account's
 * title actually came from rather than one account's answer written out as a constant.
 */
export const BASIS_SOURCES: Record<string, string> = {
  skills: "Skill counts from /me/recap (agents[].me.skills).",
  "trail-phases": "Trail phases from your trail list, counted by phase.",
  agents: "Per-agent checkpoints from /me/recap.",
  "night-share": "Hour rows from /me/activity, a different window from the rest of the deck.",
  fallback: "No single pattern stood out, so no source decided this one.",
}

export function PersonaCard({ profile }: UnwrappedCardProps) {
  const { persona, trails } = profile
  const usesTrails = persona.basis.includes("trail-phases")

  return (
    <CardFrame
      label="Persona"
      index={8}
      mark="diamond"
      colour="blaze"
      proof={
        <>
          Decided from the figures named above and nothing else. The title set is fixed, and each
          title names the numbers that produced it.
        </>
      }
    >
      <Eyebrow>Your builder personality</Eyebrow>

      <h2 className="font-headline text-5xl leading-[0.9] tracking-tight text-orange-600 uppercase sm:text-7xl dark:text-orange-400">
        {persona.title}
      </h2>

      <Sub className="text-default">{persona.why}</Sub>

      <div
        data-testid="persona-receipt"
        className="flex max-w-md flex-col gap-2 border border-dashed border-subtle px-4 py-3 font-mono text-xs leading-6 text-muted motion-safe:rotate-[-0.4deg]"
      >
        <p className="tracking-[0.14em] text-muted uppercase">Receipt</p>
        <ul className="flex flex-col gap-1">
          {persona.basis.map((basis) => (
            <li key={basis}>{BASIS_SOURCES[basis] ?? basis}</li>
          ))}
        </ul>
        {trails.isUnavailable ? (
          <p>
            Your trail list did not load, and two of the five titles rest partly on trail phases.
            This one was decided without them, so it may not be the title your own trails would have
            produced.
          </p>
        ) : trails.isPartial ? (
          <p>
            Your trail list came back as a bounded first page, so the phase counts{" "}
            {usesTrails ? "behind this title " : ""}may be truncated and the title could change once
            the full list is read.
          </p>
        ) : null}
        <p>No ranking, no percentile, no time-saved estimate.</p>
      </div>
    </CardFrame>
  )
}
