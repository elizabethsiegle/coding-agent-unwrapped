import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildProfile, type UnwrappedProfile } from "@/data/unwrappedProfile"
import type { RecapResponse } from "@/data/unwrappedQueries"
import { UNWRAPPED_LABEL, UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import {
  canCopyImages,
  canShareFiles,
  defaultNote,
  exportFilename,
  ShareComposer,
} from "./ShareComposer"
import { RecapPoster } from "./RecapPoster"
import {
  EXPORT_SIZES,
  drawShareImage,
  FOOTER_HANDLE_SIZE,
  FOOTER_WINDOW_SIZE,
  footerLayout,
  type DrawTokens,
} from "./recapArtwork"
import { composeCard, buildSharePayload, SHARE_FIELDS, type ShareFieldId } from "./shareFields"

function datesBetween(first: string, last: string): string[] {
  const out: string[] = []
  const day = new Date(`${first}T00:00:00Z`)
  const end = new Date(`${last}T00:00:00Z`)
  while (day.getTime() <= end.getTime()) {
    out.push(day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return out
}

function recapOf(input: {
  daily: Array<{ date: string; count: number }>
  checkpoints: number
  repoCount: number
}): RecapResponse {
  return {
    daily: input.daily,
    agents: {
      claude: {
        agentId: "claude",
        agentLabel: "claude",
        me: {
          checkpoints: input.checkpoints,
          sessions: 0,
          tokens: 0,
          skills: [
            { skill: "superpowers:brainstorming", count: 219 },
            { skill: "superpowers:writing-plans", count: 204 },
          ],
        },
      },
    },
    summary: {
      me: { checkpoints: input.checkpoints, sessions: 117, tokens: 1 },
      repoCount: input.repoCount,
    },
  } as unknown as RecapResponse
}

function profileOf(overrides: Partial<Parameters<typeof buildProfile>[0]> = {}): UnwrappedProfile {
  return buildProfile({
    handle: "lizzie",
    recap: recapOf({
      daily: datesBetween("2026-04-11", "2026-11-10").map((date, i) => ({
        date,
        count: i % 3 === 0 ? 5 : 0,
      })),
      checkpoints: 779,
      repoCount: 45,
    }),
    months: [],
    hourly: [{ hour: 16, value: 140 }],
    hourStats: { continuity_hours: 2.8 },
    hoursWindowLabel: "13 May to 10 Nov 2026",
    timezone: "Europe/London",
    ...overrides,
  })
}

const referenceProfile = profileOf()

const emptyProfile = profileOf({
  recap: recapOf({
    daily: datesBetween("2026-01-01", "2026-01-31").map((date) => ({ date, count: 0 })),
    checkpoints: 0,
    repoCount: 0,
  }),
  hourly: [],
  hourStats: undefined,
  hoursWindowLabel: "no hourly activity",
})

function preview() {
  return screen.getByTestId("share-preview")
}

describe("the share composer", () => {
  it("drops a stat from the composed card when its toggle goes off", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    expect(within(preview()).getByText("779")).toBeInTheDocument()

    await userEvent.click(screen.getByRole("switch", { name: /include checkpoints/i }))
    expect(within(preview()).queryByText("779")).not.toBeInTheDocument()
  })

  it("takes the handle off the card when its toggle goes off", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    expect(within(preview()).getByText("lizzie")).toBeInTheDocument()

    await userEvent.click(screen.getByRole("switch", { name: /include handle/i }))
    expect(within(preview()).queryByText("lizzie")).not.toBeInTheDocument()
  })

  it("keeps the covered window on the card with every toggle off", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    for (const toggle of screen.getAllByRole("switch")) {
      if (toggle.getAttribute("aria-checked") === "true") await userEvent.click(toggle)
    }
    expect(within(preview()).getByText("11 Apr to 10 Nov 2026")).toBeInTheDocument()
  })

  it("never shows a trail title or repository name on the card", () => {
    render(<ShareComposer profile={referenceProfile} />)
    expect(preview().textContent).not.toMatch(/demos3idkman|background red/)
  })

  it("starts the peak hour off, because its value carries the time zone", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    expect(preview().textContent).not.toContain("Europe/London")

    await userEvent.click(screen.getByRole("switch", { name: /include peak hour/i }))
    expect(within(preview()).getByText("16:00 Europe/London")).toBeInTheDocument()
  })

  it("composes an account with no tracked activity into a stated empty card", () => {
    render(<ShareComposer profile={emptyProfile} />)
    expect(within(preview()).getByText(/no card to compose/i)).toBeInTheDocument()
    expect(within(preview()).getByText("no tracked activity")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /^download$/i })).toBeDisabled()
  })

  it("says so when the browser cannot write the image rather than doing nothing", async () => {
    // jsdom has no 2d canvas context, which is the same path a browser without one takes.
    render(<ShareComposer profile={referenceProfile} />)
    await userEvent.click(screen.getByRole("button", { name: /^download$/i }))
    expect(screen.getByTestId("share-note")).toHaveTextContent(/cannot write the image/i)
  })

  it("ignores an older PNG when the user hides a field during encoding", () => {
    const encodes: BlobCallback[] = []
    const context = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(recordingContext().ctx)
    const encode = vi
      .spyOn(HTMLCanvasElement.prototype, "toBlob")
      .mockImplementation((callback) => {
        encodes.push(callback)
      })
    vi.stubGlobal("CanvasRenderingContext2D", class {})
    try {
      const card = composeCard(buildSharePayload(referenceProfile, ALL_FIELDS))
      const onExport = vi.fn()
      const view = render(
        <RecapPoster card={card} size={EXPORT_SIZES.square} onExport={onExport} />,
      )
      view.rerender(
        <RecapPoster
          card={{ ...card, handle: undefined }}
          size={EXPORT_SIZES.square}
          onExport={onExport}
        />,
      )
      const redacted = new Blob(["redacted"])
      const original = new Blob(["with handle"])
      encodes[1]!(redacted)
      encodes[0]!(original)
      expect(onExport.mock.calls.at(-1)?.[0]).toBe(redacted)
      expect(onExport.mock.calls.some(([value]) => value === original)).toBe(false)
    } finally {
      context.mockRestore()
      encode.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("uses the chosen PNG dimensions for the preview canvas", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    for (const [label, { width, height }] of Object.entries(EXPORT_SIZES)) {
      await userEvent.click(screen.getByRole("button", { name: label }))
      const canvas = preview().querySelector("canvas")
      expect(canvas?.width).toBe(width)
      expect(canvas?.height).toBe(height)
    }
  })

  // The faces are waited for before the buttons work, so no export can be composed before a
  // toggle and written after it.
  it("holds the exports until the deck's faces are ready", async () => {
    let loaded = () => {}
    const ready = new Promise<void>((resolve) => {
      loaded = () => resolve()
    })
    Object.defineProperty(document, "fonts", { value: { ready }, configurable: true })

    render(<ShareComposer profile={referenceProfile} />)
    expect(screen.getByRole("button", { name: /^download$/i })).toBeDisabled()

    await act(async () => {
      loaded()
      await ready
    })
    expect(screen.getByRole("button", { name: /^download$/i })).toBeEnabled()
  })
})

afterEach(() => {
  Reflect.deleteProperty(document, "fonts")
})

// ─── The drawn image ─────────────────────────────────────────────────────────
// Record text and tile bounds so these checks can inspect the contents of the PNG drawing.

const TOKENS: DrawTokens = {
  ink: "rgb(10, 10, 10)",
  muted: "rgb(120, 120, 120)",
  accent: "rgb(14, 92, 68)",
  surface: "rgb(246, 243, 236)",
  line: "rgb(10, 10, 10, 0.08)",
  mono: "Entire Mono",
  headline: "Entire Headline NEW",
}

interface Painted {
  text: string
  x: number
  y: number
  /** What the string actually measured at the font it was painted in. */
  width: number
  /** The alignment in force when it was painted, which decides which side of x it occupies. */
  align: string
}

function recordingContext() {
  const painted: Painted[] = []
  const tiles: Array<{ x: number; y: number; width: number; height: number }> = []
  const rules: number[] = []
  const ctx = {
    canvas: null,
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 0,
    font: "",
    letterSpacing: "",
    textAlign: "left",
    textBaseline: "alphabetic",
    fillRect: (_x: number, y: number, _w: number, height: number) => {
      if (height === 2) rules.push(y)
    },
    strokeRect: () => {},
    roundRect: (x: number, y: number, width: number, height: number) =>
      tiles.push({ x, y, width, height }),
    save: () => {},
    restore: () => {},
    clip: () => {},
    arc: () => {},
    fill: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    stroke: () => {},
    // Roughly a heavy display face: wide enough that a long headline really does wrap, which is
    // the case the layout has to survive.
    measureText: (text: string) => ({
      width: text.length * Number(/(\d+)px/.exec(ctx.font)?.[1] ?? 16) * 0.62,
    }),
    fillText: (text: string, x: number, y: number, maxWidth: number) =>
      painted.push({
        text,
        x,
        y,
        width: Math.min(ctx.measureText(text).width, maxWidth),
        align: String(ctx.textAlign),
      }),
  }
  return { painted, tiles, rules, ctx: ctx as unknown as CanvasRenderingContext2D }
}

function paint(
  profile: UnwrappedProfile,
  enabled: Set<ShareFieldId>,
  size: { width: number; height: number },
): Painted[] {
  const recorder = recordingContext()
  drawShareImage(recorder.ctx, size, composeCard(buildSharePayload(profile, enabled)), TOKENS)
  return recorder.painted
}

function drawn(
  profile: UnwrappedProfile,
  enabled: Set<ShareFieldId>,
  size: { width: number; height: number },
): string[] {
  return paint(profile, enabled, size).map((item) => item.text)
}

const ALL_FIELDS = new Set<ShareFieldId>(SHARE_FIELDS.map((f) => f.id))

describe("the exported image", () => {
  it.each(Object.entries(EXPORT_SIZES))("draws the %s image from the payload", (_id, size) => {
    const text = drawn(referenceProfile, ALL_FIELDS, size).join(" | ")
    expect(text).toContain("779")
    expect(text).toContain("lizzie")
    expect(text).toContain("11 Apr to 10 Nov 2026")
    expect(text).toContain("THE PLANNER")
    expect(text).not.toMatch(/demos3idkman|background red|planning phase/)
  })

  it("derives the filename from the counts visible in the PNG", () => {
    const size = EXPORT_SIZES.wide
    const both = new Set<ShareFieldId>(["sessions", "checkpoints"])
    expect(drawn(referenceProfile, both, size)).toEqual(
      expect.arrayContaining(["final_final_v7", "6.7 checkpoints per session."]),
    )
    for (const hidden of both) {
      const remaining = new Set(both)
      remaining.delete(hidden)
      expect(drawn(referenceProfile, remaining, size).join(" ")).not.toMatch(
        /final_final|per session/,
      )
    }
  })

  it("respects the toggles exactly", () => {
    const square = EXPORT_SIZES.square
    const everything = drawn(referenceProfile, ALL_FIELDS, square).join(" | ")
    const nothing = drawn(referenceProfile, new Set(), square).join(" | ")
    expect(everything).toContain("lizzie")
    expect(nothing).not.toContain("lizzie")
    expect(nothing).not.toContain("779")
    // The window is not a toggle, so it survives every one of them being off.
    expect(nothing).toContain("11 Apr to 10 Nov 2026")
  })

  // The tightest case: the persona is off, so the headline falls back to the two-line deck name
  // with no counts line under it, and every remaining field is a cell.
  const tightest = new Set<ShareFieldId>([...ALL_FIELDS].filter((id) => id !== "persona"))

  it.each(Object.entries(EXPORT_SIZES))("keeps the %s card clear of its footer", (_id, size) => {
    // The footer rule the drawing puts the handle and the window under.
    for (const enabled of [ALL_FIELDS, tightest, new Set<ShareFieldId>()]) {
      const { ctx, painted, rules } = recordingContext()
      drawShareImage(ctx, size, composeCard(buildSharePayload(referenceProfile, enabled)), TOKENS)
      const footerRule = rules.at(-1)!
      expect(painted.length).toBeGreaterThan(2)
      for (const item of painted) {
        const isFooter = item.text === "lizzie" || item.text === "11 Apr to 10 Nov 2026"
        expect(item.y).toBeGreaterThan(36)
        expect(item.x).toBeGreaterThanOrEqual(36)
        expect(item.x).toBeLessThanOrEqual(size.width - 36)
        if (isFooter) expect(item.y).toBeGreaterThan(footerRule)
        else expect(item.y).toBeLessThanOrEqual(footerRule)
      }
    }
  })

  // The other half of the same rule. Clearing the footer is easy to satisfy by drawing a short
  // card near the top, which is exactly what the taller vertical format did: the stats stopped
  // around y=1100 and left a third of a 1920px image empty above the footer.
  it.each(Object.entries(EXPORT_SIZES))("fills the %s card down to its footer", (_id, size) => {
    for (const enabled of [ALL_FIELDS, tightest]) {
      const { ctx, painted, rules } = recordingContext()
      drawShareImage(ctx, size, composeCard(buildSharePayload(referenceProfile, enabled)), TOKENS)
      const footerRule = rules.at(-1)!
      const body = painted.filter((item) => item.y <= footerRule && item.text !== "UNWRAPPED 2026")
      const lowest = Math.max(...body.map((item) => item.y))
      expect(lowest).toBeGreaterThan(size.height * 0.75)
      expect(lowest).toBeLessThanOrEqual(footerRule)
    }
  })

  /**
   * The guard the suite was missing.
   *
   * The cells are two fixed columns and the figures are painted at up to 96px in a heavy
   * display face. Two of the values that reach them are sentences: "26 of 50 complete" and
   * "16:00 Europe/London". Unmeasured, those run well past the column they start in, and the
   * columns overlap in the written file. Nothing in the preview shows it, because the same
   * strings land in a CSS grid cell that wraps, so the picture on screen stays correct while
   * the download is broken. Checking the start x of each cell, which is what this suite did,
   * cannot see any of that: only the painted width can.
   */
  it("never paints a stat cell past the edge of its column", () => {
    const longestZone = profileOf({ timezone: "America/Argentina/Buenos_Aires" })
    for (const size of Object.values(EXPORT_SIZES)) {
      for (const profile of [referenceProfile, longestZone]) {
        const card = composeCard(buildSharePayload(profile, ALL_FIELDS))
        const { ctx, painted, tiles } = recordingContext()
        drawShareImage(ctx, size, card, TOKENS)
        const statTiles = tiles.slice(-card.cells.length)
        card.cells.forEach((cell, index) => {
          const tile = statTiles[index]
          for (const text of [cell.label.toUpperCase(), cell.value]) {
            const item = painted.find(
              (p) => p.text === text && p.y > tile.y && p.x >= tile.x && p.x < tile.x + tile.width,
            )
            expect(item, text).toBeDefined()
            expect(item!.x + item!.width).toBeLessThan(tile.x + tile.width)
            expect(item!.y).toBeLessThan(tile.y + tile.height)
          }
        })
      }
    }
  })

  it("keeps the long-form values that caused it inside their column", () => {
    const painted = paint(referenceProfile, ALL_FIELDS, EXPORT_SIZES.square)
    const columnWidth = (EXPORT_SIZES.square.width - 144) / 2
    for (const text of ["16:00 Europe/London"]) {
      const item = painted.find((p) => p.text === text)
      expect(item, `${text} never reached the file`).toBeDefined()
      expect(item!.width).toBeLessThanOrEqual(columnWidth)
    }
  })

  // The window the deck queries and the year it prints are one constant. Every surface that
  // names a year has to come off it, the file name included: a PNG outlives the page it was
  // downloaded from, so a file named for the wrong year cannot be corrected later.
  it("names the year once, and the same way on the canvas, the preview and the file", () => {
    render(<ShareComposer profile={referenceProfile} />)
    const stamp = drawn(referenceProfile, ALL_FIELDS, EXPORT_SIZES.square).find((text) =>
      text.includes("UNWRAPPED"),
    )
    expect(stamp).toContain(UNWRAPPED_LABEL.toUpperCase())
    expect(preview().textContent).toContain(UNWRAPPED_LABEL)
    expect(exportFilename("square")).toBe(`unwrapped-${UNWRAPPED_YEAR}-square.png`)
    expect(exportFilename("vertical")).toBe(`unwrapped-${UNWRAPPED_YEAR}-vertical.png`)
  })

  it("paints the same figures at both sizes", () => {
    const square = drawn(referenceProfile, ALL_FIELDS, EXPORT_SIZES.square)
    const vertical = drawn(referenceProfile, ALL_FIELDS, EXPORT_SIZES.vertical)
    expect(vertical.join(" ")).toBe(square.join(" "))
  })
})

describe("the exported image stays inside its own margins", () => {
  // The vertical bounds above check where a string starts. This checks where it ends, which is
  // the half that a long handle, a long persona line or a wide figure can break: a string wider
  // than its column runs off a 1080px PNG, and the PNG is the artifact nobody can correct after
  // it is posted. Widths come from the same measureText the drawing used to lay the text out.
  const MARGIN = 36
  const longHandleProfile = profileOf({ handle: "@a-rather-long-account-handle" })
  // Persona off: the headline falls back to the two-line deck name and every stat is a cell.
  const noPersona = new Set<ShareFieldId>([...ALL_FIELDS].filter((id) => id !== "persona"))

  it.each(Object.entries(EXPORT_SIZES))("keeps every string inside the %s frame", (_id, size) => {
    for (const profile of [referenceProfile, longHandleProfile]) {
      for (const enabled of [ALL_FIELDS, noPersona, new Set<ShareFieldId>()]) {
        for (const item of paint(profile, enabled, size)) {
          const left = item.align === "right" ? item.x - item.width : item.x
          const right = item.align === "right" ? item.x : item.x + item.width
          expect(left, `"${item.text}" starts left of the margin`).toBeGreaterThanOrEqual(MARGIN)
          expect(right, `"${item.text}" runs past the margin`).toBeLessThanOrEqual(
            size.width - MARGIN,
          )
        }
      }
    }
  })
})

describe("the share image footer", () => {
  // Mono at these sizes is about 0.6em per character, which is what the real face measures to
  // within a few percent. The decision under test is where the thresholds fall, not the font.
  const measureAt = (text: string) => (size: number) => text.length * size * 0.6

  // 936px: the square card's 1080 less its 72px margins, which is what the two strings share.
  const INNER = 936
  const WINDOW = "11 Apr to 10 Nov 2026"
  const windowWidth = WINDOW.length * FOOTER_WINDOW_SIZE * 0.6

  it("leaves a short handle at full size, side by side", () => {
    const layout = footerLayout({ inner: INNER, windowWidth, measureHandle: measureAt("@lizzie") })
    expect(layout).toEqual({ handleSize: FOOTER_HANDLE_SIZE, stacked: false })
  })

  it("shrinks a long handle rather than running it into the window", () => {
    // 39 characters is a valid username: entire-core's own limit.
    const handle = `@${"a".repeat(39)}`
    const layout = footerLayout({ inner: INNER, windowWidth, measureHandle: measureAt(handle) })
    expect(layout.handleSize).toBeLessThan(FOOTER_HANDLE_SIZE)
    expect(measureAt(handle)(layout.handleSize)).toBeLessThanOrEqual(INNER - windowWidth - 24)
  })

  it("stacks instead of squeezing past the floor", () => {
    const layout = footerLayout({
      inner: INNER,
      windowWidth,
      measureHandle: measureAt("@" + "a".repeat(200)),
    })
    expect(layout.stacked).toBe(true)
  })

  it("stacks when the window alone leaves no room at all", () => {
    const layout = footerLayout({ inner: 100, windowWidth: 200, measureHandle: () => 10 })
    expect(layout.stacked).toBe(true)
  })
})

describe("getting the card out", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("offers no share button on a browser that will not take a file", () => {
    // jsdom has no navigator.share at all, which is the same path a desktop browser takes.
    render(<ShareComposer profile={referenceProfile} />)
    expect(screen.queryByRole("button", { name: /^share$/i })).not.toBeInTheDocument()
  })

  it("offers one where the share sheet will take a file", () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      share: vi.fn(),
      canShare: vi.fn(() => true),
    })
    render(<ShareComposer profile={referenceProfile} />)
    expect(screen.getByRole("button", { name: /^share$/i })).toBeInTheDocument()
  })

  it("asks whether a file can be shared rather than assuming share means files", () => {
    const canShare = vi.fn((_data: ShareData) => false)
    vi.stubGlobal("navigator", { ...navigator, share: vi.fn(), canShare })
    expect(canShareFiles()).toBe(false)
    // Asked with an actual file, which is the only question worth asking.
    expect(canShare).toHaveBeenCalledWith(expect.objectContaining({ files: expect.any(Array) }))
  })

  it("treats a browser that throws on the probe as unable, not as a crash", () => {
    vi.stubGlobal("navigator", {
      ...navigator,
      share: vi.fn(),
      canShare: () => {
        throw new TypeError("nope")
      },
    })
    expect(canShareFiles()).toBe(false)
  })

  it("needs both the clipboard and ClipboardItem before offering a copy", () => {
    vi.stubGlobal("navigator", { ...navigator, clipboard: { write: vi.fn() } })
    vi.stubGlobal("ClipboardItem", undefined)
    expect(canCopyImages()).toBe(false)
  })

  it("keeps the download, which is the one route every browser has", () => {
    render(<ShareComposer profile={referenceProfile} />)
    expect(screen.getByRole("button", { name: /^download$/i })).toBeInTheDocument()
  })

  it("picks the shape once, and says which is chosen", async () => {
    render(<ShareComposer profile={referenceProfile} />)
    const square = screen.getByRole("button", { name: /square/i })
    const vertical = screen.getByRole("button", { name: /vertical/i })
    expect(square).toHaveAttribute("aria-pressed", "true")

    await userEvent.click(vertical)
    expect(vertical).toHaveAttribute("aria-pressed", "true")
    expect(square).toHaveAttribute("aria-pressed", "false")
  })

  it("names the quickest route out in the resting status line, not the pixel count", () => {
    const size = EXPORT_SIZES.square
    expect(defaultNote({ share: true, copy: true }, size)).toMatch(/^Share hands it straight/)
    expect(defaultNote({ share: false, copy: true }, size)).toMatch(/^Copy, then paste/)
    expect(defaultNote({ share: false, copy: false }, size)).toMatch(/^Saved as a PNG/)
    // The dimensions still ride along, just not as the headline.
    expect(defaultNote({ share: true, copy: true }, size)).toContain("1080 by 1080")
  })
})
