import type { ReactNode } from "react"

import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { UNWRAPPED_LABEL } from "@/data/unwrappedYear"

export interface UnwrappedCardProps {
  profile: UnwrappedProfile
}

/**
 * Ski-resort trail signage, adapted to the app's own tokens. Surfaces, text and borders use the
 * semantic tokens so the deck follows the app's light and dark themes; the route colours below
 * are the repo's palette scales, not new constants.
 */
export type RouteMark = "circle" | "square" | "diamond" | "double-diamond"

export const ROUTE_COLOURS = {
  blaze: "text-orange-600 dark:text-orange-400",
  blue: "text-blue-600 dark:text-blue-400",
  green: "text-emerald-700 dark:text-emerald-400",
  brass: "text-amber-600 dark:text-amber-400",
  black: "text-violet-700 dark:text-violet-400",
  pine: "text-teal-700 dark:text-teal-400",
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
  index,
  mark,
  colour,
  children,
  proof,
}: {
  label: string
  index: number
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
      <article className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto border border-subtle bg-raised p-5 sm:px-9 sm:py-7">
        <header className="flex items-center gap-3 border-b border-subtle pb-3">
          <MarkGlyph mark={mark} colour={colour} />
          <span className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
            {pad2(index)} · {label}
          </span>
          <span className="ml-auto font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
            {UNWRAPPED_LABEL}
          </span>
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
          <div className="my-auto flex flex-col gap-6">{children}</div>
        </div>

        <p
          data-testid="card-proof"
          className="border-t border-subtle pt-3 font-mono text-[0.68rem] leading-5 text-muted"
        >
          {proof}
        </p>
      </article>
    </section>
  )
}

/** The display voice: condensed, loud, and the only place the headline face is used. */
export function Headline({
  children,
  className = "",
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <h2
      className={`font-headline text-3xl leading-[0.95] tracking-tight text-balance text-default sm:text-5xl ${className}`}
    >
      {children}
    </h2>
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
      className={`max-w-prose font-mono text-sm leading-6 text-muted ${className}`}
    >
      {children}
    </p>
  )
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">{children}</p>
  )
}

/** A measured row: label left, figure right, hairline between. Deliberately not a card grid. */
export function StatRows({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <dl className="divide-y divide-subtle border-y border-subtle">
      {rows.map((row) => (
        <div key={row.label} className="flex items-baseline justify-between gap-6 py-2">
          <dt className="font-mono text-[0.7rem] tracking-[0.14em] text-muted uppercase">
            {row.label}
          </dt>
          <dd className="font-mono text-lg text-default tabular-nums">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
