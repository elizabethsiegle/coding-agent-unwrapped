import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"

import { UNWRAPPED_LABEL } from "@/data/unwrappedYear"
import { posterHighlight } from "./recapHighlights"
import { drawShareImage, POSTER_TOKENS, type ComposedCard } from "./recapArtwork"

const smallScreen = globalThis.matchMedia?.("(max-width: 620px)")

function subscribeToWidth(changed: () => void) {
  smallScreen?.addEventListener("change", changed)
  return () => smallScreen?.removeEventListener("change", changed)
}

export function usePosterShape() {
  const narrow = useSyncExternalStore(
    subscribeToWidth,
    () => smallScreen?.matches ?? true,
    () => true,
  )
  return narrow ? "square" : "wide"
}

export type PosterExport = Blob | "encoding" | "unavailable"

export function RecapPoster({
  card,
  size,
  onExport,
  isEmpty = false,
}: {
  card: ComposedCard
  size: { width: number; height: number }
  onExport?: (png: PosterExport) => void
  isEmpty?: boolean
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [drawn, setDrawn] = useState(false)
  useLayoutEffect(() => {
    const canvas = ref.current
    const ctx =
      !isEmpty && typeof CanvasRenderingContext2D !== "undefined" ? canvas?.getContext("2d") : null
    setDrawn(Boolean(ctx))
    if (!ctx || !canvas) {
      onExport?.("unavailable")
      return
    }
    drawShareImage(ctx, size, card)
    if (!onExport) return
    if (typeof canvas.toBlob !== "function") {
      onExport("unavailable")
      return
    }

    // Prepare the file before the click so the native share sheet keeps the user gesture.
    let current = true
    onExport("encoding")
    canvas.toBlob((blob) => {
      if (current) onExport(blob ?? "unavailable")
    }, "image/png")
    return () => {
      current = false
    }
  }, [card, size, isEmpty, onExport])
  const highlight = posterHighlight(card.cells)
  return (
    <div
      data-testid="share-preview"
      className="recap-poster"
      style={{
        backgroundColor: POSTER_TOKENS.surface,
        aspectRatio: drawn && !isEmpty ? size.width / size.height : undefined,
      }}
    >
      <canvas
        ref={ref}
        width={size.width}
        height={size.height}
        hidden={isEmpty || !drawn}
        aria-hidden="true"
      />
      <div className={drawn && !isEmpty ? "sr-only" : "poster-transcript"}>
        <p className="font-bold">Coding Agent {UNWRAPPED_LABEL}</p>
        <p className="font-mono">{card.handle?.value}</p>
        {isEmpty ? (
          <p>No tracked activity in this window yet, so there is no card to compose.</p>
        ) : (
          <>
            {highlight && (
              <p>
                {highlight.lead} {highlight.title}
              </p>
            )}
            <p>{card.persona?.value}</p>
            <p>{highlight?.caption ?? card.basis?.value}</p>
            <dl>
              {card.cells.map((cell) => (
                <div key={cell.label}>
                  <dt>{cell.label}</dt>
                  <dd>{cell.value}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        <p className="font-mono">{card.window?.value}</p>
      </div>
    </div>
  )
}
