import { UNWRAPPED_LABEL, UNWRAPPED_YEAR } from "../data/unwrappedYear"
import { posterHighlight } from "./recapHighlights"
import type { ShareRow } from "./shareFields"

export interface ComposedCard {
  handle: ShareRow | undefined
  persona: ShareRow | undefined
  basis: ShareRow | undefined
  window: ShareRow | undefined
  cells: ShareRow[]
}

export const EXPORT_SIZES = {
  wide: { width: 1200, height: 630, label: "wide" },
  square: { width: 1080, height: 1080, label: "square" },
  vertical: { width: 1080, height: 1920, label: "vertical" },
} as const

export type ExportSizeId = keyof typeof EXPORT_SIZES

export interface DrawTokens {
  ink: string
  muted: string
  accent: string
  surface: string
  line: string
  sans: string
  headline: string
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

const MIN_LABEL_SIZE = 14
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
  // the fit. The loop covers rounding and letter spacing.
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

export const POSTER_TOKENS: DrawTokens = {
  surface: "#f8f6ef",
  ink: "#172a25",
  muted: "#495c54",
  line: "#bdc6bb",
  accent: "#285744",
  sans: '"Helvetica Neue", Arial, sans-serif',
  headline: 'Georgia, "Times New Roman", serif',
}

export function drawShareImage(
  ctx: CanvasRenderingContext2D,
  { width, height }: { width: number; height: number },
  card: ComposedCard,
  tokens = POSTER_TOKENS,
) {
  const wide = width > height
  const tall = height > width * 1.4
  const pad = Math.round(width * 0.055)
  const inner = width - 2 * pad
  const footerRule = height - (wide ? 75 : 115)
  const highlight = posterHighlight(card.cells)
  const caption = highlight?.caption ?? card.basis?.value
  const columns = tall ? 1 : wide ? Math.min(4, Math.ceil(card.cells.length / 2) || 1) : 2
  const rowCount = Math.ceil(card.cells.length / columns)

  function print(
    text: string,
    x: number,
    y: number,
    room: number,
    family: string,
    size: number,
    weight: number,
    tracking = "0px",
  ) {
    setFont(ctx, family, size, weight, tracking)
    const measured = ctx.measureText(text).width
    if (measured > room) {
      setFont(
        ctx,
        family,
        Math.max(MIN_LABEL_SIZE, Math.floor((size * room) / measured)),
        weight,
        tracking,
      )
    }
    ctx.fillText(text, x, y, room)
  }

  function rule(x: number, y: number, length: number) {
    ctx.fillStyle = tokens.line
    ctx.fillRect(x, y, length, 2)
  }

  ctx.fillStyle = tokens.surface
  ctx.fillRect(0, 0, width, height)
  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"
  ctx.fillStyle = tokens.accent
  for (let i = 0; i < 3; i++) ctx.fillRect(pad + i * 9, pad - 12 - i * 4, 6, 12 + i * 4)
  print("Entire", pad + 35, pad, inner / 3, tokens.sans, 29, 700)
  ctx.textAlign = "right"
  print("Coding Agent " + UNWRAPPED_LABEL, width - pad, pad, inner * 0.65, tokens.sans, 24, 500)
  ctx.textAlign = "left"
  rule(pad, pad + 24, inner)

  // Size the story and the table independently. The story still has a natural position
  // when a reader hides every stat, and the last row follows the same baseline as its peers.
  const gridTop = wide ? 296 : tall ? 540 : 370
  const storyTop = rowCount ? pad + (wide ? 64 : tall ? 154 : 86) : height * 0.39
  const titleSize = rowCount === 0 ? Math.round(inner * 0.21) : wide ? 84 : tall ? 125 : 103
  const title = highlight?.title ?? String(UNWRAPPED_YEAR)
  ctx.fillStyle = tokens.muted
  print(highlight?.lead ?? "My year", pad, storyTop, inner, tokens.sans, wide ? 24 : 32, 500)
  ctx.fillStyle = tokens.ink
  print(title, pad - 2, storyTop + titleSize, inner, tokens.headline, titleSize, 500, "-2px")
  const byline = storyTop + titleSize + (wide ? 40 : 58)
  if (caption) {
    ctx.fillStyle = tokens.muted
    print(
      caption,
      pad,
      byline,
      card.persona && wide ? inner * 0.64 : inner,
      tokens.sans,
      wide ? 25 : 31,
      400,
    )
  }
  if (card.persona) {
    ctx.fillStyle = tokens.accent
    const alignRight = Boolean(wide && caption)
    if (alignRight) ctx.textAlign = "right"
    print(
      card.persona.value.toUpperCase(),
      alignRight ? width - pad : pad,
      byline + (!wide && caption ? 45 : 0),
      alignRight ? inner * 0.34 : inner,
      tokens.sans,
      wide ? 21 : 25,
      700,
      "1px",
    )
    ctx.textAlign = "left"
  }

  const gap = wide ? 32 : 36
  const end = footerRule - (wide ? 16 : 34)
  const rowHeight = (end - gridTop) / Math.max(rowCount, 1)
  for (let i = 0; i < card.cells.length; i++) {
    const cell = card.cells[i]
    const row = Math.floor(i / columns)
    const count = Math.min(columns, card.cells.length - row * columns)
    const cellWidth = (inner - gap * (count - 1)) / count
    const x = pad + (i % columns) * (cellWidth + gap)
    const y = gridTop + row * rowHeight
    rule(x, y, cellWidth)
    ctx.fillStyle = tokens.muted
    const stacked = !tall
    const valueSize = Math.min(wide ? 72 : 108, rowHeight * 0.49)
    const groupHeight = (wide ? 26 : 39) + valueSize
    const labelY = stacked
      ? y + (rowHeight - groupHeight) / 2 + (wide ? 20 : 28)
      : y + rowHeight * 0.55
    print(
      cell.label.toUpperCase(),
      x,
      labelY,
      stacked ? cellWidth : cellWidth * 0.45,
      tokens.sans,
      wide ? 19 : 25,
      600,
      "0.6px",
    )
    ctx.fillStyle = tokens.ink
    if (!stacked) ctx.textAlign = "right"
    const valueY = stacked ? labelY + valueSize : labelY + 8
    print(
      cell.value,
      stacked ? x : width - pad,
      valueY,
      (stacked ? cellWidth : inner * 0.52) - 4,
      tokens.sans,
      Math.round(valueSize),
      500,
      "-1px",
    )
    ctx.textAlign = "left"
  }

  rule(pad, footerRule, inner)
  const date = card.window?.value ?? ""
  const handle = card.handle?.value ?? ""
  setFont(ctx, tokens.sans, FOOTER_WINDOW_SIZE, 500, "0px")
  const dateWidth = ctx.measureText(date).width
  const layout = footerLayout({
    inner,
    windowWidth: dateWidth,
    measureHandle: (size) => {
      setFont(ctx, tokens.sans, size, 600, "0px")
      return ctx.measureText(handle).width
    },
  })
  const footerY = height - (wide ? 26 : 44)
  ctx.fillStyle = tokens.muted
  if (handle)
    print(
      handle,
      pad,
      layout.stacked ? footerY - 28 : footerY,
      layout.stacked ? inner : inner - dateWidth - FOOTER_GAP,
      tokens.sans,
      layout.handleSize,
      600,
    )
  ctx.textAlign = layout.stacked ? "left" : "right"
  print(
    date,
    layout.stacked ? pad : width - pad,
    footerY,
    inner,
    tokens.sans,
    FOOTER_WINDOW_SIZE,
    500,
  )
  ctx.textAlign = "left"
}
