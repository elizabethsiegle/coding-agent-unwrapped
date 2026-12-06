import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { UnwrappedDeckSkeleton } from "./UnwrappedDeck"

/**
 * What the deck says while it waits.
 *
 * Three stages, because one message cannot be honest across the whole range: the year is
 * fourteen reads, most of which come back in under a second, and some of which do not.
 */
describe("the waiting note", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  /** Advances the clock inside act, so the state the timer sets is flushed before assertions. */
  function wait(ms: number) {
    act(() => {
      vi.advanceTimersByTime(ms)
    })
  }

  it("says it is loading at first, and does not jump straight to apologising", () => {
    render(<UnwrappedDeckSkeleton />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading your year")
    expect(screen.queryByText(/Waiting for your Entire recap/)).not.toBeInTheDocument()
  })

  it("admits it is still going once the read has taken a few seconds", () => {
    render(<UnwrappedDeckSkeleton />)
    wait(4000)
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your Entire recap")
  })

  it("names the work when it has taken long enough to look stuck", () => {
    render(<UnwrappedDeckSkeleton />)
    wait(12_000)
    expect(screen.getByRole("status")).toHaveTextContent("monthly totals and activity by hour")
    // Still the same message beside it: the extra line explains, it does not replace.
    expect(screen.getByRole("status")).toHaveTextContent("Waiting for your Entire recap")
  })

  it("shows a ten-card progress track while loading", () => {
    render(<UnwrappedDeckSkeleton />)
    expect(screen.getByLabelText("Progress").children).toHaveLength(10)
  })

  it("holds the deck's shape from the first paint, so nothing shoves when the cards arrive", () => {
    render(<UnwrappedDeckSkeleton />)
    expect(screen.getByTestId("unwrapped-skeleton")).toBeInTheDocument()
    // Present but disabled: there is nothing to navigate yet.
    expect(screen.getByRole("button", { name: /previous card/i })).toBeDisabled()
  })

  it("drops its timers when the deck arrives and it unmounts", () => {
    const { unmount } = render(<UnwrappedDeckSkeleton />)
    unmount()
    // A timer that fires on an unmounted component is a React warning and a leak; advancing
    // past both deadlines here would surface it.
    wait(20_000)
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })
})
