import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { exportPKCS8, generateKeyPair, jwtDecrypt } from "jose"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { PROFILES } from "../worker/deployment"
import worker from "../worker/staging"
import { App } from "./App"

declare global {
  // The browser tsconfig has no Workers types, but it now type-checks the worker modules.
  type KVNamespace = {
    get<T>(key: string, type: "json"): Promise<T | null>
    put(key: string, value: string, options?: object): Promise<void>
    delete(key: string): Promise<void>
  }
  type Ai = any
}

vi.setConfig({ testTimeout: 20_000 })

const HOST = "https://unwrapped.partial.to"
const P = PROFILES.staging
const SESSION = "__Host-uw_session"
const SENTINEL = "SENTINEL-prompt-4471"
const ANSWER = { terms: ["refactor widget"], observation: "You refactor one widget at a time." }
const SESSIONS_URL =
  `${P.apis.eu}/api/v1/me/sessions?` +
  new URLSearchParams(
    "timeframe=last-6-months&limit=1000&since=2026-01-01T00:00:00Z&until=2026-12-31T23:59:59Z",
  )

let store: Map<string, string>
let kv: { get: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; delete: () => void }
let ai: { run: ReturnType<typeof vi.fn> }
let assertionKey: string
let cookieKey: Uint8Array
let replacement: string | undefined
let tokenHandles: string[]
let jar: Map<string, string>
let workerCalls: { method: string; path: string; origin: string | null }[]
let browserCalls: string[]
let sessionUrls: string[]

const bearer = () =>
  `header.${btoa(
    JSON.stringify({
      iss: P.issuer,
      aud: P.issuer,
      client_id: P.clientId,
      sub: "alice",
      exp: Math.floor(Date.now() / 1000) + 28800,
      home_jurisdiction: "eu",
    }),
  )}.signature`
const env = () => ({
  DEPLOYMENT_PROFILE: "staging",
  SESSIONS: kv,
  [P.sessionsBinding]: kv,
  [P.enabledVar]: "true",
  ENTIRE_ISSUER: P.issuer,
  ENTIRE_CLIENT_ID: P.clientId,
  STAGING_ASSERTION_KEY: assertionKey,
  STAGING_COOKIE_KEY: btoa(String.fromCharCode(...cookieKey)),
  ENTIRE_TOKEN: "owner-secret",
  ENTIRE_API_BASE_URL: "https://evil.example",
  ASSETS: { fetch: async () => new Response("static") },
  AI: ai,
})
const absorb = (res: Response) => {
  const header = res.headers.get("set-cookie")
  if (!header) return
  const [pair = ""] = header.split(";")
  const [name = "", value = ""] = pair.split("=")
  if (/Max-Age=0/.test(header)) jar.delete(name)
  else jar.set(name, value)
}
const cookieHeader = () => [...jar].map(([name, value]) => `${name}=${value}`).join("; ")
// jsdom cannot make a browser set Origin; exact-Origin denial is proven in worker/session-tickets.test.ts.
const toWorker = (path: string, method: string, cookie = cookieHeader()) => {
  const req = new Request(HOST + path, { method, headers: { cookie, origin: HOST } })
  workerCalls.push({ method, path: new URL(req.url).pathname, origin: req.headers.get("origin") })
  return worker.fetch(req, env() as never)
}

async function upstream(url: string, init?: RequestInit) {
  const query = new URL(url).searchParams
  if (url.endsWith("openid-configuration"))
    return Response.json({
      authorization_endpoint: P.issuer + "/authorize",
      token_endpoint: P.issuer + "/oauth/token",
      userinfo_endpoint: P.issuer + "/userinfo",
    })
  if (url.includes("/oauth/token"))
    return Response.json({ access_token: bearer(), refresh_token: "r", expires_in: 28800 })
  if (url.endsWith("/userinfo")) return Response.json({ preferred_username: "alice", sub: "alice" })
  if (url === P.issuer + "/api/v1/me") return Response.json({ global: { displayName: "Ada" } })
  if (url.includes("/api/auth/session/")) {
    const form = new URLSearchParams(String(init?.body))
    if (url.endsWith("/token")) tokenHandles.push(form.get("handle")!)
    return Response.json({
      access_token: bearer(),
      token_type: "Bearer",
      expires_in: 28800,
      ...(url.endsWith("/swap")
        ? { handle: "ents_predecessor" }
        : replacement
          ? { handle: replacement }
          : {}),
    })
  }
  if (url.includes("/api/v1/me/recap"))
    return Response.json({
      since: query.get("since"),
      until: query.get("until"),
      updated_at: "2026-12-04T00:00:00Z",
      summary: { me: { sessions: 2, checkpoints: 3, tokens: 4 }, repoCount: 1, activeDays: 1 },
      agents: null,
      daily: [],
    })
  if (url.includes("/api/v1/me/activity"))
    return Response.json({ stats: { continuity_hours: 2 }, hourly_contributions: [] })
  if (url.includes("/api/v1/me/sessions")) {
    sessionUrls.push(url)
    const prompt = (id: string) => `please refactor widget code ${id === "s1" ? SENTINEL : ""}`
    return Response.json({
      sessions: ["s1", "s2"].map((id) => ({
        sessionId: id,
        startedAt: "2026-03-01T10:00:00Z",
        prompt: prompt(id),
        repo: "private/repo",
      })),
    })
  }
  throw new Error("Unexpected fetch: " + url)
}

async function signIn() {
  const start = await toWorker("/auth/login", "GET", "")
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!
  const flow = start.headers.get("set-cookie")!.split(";")[0]!
  absorb(await toWorker(`/auth/callback?code=c&state=${state}&iss=${P.issuer}`, "GET", flow))
  expect(jar.has(SESSION)).toBe(true)
}
async function unsealTicket() {
  const jwt = jar.get(SESSION)!
  return (await jwtDecrypt(jwt, cookieKey, { keyManagementAlgorithms: ["dir"] })).payload.ticket
}
const spyConsole = () =>
  (["log", "warn", "error", "info", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  )
const wordsCalls = () => workerCalls.filter((call) => call.path === "/api/words")
const analyze = (name = "Analyze my words") => fireEvent.click(screen.getByRole("button", { name }))
const wordsCard = () => within(screen.getByRole("region", { name: "Words" }))

async function mount() {
  await signIn()
  workerCalls = []
  browserCalls = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
  await screen.findByRole("region", { name: "Skills" }, { timeout: 5000 })
}

afterEach(() => vi.restoreAllMocks())

beforeEach(async () => {
  const keys = await generateKeyPair("EdDSA", { extractable: true })
  assertionKey = await exportPKCS8(keys.privateKey)
  cookieKey = crypto.getRandomValues(new Uint8Array(32))
  store = new Map()
  jar = new Map()
  workerCalls = []
  replacement = undefined
  tokenHandles = []
  sessionUrls = []
  kv = {
    get: vi.fn(async (key: string) => JSON.parse(store.get(key) ?? "null")),
    put: vi.fn(async (key: string, value: string) => void store.set(key, value)),
    delete: vi.fn(),
  }
  ai = { run: vi.fn(async () => ({ response: JSON.stringify(ANSWER) })) }
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (!url.startsWith("/")) return upstream(url, init)
    browserCalls.push(url)
    const method = init?.method ?? "GET"
    const res = await toWorker(url, method)
    absorb(res)
    return res
  })
  return () => vi.unstubAllGlobals()
})

it("renders the ten cards in order and makes no Words request before the click", async () => {
  await mount()
  expect(screen.getAllByRole("region").map((card) => card.getAttribute("aria-label"))).toEqual([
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
  expect(browserCalls.length).toBeGreaterThan(0)
  expect(wordsCalls()).toHaveLength(0)
  expect(ai.run).not.toHaveBeenCalled()
})

it("analyzes through one same-origin POST, the pinned home API and a term-only AI input", async () => {
  const logs = spyConsole()
  await mount()
  analyze()
  expect(await wordsCard().findByText("refactor widget", {}, { timeout: 5000 })).toBeInTheDocument()
  expect(wordsCalls()).toEqual([{ method: "POST", path: "/api/words", origin: HOST }])
  expect(sessionUrls).toEqual([SESSIONS_URL])
  expect(wordsCard().getByText(ANSWER.observation)).toBeInTheDocument()
  expect(wordsCard().getByText(/2 uses · 2 sessions/)).toBeInTheDocument()
  const table = JSON.parse(ai.run.mock.calls[0]![1].messages[1].content)
  expect(table.length).toBeGreaterThan(0)
  for (const entry of table)
    expect(Object.keys(entry).sort()).toEqual(["count", "sessions", "term"])
  const sinks = [
    document.body.textContent,
    JSON.stringify([...store]),
    JSON.stringify(kv.put.mock.calls),
    JSON.stringify(ai.run.mock.calls),
    JSON.stringify(logs.map((spy) => spy.mock.calls)),
  ]
  for (const sink of sinks)
    for (const secret of [/sentinel/i, /private\/repo/]) expect(sink).not.toMatch(secret)
  expect(kv.put.mock.calls.some(([key]) => String(key).startsWith("words:"))).toBe(true)
})
it("shows measured frequencies without a model observation when the AI fails", async () => {
  ai.run.mockRejectedValue(new Error("down"))
  await mount()
  analyze()
  expect(
    await wordsCard().findByText(/Measured frequencies/, {}, { timeout: 5000 }),
  ).toBeInTheDocument()
  expect(wordsCard().queryByText(ANSWER.observation)).not.toBeInTheDocument()
  expect(wordsCard().getByText("refactor")).toBeInTheDocument()
  expect(wordsCalls()).toHaveLength(1)
})

it("alerts on an expired session and works again after signing back in", async () => {
  await mount()
  jar.set(SESSION, jar.get(SESSION) + "tampered")
  analyze()
  expect(await wordsCard().findByRole("alert", {}, { timeout: 5000 })).toHaveTextContent(
    "Request failed with 401",
  )
  expect(jar.has(SESSION)).toBe(false)
  expect(sessionUrls).toHaveLength(0)
  await signIn()
  analyze()
  expect(await wordsCard().findByText("refactor widget", {}, { timeout: 5000 })).toBeInTheDocument()
  expect(wordsCard().queryByRole("alert")).not.toBeInTheDocument()
  expect(wordsCalls()).toHaveLength(2)
})

it("stores the renewal cookie from the Words response and sends it on the next call", async () => {
  await mount()
  const before = jar.get(SESSION)
  replacement = "ents_successor"
  analyze()
  expect(await wordsCard().findByText("refactor widget", {}, { timeout: 5000 })).toBeInTheDocument()
  expect(jar.get(SESSION)).not.toBe(before)
  expect(await unsealTicket()).toBe("ents_successor")
  replacement = undefined
  analyze("Analyze my recent prompts")
  await waitFor(() => expect(wordsCalls()).toHaveLength(2), { timeout: 5000 })
  await waitFor(() => expect(tokenHandles.at(-1)).toBe("ents_successor"), {
    timeout: 5000,
  })
})
