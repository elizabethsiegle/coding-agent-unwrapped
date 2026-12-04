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
  mono: string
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
  surface: "#3534ec",
  ink: "#fffaf1",
  muted: "#e5e3ff",
  line: "#9291ff",
  accent: "#ff57af",
  mono: "Menlo, Consolas, monospace",
  headline: '"Arial Black", "Helvetica Neue", Arial, sans-serif',
}

function rosette(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  ctx.strokeStyle = "#dcff70"
  ctx.lineWidth = Math.max(1.8, radius * 0.035)
  for (let ring = 0; ring < 10; ring++) {
    ctx.beginPath()
    for (let step = 0; step <= 240; step++) {
      const angle = (step / 240) * Math.PI * 2
      const r = radius * (0.25 + 0.061 * ring + 0.15 * Math.cos(8 * angle - ring * 0.27))
      const x = cx + Math.cos(angle) * r
      const y = cy + Math.sin(angle) * r
      if (step === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
}

function tileRows(count: number): number[] {
  if (count <= 2) return count ? [count] : []
  if (count === 3) return [1, 2]
  if (count === 4) return [2, 2]
  if (count === 5) return [2, 3]
  return [2, ...tileRows(count - 2)]
}

export function drawShareImage(
  ctx: CanvasRenderingContext2D,
  size: { width: number; height: number },
  card: ComposedCard,
  tokens = POSTER_TOKENS,
) {
  const { width, height } = size
  const wide = width > height
  const pad = Math.round(width * 0.04)
  const inner = width - 2 * pad
  const gap = Math.round(width * 0.012)
  const bodyTop = pad + 69
  const footerRule = height - (wide ? 83 : 108)
  const bodyBottom = footerRule - gap * 1.65
  const colors = [tokens.accent, "#fff9ee", "#bfaaff", "#ff802f", "#dcff70", "#a9e3ff"]

  function print(
    text: string,
    x: number,
    y: number,
    room: number,
    font: string,
    size: number,
    weight: number,
    tracking = "0px",
  ) {
    setFont(ctx, font, size, weight, tracking)
    const measured = ctx.measureText(text).width
    if (measured > room)
      setFont(
        ctx,
        font,
        Math.max(MIN_LABEL_SIZE, Math.floor((size * room) / measured)),
        weight,
        tracking,
      )
    ctx.fillText(text, x, y, room)
  }

  ctx.fillStyle = tokens.surface
  ctx.fillRect(0, 0, width, height)
  ctx.textAlign = "left"
  ctx.textBaseline = "alphabetic"
  ctx.fillStyle = tokens.ink
  // The stepped mark stays crisp at thumbnail size.
  for (let i = 0; i < 3; i++) ctx.fillRect(pad + i * 10, pad + 5 - i * 4, 7, 17 + i * 4)
  print("Entire", pad + 38, pad + 23, inner / 4, tokens.headline, 33, 800, "-1px")
  ctx.textAlign = "right"
  print(
    "CODING AGENT  /  " + UNWRAPPED_LABEL.toUpperCase(),
    width - pad,
    pad + 20,
    inner * 0.7,
    tokens.mono,
    20,
    600,
    "1px",
  )
  ctx.textAlign = "left"
  ctx.fillStyle = tokens.line
  ctx.fillRect(pad, pad + 43, inner, 2)

  const identityWidth = wide && card.cells.length ? Math.round(inner * 0.35) : inner
  const tall = height / width > 1.4
  const gridTop = wide ? bodyTop : Math.round(height * (tall ? 0.36 : 0.355))
  const identityBottom = wide || !card.cells.length ? bodyBottom : gridTop - gap
  const identityHeight = identityBottom - bodyTop
  const highlight = posterHighlight(card.cells)
  const caption = highlight?.caption ?? card.basis?.value
  const titleSize = wide
    ? Math.min(126, identityWidth * 0.36)
    : Math.min(tall ? 184 : 135, identityHeight * 0.49)
  const radius = wide ? 66 : Math.min(135, identityHeight * 0.37)
  rosette(ctx, pad + identityWidth - radius - (wide ? 24 : 10), bodyTop + radius, radius)
  ctx.fillStyle = tokens.ink
  const titleX = pad - 3
  const splitYear = Boolean(highlight) || wide || tall
  const displaySize = highlight
    ? Math.min(titleSize, (identityHeight - (card.persona ? 106 : 54)) / 1.9)
    : titleSize
  const compactTitle = Boolean(highlight) && wide
  const tracking = highlight ? "-1.5px" : "-5px"
  let titleY = bodyTop + displaySize * (compactTitle ? 1.04 : 0.82)
  const titleRoom = highlight
    ? identityWidth - radius * 2 - 30
    : splitYear
      ? identityWidth - 8
      : identityWidth - radius * 2 - 22
  print(
    highlight?.lead ?? (splitYear ? "My" : "My " + UNWRAPPED_YEAR),
    titleX,
    titleY,
    titleRoom,
    tokens.headline,
    displaySize,
    900,
    tracking,
  )
  if (splitYear) {
    titleY += displaySize * (compactTitle ? 0.63 : 1.03)
    print(
      highlight?.title ?? String(UNWRAPPED_YEAR),
      titleX,
      titleY,
      identityWidth - 10,
      tokens.headline,
      displaySize,
      900,
      tracking,
    )
  }
  if (card.persona) {
    const pillY = Math.max(titleY + 18, identityBottom - (caption ? 88 : 56))
    const label = card.persona.value.toUpperCase()
    setFont(ctx, tokens.mono, 21, 700, "1px")
    const pillWidth = Math.min(identityWidth, ctx.measureText(label).width + 36)
    ctx.fillStyle = "#dcff70"
    ctx.beginPath()
    ctx.roundRect(pad, pillY, pillWidth, 40, 20)
    ctx.fill()
    ctx.fillStyle = "#15151f"
    print(label, pad + 18, pillY + 27, pillWidth - 36, tokens.mono, 21, 700, "1px")
  }
  if (caption) {
    ctx.fillStyle = tokens.muted
    print(caption, pad, identityBottom - 16, identityWidth - 8, tokens.mono, 23, 600)
  }

  const gridX = wide ? pad + identityWidth + gap : pad
  const gridWidth = width - pad - gridX
  const rows = tileRows(card.cells.length)
  const tileHeight = (bodyBottom - gridTop - gap * (rows.length - 1)) / Math.max(1, rows.length)
  let index = 0
  rows.forEach((columns, row) => {
    let x = gridX
    for (let col = 0; col < columns; col++, index++) {
      const cell = card.cells[index]
      const space = gridWidth - gap * (columns - 1)
      const portion = columns === 2 && row === 0 ? (col === 0 ? 0.56 : 0.44) : 1 / columns
      const tileWidth = Math.round(space * portion)
      const y = gridTop + row * (tileHeight + gap)
      const inset = Math.min(28, tileWidth * 0.085)
      const room = tileWidth - inset * 2
      ctx.fillStyle = colors[index % colors.length]
      ctx.beginPath()
      ctx.roundRect(x, y, tileWidth, tileHeight, Math.min(25, tileHeight * 0.12))
      ctx.fill()
      if (index === 0 && tileWidth > 265) {
        ctx.save()
        ctx.clip()
        ctx.strokeStyle = "#c73183"
        ctx.lineWidth = 3
        for (let ring = 1; ring <= 7; ring++) {
          ctx.beginPath()
          ctx.arc(x + tileWidth + 4, y - 4, ring * 9, 0, Math.PI)
          ctx.stroke()
        }
        ctx.restore()
      }
      ctx.fillStyle = "#14131c"
      print(
        cell.label.toUpperCase(),
        x + inset,
        y + inset + 19,
        room,
        tokens.mono,
        wide ? 21 : 26,
        700,
        "0.5px",
      )
      const valueSize = Math.min(tileHeight * 0.53, wide ? 110 : 150)
      const baseline = y + tileHeight - inset
      print(
        cell.value,
        x + inset,
        baseline,
        room,
        tokens.headline,
        Math.round(valueSize),
        900,
        "-2px",
      )
      x += tileWidth + gap
    }
  })

  ctx.fillStyle = tokens.line
  ctx.fillRect(pad, footerRule, inner, 2)
  const date = card.window?.value ?? ""
  const handle = card.handle?.value ?? ""
  setFont(ctx, tokens.mono, FOOTER_WINDOW_SIZE, 500, "0px")
  const dateWidth = ctx.measureText(date).width
  const layout = footerLayout({
    inner,
    windowWidth: dateWidth,
    measureHandle: (size) => {
      setFont(ctx, tokens.mono, size, 700, "0px")
      return ctx.measureText(handle).width
    },
  })
  const footerY = height - 33
  ctx.fillStyle = tokens.ink
  if (handle)
    print(
      handle,
      pad,
      layout.stacked ? footerY - 30 : footerY,
      layout.stacked ? inner : inner - dateWidth - FOOTER_GAP,
      tokens.mono,
      layout.handleSize,
      700,
    )
  ctx.textAlign = layout.stacked ? "left" : "right"
  print(
    date,
    layout.stacked ? pad : width - pad,
    footerY,
    inner,
    tokens.mono,
    FOOTER_WINDOW_SIZE,
    500,
  )
  ctx.textAlign = "left"
}
