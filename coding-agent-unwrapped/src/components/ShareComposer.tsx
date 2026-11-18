import { useEffect, useId, useRef, useState } from "react"

import { Button } from "@/components/primitives/Button"
import { Toggle } from "@/components/primitives/Toggle"
import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { UNWRAPPED_LABEL, UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import {
  buildSharePayload,
  SHARE_FIELDS,
  SHARE_LABELS,
  type ShareFieldId,
  type ShareRow,
} from "./shareFields"

/**
 * The composed share image, its per-field privacy toggles and the two exports.
 *
 * Rendering approach: a canvas drawn in the page. Nothing about this profile is sent anywhere to
 * produce the image, which is the same reason the toggles exist, and the repo has no image
 * rendering service to call. The canvas reads its colours and faces off the live preview element,
 * so the file carries the app's own tokens in whichever theme the person is looking at.
 *
 * Everything drawn comes from `buildSharePayload`. This component never reads the profile for a
 * value of its own, so the export boundary stays in one tested place.
 */

export const EXPORT_SIZES = {
  square: { width: 1080, height: 1080, label: "square" },
  vertical: { width: 1080, height: 1920, label: "vertical" },
} as const

type ExportSizeId = keyof typeof EXPORT_SIZES

const UNAVAILABLE =
  "This browser cannot write the image file, so the download is off. The figures above are the whole card."

function defaultFields(): Set<ShareFieldId> {
  return new Set(SHARE_FIELDS.filter((field) => field.defaultOn).map((field) => field.id))
}

export interface ComposedCard {
  handle: ShareRow | undefined
  persona: ShareRow | undefined
  basis: ShareRow | undefined
  window: ShareRow | undefined
  cells: ShareRow[]
}

/**
 * Places each row: the handle and the window sit in the footer, the persona title is the
 * headline, and everything else is a stat cell. Order inside the cells is the payload's order.
 */
export function composeCard(rows: ShareRow[]): ComposedCard {
  const find = (label: string) => rows.find((row) => row.label === label)
  const placed = new Set<string>([
    SHARE_LABELS.handle,
    SHARE_LABELS.persona,
    SHARE_LABELS.personaBasis,
    SHARE_LABELS.window,
  ])
  return {
    handle: find(SHARE_LABELS.handle),
    persona: find(SHARE_LABELS.persona),
    basis: find(SHARE_LABELS.personaBasis),
    window: find(SHARE_LABELS.window),
    cells: rows.filter((row) => !placed.has(row.label)),
  }
}

// ─── Canvas export ───────────────────────────────────────────────────────────

export interface DrawTokens {
  ink: string
  muted: string
  accent: string
  surface: string
  line: string
  mono: string
  headline: string
}

// getPropertyValue takes CSS property names, not the camel-cased JS ones: "backgroundColor"
// returns an empty string in every browser, which would read here as "cannot match the preview"
// and turn the export off for everybody.
type StyleProp = "color" | "background-color" | "border-top-color" | "font-family"

function readStyle(element: Element | null, property: StyleProp): string {
  if (element === null || typeof window.getComputedStyle !== "function") return ""
  return window.getComputedStyle(element).getPropertyValue(property)
}

/**
 * The preview marks the three elements the export reads its faces and colours from, so the
 * drawing cannot drift onto an element that happens to be nearby. `display` is the only one that
 * carries the headline face; the other two carry the mono face. Reading the display family off a
 * mono element would silently paint the whole export in monospace.
 */
const TOKEN_SOURCE = {
  display: '[data-share-token="display"]',
  ink: '[data-share-token="ink"]',
  muted: '[data-share-token="muted"]',
} as const

/**
 * The export's palette and faces, read off the elements the person is looking at. No colour is
 * written down here, so the file matches the preview in light and dark alike, and a token change
 * moves both at once. A missing value means the export cannot be trusted to match, so the caller
 * stops rather than inventing one.
 */
export function readTokens(root: HTMLElement | null): DrawTokens | null {
  if (root === null) return null
  const display = root.querySelector<HTMLElement>(TOKEN_SOURCE.display)
  const ink = root.querySelector<HTMLElement>(TOKEN_SOURCE.ink)
  const muted = root.querySelector<HTMLElement>(TOKEN_SOURCE.muted)
  const tokens: DrawTokens = {
    surface: readStyle(root, "background-color"),
    line: readStyle(root, "border-top-color"),
    mono: readStyle(ink, "font-family"),
    headline: readStyle(display, "font-family"),
    ink: readStyle(ink, "color"),
    muted: readStyle(muted, "color"),
    accent: readStyle(display, "color") || readStyle(ink, "color"),
  }
  const required: Array<keyof DrawTokens> = ["surface", "line", "ink", "muted", "mono", "headline"]
  return required.every((key) => tokens[key] !== "") ? tokens : null
}

function setFont(
  ctx: CanvasRenderingContext2D,
  family: string,
  size: number,
  weight: number,
  tracking: string,
) {
  ctx.font = `${weight} ${size}px ${family}`
  // letterSpacing is recent; without it the type is merely tighter, never wrong.
  if ("letterSpacing" in ctx) ctx.letterSpacing = tracking
}

/** The smallest a stat figure is allowed to get before it wraps instead of shrinking further. */
const MIN_FIGURE_SIZE = 20
/** The smallest a stat label is allowed to get. Labels are already small, so this is a floor. */
const MIN_LABEL_SIZE = 14

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  let line = ""
  for (const word of text.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`
    if (line !== "" && ctx.measureText(next).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  if (line !== "") lines.push(line)
  return lines
}

/**
 * Sets a font that makes `text` fit `maxWidth`, and returns the lines to paint.
 *
 * The cells are two fixed columns, and two of the values that reach them are sentences rather
 * than numbers: "26 of 50 complete" and "23:00 America/Los_Angeles". Painted unmeasured at the
 * figure size those run about half as wide again as the column they start in, so the two
 * columns overlap in the file. Nothing on screen shows it, because the preview puts the same
 * strings in a CSS grid cell that wraps: the export is the only place it goes wrong, which is
 * why it is measured here and asserted in the test rather than eyeballed.
 *
 * Shrink first, because a smaller figure on one baseline reads better than a wrapped one, then
 * wrap whatever is still too wide at the floor.
 */
export const FOOTER_HANDLE_SIZE = 28
export const FOOTER_WINDOW_SIZE = 24
/** Clear space between the handle and the window when they share the footer line. */
const FOOTER_GAP = 24

/**
 * How the footer's two strings share one line, measured rather than assumed.
 *
 * The handle sits left and the window right, and both were painted at a fixed size. A username
 * may be 39 characters (entire-core's own limit), which against a window like
 * "11 Apr to 10 Nov 2026" wants more room than the card has, and the two ran into each other in
 * the middle of the exported image at both sizes.
 *
 * The handle shrinks first, down to the same floor the stat labels use. A handle that still
 * does not fit at that floor is not squeezed further: the pair stacks, handle over window, both
 * from the left margin. Stacking changes the look; overlapping makes the image unusable.
 *
 * Pure, and takes its measurements through a callback, so the decision can be tested without a
 * canvas: the browser test covers what it looks like, this covers when it switches.
 */
export function footerLayout({
  inner,
  windowWidth,
  measureHandle,
}: {
  inner: number
  windowWidth: number
  measureHandle: (size: number) => number
}): { handleSize: number; stacked: boolean } {
  const room = inner - windowWidth - FOOTER_GAP
  if (room <= 0) return { handleSize: MIN_LABEL_SIZE, stacked: true }

  let size = FOOTER_HANDLE_SIZE
  let measured = measureHandle(size)
  if (measured <= room) return { handleSize: size, stacked: false }

  // Canvas advances scale with the font size, so one proportional step lands at or just under
  // the fit; the loop after it covers rounding and letter spacing, as in fitText.
  if (measured > 0) {
    size = Math.max(MIN_LABEL_SIZE, Math.floor((size * room) / measured))
    measured = measureHandle(size)
  }
  while (size > MIN_LABEL_SIZE && measured > room) {
    size -= 1
    measured = measureHandle(size)
  }
  return { handleSize: size, stacked: measured > room }
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  family: string,
  weight: number,
  tracking: string,
  startSize: number,
  minSize: number,
): { size: number; lines: string[] } {
  let size = startSize
  setFont(ctx, family, size, weight, tracking)
  const width = ctx.measureText(text).width
  if (width <= maxWidth) return { size, lines: [text] }
  // Canvas advances scale with the font size, so one proportional step lands at or just under
  // the fit. The loop after it covers rounding and letter spacing rather than doing the work.
  if (width > 0) {
    size = Math.max(minSize, Math.floor((size * maxWidth) / width))
    setFont(ctx, family, size, weight, tracking)
  }
  while (size > minSize && ctx.measureText(text).width > maxWidth) {
    size -= 1
    setFont(ctx, family, size, weight, tracking)
  }
  return { size, lines: wrapText(ctx, text, maxWidth) }
}

/** Draws the composed card at the given size. The two sizes share every rule but their scale. */
export function drawShareImage(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  card: ComposedCard,
  tokens: DrawTokens,
) {
  const { width, height } = size
  const scale = height / width
  const pad = 72
  const inner = width - pad * 2
  const columns = 2
  const columnWidth = inner / columns

  ctx.fillStyle = tokens.surface
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = tokens.line
  ctx.lineWidth = 2
  ctx.strokeRect(36, 36, width - 72, height - 72)
  ctx.textBaseline = "alphabetic"

  // Sign head: the same two marks the deck's card header carries.
  let y = pad + 48
  setFont(ctx, tokens.mono, 24, 500, "0.22em")
  ctx.fillStyle = tokens.muted
  ctx.textAlign = "left"
  ctx.fillText(UNWRAPPED_LABEL.toUpperCase(), pad, y)
  ctx.textAlign = "right"
  ctx.fillText("ENTIRE.COM", width - pad, y)
  ctx.textAlign = "left"
  y += 28
  ctx.beginPath()
  ctx.moveTo(pad, y)
  ctx.lineTo(width - pad, y)
  ctx.stroke()

  // Headline: the persona title, or the deck's own name when that toggle is off.
  const headlineSize = Math.round(96 * (scale > 1.4 ? 1.2 : 1))
  y += Math.round(headlineSize * 1.25)
  setFont(ctx, tokens.headline, headlineSize, 800, "-0.01em")
  ctx.fillStyle = card.persona ? tokens.accent : tokens.ink
  const headline = (card.persona?.value ?? "Coding Agent Unwrapped").toUpperCase()
  for (const line of wrapText(ctx, headline, inner)) {
    ctx.fillText(line, pad, y)
    y += Math.round(headlineSize * 0.95)
  }

  if (card.basis) {
    y += 16
    ctx.fillStyle = tokens.muted
    const basis = fitText(ctx, card.basis.value, inner, tokens.mono, 400, "0em", 26, MIN_LABEL_SIZE)
    for (const line of basis.lines) {
      ctx.fillText(line, pad, y)
      y += Math.round(basis.size * 1.2)
    }
    y -= Math.round(basis.size * 1.2)
  }

  // Stat cells: two to a row, hairline above each row, label over figure. The block sits on the
  // footer rule and takes the room between it and the headline, so a headline that wraps or a
  // sixth cell tightens the rows rather than running over the footer, and the taller vertical
  // format cannot end with a band of nothing above its footer. Any slack is air under the
  // headline, which is where the design wants it.
  const footerRule = height - pad - 72
  y += scale > 1.4 ? 120 : 72
  const rowCount = Math.ceil(card.cells.length / columns)
  const rowHeight =
    rowCount === 0 ? 0 : Math.min(scale > 1.4 ? 320 : 180, (footerRule - y) / rowCount)
  const blockTop = footerRule - rowHeight * rowCount
  const figureSize = Math.max(28, Math.min(scale > 1.4 ? 96 : 64, Math.round(rowHeight * 0.4)))
  card.cells.forEach((cell, index) => {
    const column = index % columns
    const top = blockTop + Math.floor(index / columns) * rowHeight
    const x = pad + column * columnWidth
    if (column === 0) {
      ctx.beginPath()
      ctx.moveTo(pad, top)
      ctx.lineTo(width - pad, top)
      ctx.stroke()
    }
    ctx.fillStyle = tokens.muted
    const label = fitText(
      ctx,
      cell.label.toUpperCase(),
      columnWidth,
      tokens.mono,
      500,
      "0.14em",
      22,
      MIN_LABEL_SIZE,
    )
    let labelY = top + 40
    for (const line of label.lines) {
      ctx.fillText(line, x, labelY)
      labelY += Math.round(label.size * 1.2)
    }
    ctx.fillStyle = tokens.ink
    // The figure keeps the row's baseline whatever size it ends up at, so a shrunk cell still
    // sits level with the numbers beside it.
    const figure = fitText(
      ctx,
      cell.value,
      columnWidth,
      tokens.headline,
      800,
      "-0.01em",
      figureSize,
      MIN_FIGURE_SIZE,
    )
    let figureY = top + 48 + figureSize
    for (const line of figure.lines) {
      ctx.fillText(line, x, figureY)
      figureY += Math.round(figure.size * 1.05)
    }
  })

  // Footer: who, and over what window. The window is always here.
  const footerY = height - pad - 20
  ctx.beginPath()
  ctx.moveTo(pad, footerRule)
  ctx.lineTo(width - pad, footerRule)
  ctx.stroke()

  const handleText = card.handle?.value ?? ""
  const windowText = card.window?.value ?? ""
  setFont(ctx, tokens.mono, FOOTER_WINDOW_SIZE, 400, "0em")
  const windowWidth = ctx.measureText(windowText).width
  const layout = footerLayout({
    inner,
    windowWidth,
    measureHandle: (size) => {
      setFont(ctx, tokens.mono, size, 500, "0em")
      return ctx.measureText(handleText).width
    },
  })

  if (handleText) {
    setFont(ctx, tokens.mono, layout.handleSize, 500, "0em")
    ctx.fillStyle = tokens.ink
    ctx.fillText(
      handleText,
      pad,
      layout.stacked ? footerY - Math.round(layout.handleSize * 1.15) : footerY,
    )
  }

  setFont(ctx, tokens.mono, FOOTER_WINDOW_SIZE, 400, "0em")
  ctx.fillStyle = tokens.muted
  if (layout.stacked) {
    ctx.fillText(windowText, pad, footerY)
  } else {
    ctx.textAlign = "right"
    ctx.fillText(windowText, width - pad, footerY)
    ctx.textAlign = "left"
  }
}

/**
 * The downloaded file's name. Pulled out of the handler so the year it carries is testable:
 * the file outlives the page it came from, and a PNG named for one year holding another year's
 * figures is the version of this mistake nobody can correct after the fact.
 */
export function exportFilename(sizeLabel: string): string {
  return `unwrapped-${UNWRAPPED_YEAR}-${sizeLabel}.png`
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // Revoking in the same tick as the click aborts the download in Safari and Firefox, which
  // would leave the status line claiming a file that was never written.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

// ─── Component ───────────────────────────────────────────────────────────────

export function ShareComposer({ profile }: { profile: UnwrappedProfile }) {
  const [enabled, setEnabled] = useState<Set<ShareFieldId>>(defaultFields)
  const [note, setNote] = useState("")
  // The faces are waited for here rather than inside the export. Awaiting mid-export would let a
  // toggle flipped during the wait miss the file that was already composed, so the wait happens
  // while the controls are still disabled and the drawing is always the card on screen.
  const [facesReady, setFacesReady] = useState(() => document.fonts?.ready === undefined)
  const headingId = useId()
  const surfaceRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ready = document.fonts?.ready
    if (ready === undefined) return
    let live = true
    const wait = async () => {
      // A face that fails to load must not leave a dead button, so a failure counts as ready.
      await ready.catch(() => undefined)
      if (live) setFacesReady(true)
    }
    void wait()
    return () => {
      live = false
    }
  }, [])

  const card = composeCard(buildSharePayload(profile, enabled))
  const canExport = !profile.isEmpty && facesReady

  function toggle(id: ShareFieldId, on: boolean) {
    setEnabled((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function exportImage(sizeId: ExportSizeId) {
    const size = EXPORT_SIZES[sizeId]
    const tokens = readTokens(surfaceRef.current)
    const canvas = document.createElement("canvas")
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext("2d")
    if (tokens === null || ctx === null || typeof canvas.toBlob !== "function") {
      setNote(UNAVAILABLE)
      return
    }
    drawShareImage(ctx, size, card, tokens)
    canvas.toBlob((blob) => {
      if (blob === null) {
        setNote(UNAVAILABLE)
        return
      }
      saveBlob(blob, exportFilename(size.label))
      setNote(`Saved the ${size.label} image at ${size.width} by ${size.height}.`)
    }, "image/png")
  }

  return (
    <div className="flex flex-col gap-6" data-testid="share-composer">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-8">
        <div
          ref={surfaceRef}
          data-testid="share-preview"
          className="flex aspect-square w-full max-w-[22rem] shrink-0 flex-col gap-4 overflow-hidden border border-subtle bg-raised p-5"
        >
          <div className="flex items-baseline justify-between gap-4 border-b border-subtle pb-2 font-mono text-[0.6rem] tracking-[0.22em] text-muted uppercase">
            <span>{UNWRAPPED_LABEL}</span>
            <span>entire.com</span>
          </div>

          {profile.isEmpty ? (
            <p className="font-mono text-xs leading-6 text-muted">
              No tracked activity in this window yet, so there is no card to compose. The window
              below is what the deck can say.
            </p>
          ) : (
            <>
              <p
                data-share-token="display"
                className="font-headline text-2xl leading-[0.95] tracking-tight text-emerald-700 uppercase dark:text-emerald-400"
              >
                {card.persona?.value ?? "Coding Agent Unwrapped"}
              </p>
              {card.basis ? (
                <p className="font-mono text-[0.65rem] leading-5 text-muted">{card.basis.value}</p>
              ) : null}

              <dl className="grid grid-cols-2 gap-px border border-subtle bg-sunken">
                {card.cells.map((cell) => (
                  <div key={cell.label} className="flex flex-col gap-0.5 bg-raised px-3 py-2">
                    <dt className="font-mono text-[0.55rem] tracking-[0.14em] text-muted uppercase">
                      {cell.label}
                    </dt>
                    <dd className="font-headline text-xl leading-none text-default tabular-nums">
                      {cell.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </>
          )}

          <div className="mt-auto flex items-baseline justify-between gap-4 border-t border-subtle pt-2">
            <p data-share-token="ink" className="font-mono text-xs text-default">
              {card.handle?.value ?? ""}
            </p>
            <p data-share-token="muted" className="font-mono text-[0.65rem] text-muted">
              {card.window?.value ?? ""}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-labelledby={headingId}
          className="flex min-w-0 flex-1 flex-col gap-3"
        >
          <p
            id={headingId}
            className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase"
          >
            What goes in the image
          </p>
          <ul className="divide-y divide-subtle border-y border-subtle">
            {SHARE_FIELDS.map((field) => (
              <li key={field.id} className="flex items-center justify-between gap-4 py-1.5">
                <span className="font-mono text-xs text-default">{field.label}</span>
                <Toggle
                  checked={enabled.has(field.id)}
                  onChange={(on) => toggle(field.id, on)}
                  disabled={profile.isEmpty}
                  aria-label={`Include ${field.label} in the share image`}
                />
              </li>
            ))}
          </ul>
          <p className="font-mono text-[0.68rem] leading-5 text-muted">
            The covered window rides along whatever you switch off. Repository names, trail titles
            and prompt text cannot reach an export at all.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="small"
          variant="outline"
          disabled={!canExport}
          onClick={() => exportImage("square")}
        >
          Download square
        </Button>
        <Button
          size="small"
          variant="outline"
          disabled={!canExport}
          onClick={() => exportImage("vertical")}
        >
          Download vertical
        </Button>
        <p data-testid="share-note" role="status" className="font-mono text-[0.68rem] text-muted">
          {note === ""
            ? "Square is 1080 by 1080, vertical is 1080 by 1920. Both carry the same figures."
            : note}
        </p>
      </div>
    </div>
  )
}
