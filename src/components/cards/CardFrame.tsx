import type { ReactNode } from "react"

import type { UnwrappedProfile } from "@/data/unwrappedProfile"

export interface UnwrappedCardProps {
  profile: UnwrappedProfile
  personal?: boolean
}

/**
 * Ski-resort trail signage, adapted to the app's own tokens. Surfaces, text and borders use the
 * semantic tokens so the deck follows the app's light and dark themes; the route colours below
 * are the repo's palette scales, not new constants.
 */
export type RouteMark = "circle" | "square" | "diamond" | "double-diamond"

/**
 * Grade colours, printed the way a piste map prints them rather than picked off a framework
 * swatch: the green of a green circle, the blue of a blue square, and the blaze a marker pole
 * is tipped with. Every one of these is a fixed hex in styles.css, used in both themes, so a
 * grade cannot change meaning between light and dark.
 */
export const ROUTE_COLOURS = {
  blaze: "text-blaze",
  blue: "text-piste",
  green: "text-pine",
  brass: "text-[#B8860B] dark:text-[#D9A441]",
  black: "text-[#1C2B35] dark:text-[#C6D6E0]",
  pine: "text-pine",
  slate: "text-muted",
} as const

export type RouteColour = keyof typeof ROUTE_COLOURS

/** Two-digit, zero-padded. The card numbers and the deck counter both print this way. */
export function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

/** "22:00". The hour axis is already an integer hour, so no date formatting is involved. */
export function hourLabel(hour: number): string {
  return `${pad2(hour)}:00`
}

function MarkGlyph({ mark, colour }: { mark: RouteMark; colour: RouteColour }) {
  const shape =
    mark === "circle" ? "rounded-full" : mark === "square" ? "rounded-[1px]" : "rotate-45"
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center gap-1 ${ROUTE_COLOURS[colour]}`}
    >
      <span className={`size-2.5 bg-current ${mark === "double-diamond" ? "rotate-45" : shape}`} />
      {mark === "double-diamond" ? <span className="size-2.5 rotate-45 bg-current" /> : null}
    </span>
  )
}

/**
 * One deck card: a labelled region, a sign head, the body, and the proof line that names where
 * the card's figures came from. Nothing here animates in, so every card is readable at rest.
 */
export function CardFrame({
  label,
  heading = label,
  index,
  mark,
  colour,
  children,
  proof,
}: {
  label: string
  heading?: string
  index?: number
  mark: RouteMark
  colour: RouteColour
  children: ReactNode
  proof: ReactNode
}) {
  return (
    <section
      aria-label={label}
      className="flex size-full shrink-0 snap-start flex-col px-0.5 sm:px-1"
    >
      {/* A sign has an edge you can see from the lift. The card used to be a hairline the same
          value as the page, which left it reading as a vague lighter rectangle. */}
      <article className="recap-sheet flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto border border-default bg-raised p-5 sm:px-9 sm:py-7 [@media(max-height:38rem)]:gap-3 [@media(max-height:38rem)]:p-4">
        {/*
          The signpost. It was a tracked-out all-caps eyebrow with the card number and name
          joined by a middle dot, and the year set the same way on the right: two identical
          label rows, the commonest tell there is. A real sign reads as one line, left, with
          the grade badge doing the work the capitals were doing.

          The number stays, because this deck genuinely is a sequence of ten and a reader uses
          it to know where they are. The year moved to the cover, which is the only card that
          needs to say it.
        */}
        <header className="flex items-baseline gap-2.5 border-b border-subtle pb-2.5">
          <MarkGlyph mark={mark} colour={colour} />
          {index !== undefined ? (
            <span className="font-mono text-legend text-muted tabular-nums">{pad2(index)}</span>
          ) : null}
          <h2 className="font-sign text-lede leading-none font-600 tracking-tight text-default">
            {heading}
          </h2>
        </header>

        {/*
          Two elements, and both are load-bearing.

          This box used to be `min-h-0 flex-1 justify-center` with the children directly inside.
          A card taller than the slot then shrank the box below its content and painted over the
          proof line underneath, because nothing at this level clipped or scrolled. Dropping
          `min-h-0` alone did not fix it: the box still resolved shorter than its content, so the
          article never saw anything to scroll.

          So the region scrolls, and the centring moved to `my-auto` on the inner box.
          `justify-center` on a scroll container clips the top of content taller than the box and
          makes it unreachable; auto margins collapse to zero when there is no room to spare and
          centre when there is.
        */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="recap-content my-auto flex flex-col gap-6">{children}</div>
        </div>

        <p
          data-testid="card-proof"
          className="max-w-[46ch] border-t border-subtle pt-2.5 font-text text-note text-muted"
        >
          {proof}
        </p>
      </article>
    </section>
  )
}

/** The display voice: condensed, loud, and the only place the headline face is used. */
/** The card's own voice: condensed, heavy, tight. Not an <h2>: the signpost above is. */
export function Headline({
  children,
  className = "",
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <p
      className={`recap-headline font-sign text-sign leading-[0.92] font-700 tracking-[-0.02em] text-balance text-default sm:text-peak ${className}`}
    >
      {children}
    </p>
  )
}

export function Sub({
  children,
  testId,
  className = "",
}: {
  children: ReactNode
  testId?: string
  className?: string
}) {
  return (
    <p
      data-testid={testId}
      className={`recap-description max-w-[58ch] font-text text-body text-muted ${className}`}
    >
      {children}
    </p>
  )
}

/**
 * A legend key, which is what this always should have been.
 *
 * It was an eyebrow: tracked-out capitals sitting above a heading and restating it. That is
 * the single most recognisable piece of template chrome, and it appeared on nearly every card.
 * What a map puts in this position is a key, in small type, sentence case, next to a rule.
 */
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 font-text text-legend text-muted">
      <span aria-hidden className="h-px w-5 bg-[var(--border-strong)]" />
      {children}
    </p>
  )
}

/** A measured row: label left, figure right, hairline between. Deliberately not a card grid. */
export function StatRows({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <dl className="divide-y divide-subtle border-y border-subtle">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-6 py-2">
          <dt className="font-text text-note text-muted">{row.label}</dt>
          <dd className="text-right font-text text-lg font-medium text-default tabular-nums">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
