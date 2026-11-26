import { useCallback, useEffect, useRef, useState, type ComponentType } from "react"

import type { UnwrappedProfile } from "@/data/unwrappedProfile"

import {
  AgentsCard,
  ColophonCard,
  CoverCard,
  NightCard,
  PersonaCard,
  RhythmCard,
  ShareCard,
  SkillsCard,
  WordsCard,
  YearCard,
} from "./cards"
import { pad2, type UnwrappedCardProps } from "./cards/CardFrame"

export interface DeckCard {
  id: string
  label: string
  Component: ComponentType<UnwrappedCardProps>
}

// Each card owns a labelled <section>, which is already a region landmark, and the label here is
// the one it renders. Ten entries, in this order: the deck and its tests depend on both.
export const CARD_ORDER: DeckCard[] = [
  { id: "cover", label: "Cover", Component: CoverCard },
  { id: "year", label: "Your year", Component: YearCard },
  { id: "rhythm", label: "Rhythm", Component: RhythmCard },
  { id: "night", label: "Night shift", Component: NightCard },
  { id: "agents", label: "Agents", Component: AgentsCard },
  { id: "words", label: "Words", Component: WordsCard },
  { id: "skills", label: "Skills", Component: SkillsCard },
  { id: "persona", label: "Persona", Component: PersonaCard },
  { id: "share", label: "Share", Component: ShareCard },
  { id: "colophon", label: "Colophon", Component: ColophonCard },
]

const TOTAL = CARD_ORDER.length

/**
 * Where the share card sits, found rather than written down, so reordering the deck cannot
 * leave the jump pointing at whatever ended up in that slot.
 */
const SHARE_INDEX = CARD_ORDER.findIndex((card) => card.id === "share")

/**
 * How long the track must be quiet before its position is taken as final.
 *
 * Long enough that the gaps between scroll events during a smooth scroll do not read as the end
 * of one, short enough that the counter does not visibly lag the card.
 */
const SCROLL_SETTLE_MS = 120

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

/**
 * How long a read is allowed to take before the page stops saying "loading" and admits it.
 *
 * The year is fourteen reads: the whole window, one recap per month, and the hours. Most
 * accounts come back inside a second or two and never see past the first line. An account with
 * a big year, or a slow hop to the regional API, can sit here for a while, and a page that
 * keeps saying "Loading" for fifteen seconds reads as a page that has died.
 */
const STILL_GOING_MS = 4000
const TAKING_A_WHILE_MS = 12000

/** The mark, turning between its two grades. Decorative: the text beside it is the status. */
function WaitingMark() {
  return (
    <span
      aria-hidden="true"
      className="trail-mark-turn size-2.5 shrink-0 bg-orange-600 dark:bg-orange-400"
    />
  )
}

/**
 * What the deck says while it waits.
 *
 * Three stages, because one message cannot be honest for the whole range. "Loading your year"
 * is true immediately and a lie after ten seconds; "still computing" is reassuring at ten
 * seconds and a worry at zero. The last stage names the actual work, so somebody watching a
 * slow one can see it is fourteen reads rather than one that hung.
 */
export function WaitingNote() {
  const [waited, setWaited] = useState(0)

  useEffect(() => {
    const first = setTimeout(() => setWaited(1), STILL_GOING_MS)
    const second = setTimeout(() => setWaited(2), TAKING_A_WHILE_MS)
    return () => {
      clearTimeout(first)
      clearTimeout(second)
    }
  }, [])

  return (
    <div
      role="status"
      data-testid="unwrapped-waiting"
      className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[0.68rem] text-muted"
    >
      <WaitingMark />
      <span>{waited === 0 ? "Loading your year" : "Beep, boop, still computing\u2026"}</span>
      {waited === 2 ? (
        <span className="text-muted/70">
          Fourteen reads: the year, one per month, and the hours.
        </span>
      ) : null}
    </div>
  )
}

/**
 * The deck's own geometry while its reads are in flight.
 *
 * The fallback used to be a single line of text, so the page went from one sentence to a full
 * deck: progress rail, counter, a card surface with a 32rem floor and two navigation buttons,
 * all appearing at once and shoving the layout. This holds that shape from the first paint, and
 * the body carries a muted block rather than pretending to be a card that is already readable.
 *
 * The controls are present but disabled: there is nothing to navigate yet, and a button that
 * looks live and does nothing is worse than one that says so.
 */
export function UnwrappedDeckSkeleton() {
  return (
    <div className="flex h-full min-h-[32rem] flex-col gap-4" data-testid="unwrapped-skeleton">
      <div className="flex items-center gap-4">
        <ol className="flex flex-1 gap-1" aria-label="Progress">
          {CARD_ORDER.map((card) => (
            <li key={card.id} className="h-1 flex-1 rounded-full bg-muted/30" />
          ))}
        </ol>
        <span className="font-mono text-sm text-muted" aria-hidden="true">
          Share
        </span>
        <span className="font-mono text-sm text-muted tabular-nums" aria-hidden="true">
          -- / --
        </span>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          aria-busy="true"
          aria-live="polite"
          className="flex size-full flex-col gap-7 border border-subtle bg-raised p-5 sm:px-9 sm:py-7"
        >
          <div className="h-3 w-40 rounded-full bg-muted/25" />
          <div className="flex flex-1 flex-col justify-center gap-4">
            <div className="h-9 w-3/4 rounded bg-muted/25 sm:h-12" />
            <div className="h-4 w-1/2 rounded bg-muted/20" />
          </div>
          <WaitingNote />
        </div>
      </div>

      <div className="flex justify-between">
        <button type="button" disabled className="px-3 py-1.5 text-sm text-default opacity-40">
          Previous card
        </button>
        <button type="button" disabled className="px-3 py-1.5 text-sm text-default opacity-40">
          Next card
        </button>
      </div>
    </div>
  )
}

/**
 * Owns navigation only: the active card, previous/next, progress and the counter. Every card is
 * always in the document at its resting state, so nothing waits on animation to become readable.
 */
export function UnwrappedDeck({ profile }: { profile: UnwrappedProfile }) {
  const [active, setActive] = useState(0)
  const trackRef = useRef<HTMLDivElement>(null)
  // Set while a button or key press is scrolling, so intermediate scroll positions do not
  // overwrite the card the user asked for.
  const pendingRef = useRef<number | null>(null)
  const settleRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const indexAt = useCallback((track: HTMLDivElement) => {
    return Math.min(TOTAL - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)))
  }, [])

  /**
   * Whatever the track stopped on is the card the reader is looking at.
   *
   * A pending target is only a guess about where a smooth scroll will end, and a reader who
   * swipes back mid-flight ends it somewhere else. Waiting for the target to arrive then waits
   * forever: the pending index is never cleared, every later scroll position is ignored, and
   * the counter keeps naming a card nobody ever saw, so the next Next skips one. Reconciling
   * against the resting position costs nothing when the scroll did reach its target.
   */
  const settle = useCallback(() => {
    settleRef.current = null
    pendingRef.current = null
    const track = trackRef.current
    if (!track || track.clientWidth === 0) return
    setActive(indexAt(track))
  }, [indexAt])

  // A navigation in flight outlives the component if its card is unmounted mid-scroll.
  useEffect(() => {
    return () => {
      if (settleRef.current !== null) clearTimeout(settleRef.current)
    }
  }, [])

  const goTo = useCallback((index: number) => {
    const next = Math.min(TOTAL - 1, Math.max(0, index))
    setActive(next)
    const track = trackRef.current
    if (!track) return
    pendingRef.current = next
    if (typeof track.scrollTo === "function") {
      track.scrollTo({
        left: next * track.clientWidth,
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      })
    }
  }, [])

  /**
   * A touch, a wheel or a drag is the reader taking over, so the card a button asked for stops
   * being the answer from that moment: later scroll positions apply immediately rather than
   * waiting for the track to go quiet.
   */
  const onUserTakeover = useCallback(() => {
    pendingRef.current = null
  }, [])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      if (isTypingTarget(event.target)) return
      if (event.key === "ArrowRight") goTo(active + 1)
      else if (event.key === "ArrowLeft") goTo(active - 1)
      else return
      event.preventDefault()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [active, goTo])

  function onScroll() {
    const track = trackRef.current
    if (!track || track.clientWidth === 0) return
    const index = indexAt(track)
    // Re-armed on every event, so it fires once the track stops moving, however it stopped.
    if (settleRef.current !== null) clearTimeout(settleRef.current)
    settleRef.current = setTimeout(settle, SCROLL_SETTLE_MS)
    if (pendingRef.current !== null) {
      if (index !== pendingRef.current) return
      pendingRef.current = null
    }
    setActive(index)
  }

  return (
    <div className="flex h-full min-h-[32rem] flex-col gap-4" data-testid="unwrapped-deck">
      <div className="flex items-center gap-4">
        <ol className="flex flex-1 gap-1" aria-label="Progress">
          {CARD_ORDER.map((card, i) => (
            <li
              key={card.id}
              aria-current={i === active ? "step" : undefined}
              className={`h-1 flex-1 rounded-full motion-safe:transition-colors ${
                i <= active ? "bg-default" : "bg-muted/30"
              }`}
            />
          ))}
        </ol>
        {/* Sharing used to live only on card 09, so sending your year meant finding it first.
            It is reachable from every card now, which is the whole of the job. */}
        <button
          type="button"
          onClick={() => goTo(SHARE_INDEX)}
          className="font-mono text-sm text-muted underline-offset-4 hover:text-default hover:underline"
        >
          Share
        </button>
        <span
          data-testid="unwrapped-counter"
          aria-live="polite"
          className="font-mono text-sm text-muted tabular-nums"
        >
          {pad2(active + 1)} / {pad2(TOTAL)}
        </span>
      </div>

      <div
        ref={trackRef}
        data-testid="unwrapped-track"
        onScroll={onScroll}
        onPointerDown={onUserTakeover}
        onTouchStart={onUserTakeover}
        onWheel={onUserTakeover}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
      >
        {CARD_ORDER.map(({ id, Component }) => (
          <Component key={id} profile={profile} />
        ))}
      </div>

      <div className="flex justify-between">
        <button
          type="button"
          onClick={() => goTo(active - 1)}
          disabled={active === 0}
          className="px-3 py-1.5 text-sm text-default disabled:opacity-40"
        >
          Previous card
        </button>
        <button
          type="button"
          onClick={() => goTo(active + 1)}
          disabled={active === TOTAL - 1}
          className="px-3 py-1.5 text-sm text-default disabled:opacity-40"
        >
          Next card
        </button>
      </div>
    </div>
  )
}
