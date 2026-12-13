import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { resolveTimezone } from "@/data/unwrappedQueries"
import { App } from "./App"

vi.setConfig({ testTimeout: 20_000 })
const settle = { timeout: 5000 }
const MAX_VIEWER_READS = 2

function open(
  handle: string | null,
  signInAvailable = true,
  mode = "visitor",
  displayName?: string,
  activityStatus = 200,
) {
  const network = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === "/api/me")
      return Response.json({ handle, signInAvailable, mode, displayName })
    if (String(input).startsWith("/api/activity"))
      return activityStatus === 200
        ? Response.json({
            stats: { continuity_hours: 2.5 },
            hourly_contributions: [
              { date: "2026-07-03", hour: 23, agent: "claude", value: 4 },
              { date: "2026-09-12", hour: 10, agent: "codex", value: 2 },
            ],
          })
        : Response.json({ error: "unavailable" }, { status: activityStatus })
    const params = new URL(String(input), "https://unwrapped.partial.to").searchParams
    return Response.json({
      since: params.get("since"),
      until: params.get("until"),
      updated_at: "2026-12-04T00:00:00Z",
      summary: { me: { sessions: 2, checkpoints: 3, tokens: 4 }, repoCount: 1, activeDays: 1 },
      agents: null,
      daily: [{ date: params.get("since")!.slice(0, 10), count: 3 }],
    })
  })
  vi.stubGlobal("fetch", network)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
  return Object.assign(network, { client })
}
const requests = (network: ReturnType<typeof open>) =>
  network.mock.calls.map(([url]) => new URL(String(url), "https://unwrapped.partial.to").pathname)
const paths = (network: ReturnType<typeof open>) =>
  requests(network).filter((path) => path !== "/api/me")
const expectBoundedViewerReads = (network: ReturnType<typeof open>) => {
  const reads = requests(network).filter((path) => path === "/api/me").length
  expect(reads).toBeGreaterThanOrEqual(1)
  expect(reads).toBeLessThanOrEqual(MAX_VIEWER_READS)
}
afterEach(() => vi.unstubAllGlobals())
it.each([false, true])(
  "never offers CLI or token input with browser sign-in=%s",
  async (available) => {
    const network = open(null, available)
    if (available)
      expect(
        await screen.findByRole("link", { name: "Sign in with Entire" }, settle),
      ).toHaveAttribute("href", "/auth/login")
    else
      expect(
        await screen.findByText("Browser sign-in is unavailable.", {}, settle),
      ).toBeInTheDocument()
    expect(screen.queryByText(/CLI|entire auth token/i)).not.toBeInTheDocument()
    expect(document.querySelector("input")).toBeNull()
    expect(paths(network)).toEqual([])
    expectBoundedViewerReads(network)
  },
)
it("renders the ten-card deck, one activity read and POST logout", async () => {
  const network = open("ada", true)
  await screen.findByRole("region", { name: "Skills" }, settle)
  expect(
    screen.getAllByRole("region").map((section) => section.getAttribute("aria-label")),
  ).toEqual([
    "Cover",
    "Your year",
    "Rhythm",
    "Night shift",
    "Agents",
    "Words",
    "Skills",
    "Persona",
    "Share",
    "Colophon",
  ])
  expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("01 / 10")
  expect(screen.getByLabelText("Progress").children).toHaveLength(10)
  expectBoundedViewerReads(network)
  expect(paths(network)).toEqual([...Array(13).fill("/api/recap"), "/api/activity"])
  const activity = network.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("/api/activity"))
  expect(activity).toEqual([
    `/api/activity?timeframe=last-6-months&timezone=${encodeURIComponent(resolveTimezone())}&limit=2000`,
  ])
  expect(paths(network)).not.toContain("/api/words")
  expect(screen.getByRole("region", { name: "Rhythm" })).toHaveTextContent("2.5h")
  expect(document.body.textContent).toContain("3 Jul to 12 Sep 2026")
  const form = screen.getByRole("button", { name: "Sign out" }).closest("form")!
  expect(form.method).toBe("post")
  expect(form.getAttribute("action")).toBe("/auth/logout")
  for (let i = 0; i < 9; i++) fireEvent.click(screen.getByRole("button", { name: /next card/i }))
  expect(screen.getByTestId("unwrapped-counter")).toHaveTextContent("10 / 10")
  expect(screen.getByRole("button", { name: /next card/i })).toBeDisabled()
})

it("still renders the deck, with unavailable hour states, when the activity read fails", async () => {
  open("ada", true, "visitor", undefined, 500)
  await screen.findByRole("region", { name: "Skills" }, settle)
  expect(screen.getAllByRole("region")).toHaveLength(10)
  expect(screen.getByRole("region", { name: "Rhythm" })).toHaveTextContent("did not load")
  expect(screen.getByRole("region", { name: "Night shift" })).toHaveTextContent("didn't load")
})

it.each(["Ada Lovelace", undefined])(
  "uses optional plain display name %s, not the generated handle",
  async (displayName) => {
    const account = "google_generated_123"
    const network = open(account, true, "visitor", displayName)
    await screen.findByRole("region", { name: "Skills" }, settle)
    expect(document.body.textContent).not.toContain(account)
    expect(document.body.textContent).not.toContain("@Ada Lovelace")
    expect(document.title).toBe(
      displayName ? "Ada Lovelace — Coding Agent Unwrapped" : "Coding Agent Unwrapped",
    )
    if (displayName) {
      expect(document.querySelector("header")).toHaveTextContent(displayName)
      expect(screen.getByRole("region", { name: "Cover" })).toHaveTextContent(displayName)
    }
    for (const query of network.client.getQueryCache().getAll()) {
      const key = query.queryKey[0] as { _id: string; handle?: string }
      if (key._id === "recap") expect(key.handle).toBe(account)
    }
  },
)
