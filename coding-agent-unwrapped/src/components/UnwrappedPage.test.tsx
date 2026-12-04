import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { buildProfile } from "@/data/unwrappedProfile"
import { unwrappedWindowQueryOptions, type RecapResponse } from "@/data/unwrappedQueries"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { ColophonCard, CoverCard, ShareCard } from "./cards"
import * as cardSharing from "./shareCurrentCard"
import { CARD_ORDER, UnwrappedDeck, UnwrappedDeckSkeleton } from "./UnwrappedDeck"

/** Any handle: these assert on key shape and read plumbing, not on whose year it is. */
const HANDLE = "someone"

const recap = {
  daily: [
    { date: "2026-04-11", count: 5 },
    { date: "2026-11-10", count: 5 },
  ],
  agents: { "claude-code": { me: { checkpoints: 10, skills: [] } } },
  summary: { me: { checkpoints: 10, sessions: 3, tokens: 100 }, repoCount: 2 },
} as unknown as RecapResponse

const referenceProfile = buildProfile({
  handle: "lizzie",
  recap,
  months: [],
  hourly: [{ hour: 16, value: 4 }],
  hoursWindowLabel: "last 6 months",
  timezone: "UTC",
})

afterEach(() => {
  vi.useRealTimers()
})

describe("UnwrappedDeck", () => {
  it("renders one section per card and starts on the first", () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    expect(screen.getAllByRole("region")).toHaveLength(10)
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 10")
  })

  it("advances to the next card", async () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    await userEvent.click(screen.getByRole("button", { name: /next card/i }))
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("02 / 10")
  })

  it("shares the active rhythm chart and keeps the reader on that card", () => {
    const share = vi.spyOn(cardSharing, "shareCurrentCard").mockImplementation(() => {})
    try {
      render(<UnwrappedDeck profile={referenceProfile} />)
      const next = screen.getByRole("button", { name: /next card/i })
      fireEvent.click(next)
      fireEvent.click(next)
      fireEvent.click(screen.getByRole("button", { name: "By hour" }))
      fireEvent.click(screen.getByRole("button", { name: "Share this card" }))
      const rhythm = screen.getByRole("region", { name: "Rhythm" })
      expect(share).toHaveBeenCalledWith(rhythm, "Rhythm", referenceProfile.windowLabel)
      expect(rhythm).toHaveTextContent("Contributions by hour")
      expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("03 / 10")
    } finally {
      share.mockRestore()
    }
  })

  it("goes back, and disables previous on the first card and next on the last", async () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    expect(screen.getByRole("button", { name: /previous card/i })).toBeDisabled()
    await userEvent.click(screen.getByRole("button", { name: /next card/i }))
    await userEvent.click(screen.getByRole("button", { name: /previous card/i }))
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 10")
    for (let i = 0; i < 11; i++) {
      await userEvent.click(screen.getByRole("button", { name: /next card/i }))
    }
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("10 / 10")
    expect(screen.getByRole("button", { name: /next card/i })).toBeDisabled()
  })

  it("moves with the arrow keys", async () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    await userEvent.keyboard("{ArrowRight}")
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("02 / 10")
    await userEvent.keyboard("{ArrowLeft}")
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 10")
  })

  it("keeps every card in the document so none depends on animation to be readable", () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    for (const card of CARD_ORDER) {
      expect(screen.getByRole("region", { name: card.label })).toBeInTheDocument()
    }
  })

  /**
   * A smooth scroll is a request, not an outcome. The pending target was only cleared when the
   * track arrived at it, so a reader who swiped back mid-flight left it set forever: every
   * later scroll position was ignored, the counter kept naming a card they never saw, and the
   * next Next skipped one.
   */
  it("reconciles with where the track stopped when a scroll is interrupted", () => {
    vi.useFakeTimers()
    render(<UnwrappedDeck profile={referenceProfile} />)
    const track = screen.getByTestId("unwrapped-track")
    let scrollLeft = 0
    Object.defineProperty(track, "clientWidth", { value: 1000, configurable: true })
    Object.defineProperty(track, "scrollLeft", {
      configurable: true,
      get: () => scrollLeft,
      set: (v: number) => {
        scrollLeft = v
      },
    })
    track.scrollTo = vi.fn()

    fireEvent.click(screen.getByRole("button", { name: /next card/i }))
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("02 / 10")

    // Swiped back: the track settles on the card they started from, never reaching card two.
    track.scrollLeft = 0
    fireEvent.scroll(track)
    act(() => {
      vi.advanceTimersByTime(200)
    })

    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 10")

    // And the next Next advances by one from there rather than skipping the card.
    fireEvent.click(screen.getByRole("button", { name: /next card/i }))
    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("02 / 10")
  })

  it("takes a reader's touch as the end of a button's navigation", () => {
    render(<UnwrappedDeck profile={referenceProfile} />)
    const track = screen.getByTestId("unwrapped-track")
    let scrollLeft = 0
    Object.defineProperty(track, "clientWidth", { value: 1000, configurable: true })
    Object.defineProperty(track, "scrollLeft", {
      configurable: true,
      get: () => scrollLeft,
      set: (v: number) => {
        scrollLeft = v
      },
    })
    track.scrollTo = vi.fn()

    fireEvent.click(screen.getByRole("button", { name: /next card/i }))
    // The takeover applies the position straight away, without waiting for the track to settle.
    fireEvent.touchStart(track)
    track.scrollLeft = 2000
    fireEvent.scroll(track)

    expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("03 / 10")
  })

  it("registers the ten cards in order", () => {
    expect(CARD_ORDER.map((c) => c.id)).toEqual([
      "cover",
      "year",
      "rhythm",
      "night",
      "agents",
      "words",
      "skills",
      "persona",
      "share",
      "colophon",
    ])
  })
})

describe("the year the deck queries", () => {
  /**
   * The deck queried one year and printed another. The window came off the clock while every
   * label said 2026 in source, so on 1 January 2027, with no deploy, the page would have asked
   * for 2027 and published a card headed UNWRAPPED 2026 over it, and stamped the same year into
   * the downloaded PNG. Moving the clock past the turn of the year is the only way to see it.
   */
  it("prints the year it queried, with the clock past the turn of the year", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2027-01-02T12:00:00Z"))
    try {
      const since = unwrappedWindowQueryOptions(HANDLE, UNWRAPPED_YEAR).queryKey[0].since
      const queriedYear = since.slice(0, 4)

      // Every surface that names a year: the cover, the share card, the colophon and the share
      // image's own preview, which carries the stamp burnt into the exported file.
      //
      // The cover sets the year as its own element beside the wordmark rather than as part of
      // it, so the match is on the year itself. What this guards is that the figures and the
      // year on screen came from the same query, not how the two are typeset.
      expect(render(<CoverCard profile={referenceProfile} />).container.textContent).toContain(
        queriedYear,
      )
      // The share card used to say the year twice, in an eyebrow and in its header. The eyebrow
      // went so the send controls would fit above the fold; the header still carries the year,
      // and so does the preview, which is the stamp that ends up burnt into the exported file.
      const share = render(<ShareCard profile={referenceProfile} />).container.textContent ?? ""
      expect(share).toContain(`Unwrapped ${queriedYear}`)
      const colophon = render(<ColophonCard profile={referenceProfile} />).container
      expect(colophon.querySelector("[data-testid='card-proof']")).toHaveTextContent(
        `Recap period · 11 Apr to 10 Nov ${queriedYear}`,
      )
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("UnwrappedDeckSkeleton", () => {
  it("holds the deck's geometry and controls while the reads are in flight", () => {
    // The fallback was one line of text, so the page jumped from a sentence to a progress rail,
    // a 32rem card surface and two buttons the moment the last read landed.
    render(<UnwrappedDeckSkeleton />)
    const shell = screen.getByTestId("unwrapped-skeleton")
    expect(shell).toHaveClass("flex-1", "min-h-0")
    expect(screen.getByLabelText("Progress").children).toHaveLength(CARD_ORDER.length)
    expect(screen.getByRole("button", { name: /previous card/i })).toBeDisabled()
    expect(screen.getByRole("button", { name: /next card/i })).toBeDisabled()
    expect(screen.getByText(/loading your year/i)).toBeInTheDocument()
  })
})
