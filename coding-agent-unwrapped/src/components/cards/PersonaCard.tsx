import { CardFrame, Eyebrow, Sub, type UnwrappedCardProps } from "./CardFrame"

/**
 * One line per `persona.basis` value, exported so the colophon names the source this account's
 * title actually came from rather than one account's answer written out as a constant.
 */
export const BASIS_SOURCES: Record<string, string> = {
  skills: "Skill counts from /me/recap (agents[].me.skills).",
  agents: "Per-agent checkpoints from /me/recap.",
  "night-share": "Hour rows from /me/activity, a different window from the rest of the deck.",
  fallback: "No single pattern stood out, so no source decided this one.",
}

export function PersonaCard({ profile }: UnwrappedCardProps) {
  const { persona } = profile

  return (
    <CardFrame
      label="Persona"
      index={7}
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
        <p>No ranking, no percentile, no time-saved estimate.</p>
      </div>
    </CardFrame>
  )
}
