import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { buildProfile } from "@/data/unwrappedProfile"

import { WordsCard } from "./WordsCard"

const profile = buildProfile({
  handle: "Ada Lovelace",
  recap: {
    since: "2026-01-01T00:00:00Z",
    until: "2027-01-01T00:00:00Z",
    updated_at: "2026-12-04T00:00:00Z",
    summary: { me: { sessions: 1, checkpoints: 1, tokens: 1 }, repoCount: 1, activeDays: 1 },
    agents: null,
    daily: [{ date: "2026-03-01", count: 1 }],
  },
  months: [],
  hourly: [],
  hoursWindowLabel: "",
  timezone: "UTC",
})

const analysis = {
  words: [{ term: "ship it", count: 7, sessions: 3 }],
  observation: "You often close with a short command.",
  model: "llama",
  turns: 12,
  excerpts: 0,
  sessions: 3,
  since: "2026-01-01",
  until: "2026-12-01",
}

afterEach(() => vi.unstubAllGlobals())

it("makes no request until the button is clicked, then one POST that renders the result", async () => {
  const network = vi.fn(async () => Response.json(analysis))
  vi.stubGlobal("fetch", network)
  render(<WordsCard profile={profile} personal />)
  expect(network).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole("button", { name: "Analyze my words" }))
  expect(await screen.findByText("ship it")).toBeInTheDocument()
  expect(network).toHaveBeenCalledTimes(1)
  const [url, init] = network.mock.calls[0] as unknown as [string, RequestInit]
  expect(url).toBe("/api/words")
  expect(init.method).toBe("POST")
  expect(screen.getByText("You often close with a short command.")).toBeInTheDocument()
})

it("shows an alert when the analysis fails and lets the visitor retry", async () => {
  const network = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ error: "unavailable" }, { status: 502 }))
    .mockResolvedValueOnce(Response.json(analysis))
  vi.stubGlobal("fetch", network)
  render(<WordsCard profile={profile} personal />)

  fireEvent.click(screen.getByRole("button", { name: "Analyze my words" }))
  expect(await screen.findByRole("alert")).toBeInTheDocument()

  fireEvent.click(screen.getByRole("button", { name: "Analyze my words" }))
  await waitFor(() => expect(screen.getByText("ship it")).toBeInTheDocument())
  expect(screen.queryByRole("alert")).toBeNull()
  expect(network).toHaveBeenCalledTimes(2)
})
