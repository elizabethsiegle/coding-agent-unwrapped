import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SESSION_COOKIE, type Session } from "./auth"
import worker, { type Env } from "./index"

const ISSUER = "https://login.example"
const API = "https://aws-us-east-2.api.entire.io"
const CLIENT_ID = "client-abc"
const YEAR = "since=2026-01-01T00:00:00Z&until=2026-12-31T23:59:59Z"

const DISCOVERY = {
  authorization_endpoint: `${ISSUER}/authorize`,
  token_endpoint: `${ISSUER}/oauth/token`,
  userinfo_endpoint: `${ISSUER}/userinfo`,
}

/** A KV stand-in. Real enough for sessions: get/put/delete with JSON. */
function kv() {
  const store = new Map<string, string>()
  return {
    store,
    get: vi.fn(async (key: string, _type?: string) => {
      const raw = store.get(key)
      return raw === undefined ? null : JSON.parse(raw)
    }),
    put: vi.fn(async (key: string, value: string) => void store.set(key, value)),
    delete: vi.fn(async (key: string) => void store.delete(key)),
  }
}

let sessions: ReturnType<typeof kv>
let upstream: ReturnType<typeof vi.fn>

function env(overrides: Partial<Env> = {}): Env {
  return {
    SESSIONS: sessions as unknown as KVNamespace,
    ENTIRE_ISSUER: ISSUER,
    ENTIRE_CLIENT_ID: CLIENT_ID,
    ASSETS: { fetch: async () => new Response("<!doctype html>", { status: 200 }) },
    ...overrides,
  } as Env
}

function signedIn(session: Partial<Session> = {}): { id: string; cookie: string } {
  const id = "session-id-1"
  const full: Session = {
    accessToken: "visitor-token",
    refreshToken: "visitor-refresh",
    handle: "someone",
    expiresAt: Date.now() + 3_600_000,
    ...session,
  }
  sessions.store.set(`session:${id}`, JSON.stringify(full))
  return { id, cookie: `${SESSION_COOKIE}=${id}` }
}

function get(path: string, cookie?: string): Request {
  return new Request(`https://deck.example${path}`, {
    headers: cookie ? { cookie } : undefined,
  })
}

beforeEach(() => {
  sessions = kv()
  upstream = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = String(input)
    if (href.includes("openid-configuration")) {
      expect.soft(new Request(input, init).redirect).toBe("follow")
      return new Response(JSON.stringify(DISCOVERY), { status: 200 })
    }
    // The client preflight: a login server that knows the client answers with a redirect
    // towards its own login page, which is what the Worker reads as "this client is real".
    if (href.startsWith(`${ISSUER}/authorize`)) {
      return new Response(null, { status: 302, headers: { location: `${ISSUER}/login` } })
    }
    if (href.includes("/userinfo")) {
      expect.soft(new Request(input, init).redirect).toBe("follow")
      return new Response(JSON.stringify({ preferred_username: "someone" }), { status: 200 })
    }
    if (href.includes("/oauth/token")) {
      expect.soft(new Request(input, init).redirect).toBe("follow")
      return new Response(
        JSON.stringify({ access_token: "fresh", refresh_token: "r2", expires_in: 3600 }),
        { status: 200 },
      )
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  })
  vi.stubGlobal("fetch", upstream)
})

afterEach(() => vi.unstubAllGlobals())

/** Data reads only: the discovery, userinfo and token calls do not go to the regional API. */
function entireCalls() {
  return upstream.mock.calls.filter(([input]) => String(input).startsWith(API))
}

describe("reads are gated on being signed in", () => {
  it("serves the signed-in visitor's own year", async () => {
    const { cookie } = signedIn()
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(res.status).toBe(200)
    expect(entireCalls()).toHaveLength(1)
  })

  /**
   * The whole point of the sign-in. /me/recap reports on whoever holds the credential, so a
   * read made without one would either fail or, far worse, answer with somebody else's year.
   */
  it("spends no credential at all when nobody is signed in", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env())
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: "not_signed_in" })
    expect(entireCalls()).toHaveLength(0)
  })

  it("sends the visitor's own token upstream, never a shared one", async () => {
    const { cookie } = signedIn({ accessToken: "token-for-someone" })
    await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    const init = entireCalls()[0]![1] as RequestInit
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer token-for-someone")
  })

  it("never returns a visitor's token to the browser", async () => {
    const { cookie } = signedIn({ accessToken: "token-for-someone" })
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(await res.text()).not.toContain("token-for-someone")
    expect(JSON.stringify([...res.headers])).not.toContain("token-for-someone")
  })

  /** One visitor's private figures must never be served to the next from a shared cache. */
  it("marks a visitor's figures as uncacheable by anything shared", async () => {
    const { cookie } = signedIn()
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(res.headers.get("cache-control")).toBe("private, no-store")
  })

  it("asks the visitor to sign in again when the session cannot be refreshed", async () => {
    const { cookie } = signedIn({ expiresAt: Date.now() - 1000, refreshToken: undefined })
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ error: "session_expired" })
    expect(entireCalls()).toHaveLength(0)
  })

  it("refreshes an aged-out access token and reads with the new one", async () => {
    const { cookie, id } = signedIn({ expiresAt: Date.now() - 1000 })
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(res.status).toBe(200)
    const init = entireCalls()[0]![1] as RequestInit
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer fresh")
    // The refreshed token is kept, so the next read does not refresh again.
    expect(JSON.parse(sessions.store.get(`session:${id}`)!).accessToken).toBe("fresh")
  })

  it("ignores a session cookie that names nothing", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, `${SESSION_COOKIE}=made-up`), env())
    expect(res.status).toBe(401)
    expect(entireCalls()).toHaveLength(0)
  })
})

describe("the upstream allowlist", () => {
  it("rebuilds the query rather than forwarding what it was given", async () => {
    const { cookie } = signedIn()
    await worker.fetch(
      get("/api/activity?timezone=UTC&limit=999999&evil=1&timeframe=bogus", cookie),
      env(),
    )
    const url = String(entireCalls()[0]![0])
    expect(url).toContain("limit=2000")
    expect(url).toContain("timeframe=last-6-months")
    expect(url).not.toContain("evil")
    expect(url).not.toContain("999999")
    expect(url).not.toContain("bogus")
  })

  it("refuses a path that is not on the list", async () => {
    const { cookie } = signedIn()
    const res = await worker.fetch(get("/api/v1/me/commits", cookie), env())
    expect(res.status).toBe(404)
    expect(entireCalls()).toHaveLength(0)
  })

  it("refuses a method that is not GET", async () => {
    const { cookie } = signedIn()
    const res = await worker.fetch(
      new Request(`https://deck.example/api/recap?${YEAR}`, {
        method: "POST",
        headers: { cookie },
      }),
      env(),
    )
    expect(res.status).toBe(405)
  })

  it("refuses a malformed timestamp before anything is forwarded", async () => {
    const { cookie } = signedIn()
    const res = await worker.fetch(get("/api/recap?since=nope&until=nope", cookie), env())
    expect(res.status).toBe(400)
    expect(entireCalls()).toHaveLength(0)
  })

  it("never passes an upstream error body through", async () => {
    const { cookie } = signedIn()
    upstream.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).startsWith(API)
        ? new Response("internal detail about a cell", { status: 500 })
        : new Response(JSON.stringify(DISCOVERY), { status: 200 }),
    )
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env())
    expect(await res.text()).not.toContain("internal detail")
  })
})

describe("signing in", () => {
  it("sends the visitor to the login server with PKCE", async () => {
    const res = await worker.fetch(get("/auth/login"), env())
    expect(res.status).toBe(302)
    const to = new URL(res.headers.get("location")!)
    expect(to.origin + to.pathname).toBe(`${ISSUER}/authorize`)
    expect(to.searchParams.get("client_id")).toBe(CLIENT_ID)
    expect(to.searchParams.get("response_type")).toBe("code")
    expect(to.searchParams.get("code_challenge_method")).toBe("S256")
    expect(to.searchParams.get("code_challenge")).toBeTruthy()
    expect(to.searchParams.get("redirect_uri")).toBe("https://deck.example/auth/callback")
    // The verifier is the secret half of PKCE and stays on the server.
    expect(to.searchParams.get("code_verifier")).toBeNull()
  })

  it("asks only for what it reads", async () => {
    const res = await worker.fetch(get("/auth/login"), env())
    const scope = new URL(res.headers.get("location")!).searchParams.get("scope")!.split(" ")
    expect(scope).toContain("openid")
    expect(scope).toContain("offline_access")
    // This deck reads two aggregate endpoints. It has no business holding either of these.
    expect(scope).not.toContain("entire:repo-access")
    expect(scope).not.toContain("entire:ops-access")
  })

  it("completes the exchange and leaves the browser only an opaque id", async () => {
    const start = await worker.fetch(get("/auth/login"), env())
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!

    const res = await worker.fetch(get(`/auth/callback?code=abc&state=${state}`), env())
    expect(res.status).toBe(302)
    const cookie = res.headers.get("set-cookie")!
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Secure")
    expect(cookie).toContain("SameSite=Lax")
    expect(cookie).not.toContain("fresh")

    const stored = [...sessions.store.entries()].find(([k]) => k.startsWith("session:"))!
    expect(JSON.parse(stored[1])).toMatchObject({ accessToken: "fresh", handle: "someone" })
  })

  /**
   * `state` is single use. A replayed callback must not mint a second session: without that,
   * a crafted callback can sign somebody into an account that is not theirs.
   */
  it("refuses a replayed callback", async () => {
    const start = await worker.fetch(get("/auth/login"), env())
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!
    await worker.fetch(get(`/auth/callback?code=abc&state=${state}`), env())

    const replay = await worker.fetch(get(`/auth/callback?code=abc&state=${state}`), env())
    expect(replay.headers.get("location")).toContain("error=expired")
    expect(replay.headers.get("set-cookie")).toBeNull()
  })

  it("refuses a callback with a state it never issued", async () => {
    const res = await worker.fetch(get("/auth/callback?code=abc&state=invented"), env())
    expect(res.headers.get("location")).toContain("error=expired")
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("sends the visitor home when they decline at the login server", async () => {
    const res = await worker.fetch(get("/auth/callback?error=access_denied"), env())
    expect(res.headers.get("location")).toContain("error=access_denied")
  })

  it("keeps a post-login redirect on this origin", async () => {
    const start = await worker.fetch(get("/auth/login?next=https://evil.example/steal"), env())
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!
    const res = await worker.fetch(get(`/auth/callback?code=abc&state=${state}`), env())
    expect(res.headers.get("location")).toBe("https://deck.example/")
  })

  it("forgets the session on the way out", async () => {
    const { cookie, id } = signedIn()
    const res = await worker.fetch(get("/auth/logout", cookie), env())
    expect(sessions.store.has(`session:${id}`)).toBe(false)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  })
})

describe("before an OAuth client is registered", () => {
  const unset = () => env({ ENTIRE_CLIENT_ID: "" })

  it("says sign-in is unavailable rather than failing obscurely", async () => {
    const res = await worker.fetch(get("/auth/login"), unset())
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: "not_configured" })
  })

  it("tells the landing page that signing in is not an option yet", async () => {
    const res = await worker.fetch(get("/api/me"), unset())
    expect(await res.json()).toEqual({ handle: null, signInAvailable: false, mode: null })
  })

  it("still lets the page itself load", async () => {
    const res = await worker.fetch(get("/"), unset())
    expect(res.status).toBe(200)
  })
})

describe("who is signed in", () => {
  it("names the visitor when there is a session", async () => {
    const { cookie } = signedIn({ handle: "ada" })
    const res = await worker.fetch(get("/api/me", cookie), env())
    expect(await res.json()).toMatchObject({
      handle: "ada",
      signInAvailable: true,
      mode: "visitor",
    })
  })

  it("names nobody when there is not", async () => {
    const res = await worker.fetch(get("/api/me"), env())
    expect(await res.json()).toEqual({ handle: null, signInAvailable: true, mode: null })
  })

  it("never puts the tokens themselves in the answer", async () => {
    const { cookie } = signedIn({ handle: "ada", accessToken: "visitor-token" })
    const body = await (await worker.fetch(get("/api/me", cookie), env())).text()
    expect(body).not.toContain("visitor-token")
    expect(body).not.toContain("visitor-refresh")
  })
})

describe("everything that is not the api", () => {
  it("hands the request to the built assets", async () => {
    const res = await worker.fetch(get("/"), env())
    expect(await res.text()).toContain("<!doctype html>")
  })
})

describe("the owner token, when nobody has signed in", () => {
  const owned = { ENTIRE_TOKEN: "owner-token" }

  it("reads with the owner's token so the deck works before any client is registered", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env(owned))
    expect(res.status).toBe(200)
    expect(entireCalls()).toHaveLength(1)
    expect(entireCalls()[0]![1].headers.authorization).toBe("Bearer owner-token")
  })

  it("never hands the owner's token to the browser", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env(owned))
    const body = await res.text()
    expect(body).not.toContain("owner-token")
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("keeps a signed-in visitor on their own year rather than the owner's", async () => {
    const { cookie } = signedIn({ accessToken: "visitor-token" })
    await worker.fetch(get(`/api/recap?${YEAR}`, cookie), env(owned))
    expect(entireCalls()[0]![1].headers.authorization).toBe("Bearer visitor-token")
  })

  it("names the owner from the login server, not from configuration", async () => {
    const res = await worker.fetch(get("/api/me"), env(owned))
    expect(await res.json()).toEqual({
      handle: "someone",
      signInAvailable: true,
      mode: "owner",
    })
  })

  it("resolves that name once and caches it, rather than per request", async () => {
    await worker.fetch(get("/api/me"), env(owned))
    await worker.fetch(get("/api/me"), env(owned))
    const userinfo = upstream.mock.calls.filter(([input]) => String(input).includes("/userinfo"))
    expect(userinfo).toHaveLength(1)
  })

  it("does not read back a previous owner's name after the token is swapped", async () => {
    await worker.fetch(get("/api/me"), env(owned))
    upstream.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes("/userinfo")
        ? new Response(JSON.stringify({ preferred_username: "grace" }), { status: 200 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    const res = await worker.fetch(get("/api/me"), env({ ENTIRE_TOKEN: "a-different-token" }))
    expect(((await res.json()) as { handle: string }).handle).toBe("grace")
  })

  it("still offers sign-in, so a visitor is never stuck on somebody else's year", async () => {
    const res = await worker.fetch(get("/api/me"), env(owned))
    expect(((await res.json()) as { signInAvailable: boolean }).signInAvailable).toBe(true)
  })

  it("says it cannot read at all when there is neither a client nor a token", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env({ ENTIRE_CLIENT_ID: undefined }))
    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: string }).error).toBe("not_configured")
  })
})

describe("the endpoints the regional API adds", () => {
  it("reads sessions with the limit the spec actually allows", async () => {
    const { cookie } = signedIn()
    await worker.fetch(get("/api/sessions?limit=5000", cookie), env())
    const url = String(entireCalls()[0]![0])
    expect(url).toContain("/api/v1/me/sessions")
    // The API declares maximum 1000 and answers 422 above it, so 5000 must never go out.
    expect(url).toContain("limit=1000")
    expect(url).not.toContain("5000")
  })

  it("reads trails, which the BFF would have refused this credential", async () => {
    const { cookie } = signedIn()
    await worker.fetch(get("/api/trails?per_page=9999", cookie), env())
    const url = String(entireCalls()[0]![0])
    expect(url).toContain("/api/v1/me/project-trails")
    expect(url).toContain("per_page=100")
  })

  it("never forwards a timeframe the API does not declare", async () => {
    const { cookie } = signedIn()
    await worker.fetch(get("/api/activity?timezone=UTC&timeframe=last-12-months", cookie), env())
    const url = String(entireCalls()[0]![0])
    expect(url).toContain("timeframe=last-6-months")
    expect(url).not.toContain("last-12-months")
  })
})

/**
 * The two reads that are not aggregates. A session row names its repository and carries the
 * prompt that started it; a trail row carries its title. In owner mode the deck spends one
 * person's token on behalf of everybody who opens the link, so these must not be served there.
 */
describe("the reads that are personal", () => {
  const owned = { ENTIRE_TOKEN: "owner-token" }

  it("will not read sessions with a token that is being shared with every visitor", async () => {
    const res = await worker.fetch(get("/api/sessions"), env(owned))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ error: "visitor_only" })
    expect(entireCalls()).toHaveLength(0)
  })

  it("will not read trails in owner mode either", async () => {
    const res = await worker.fetch(get("/api/trails"), env(owned))
    expect(res.status).toBe(403)
    expect(entireCalls()).toHaveLength(0)
  })

  it("still serves the aggregate reads in owner mode, which is what the cards draw on", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env(owned))
    expect(res.status).toBe(200)
    expect(String(entireCalls()[0]![0])).toContain("/api/v1/me/recap")
  })

  it("serves both to a visitor reading their own rows", async () => {
    const { cookie } = signedIn()
    expect((await worker.fetch(get("/api/sessions", cookie), env(owned))).status).toBe(200)
    expect((await worker.fetch(get("/api/trails", cookie), env(owned))).status).toBe(200)
  })
})

describe("signing in by pasting a token from the CLI", () => {
  /**
   * A token shaped like the real thing, because `expiryOf` reads the `exp` out of it to decide
   * how long the session lives. An Entire token is a JWT: three dot-separated parts beginning
   * "eyJ". A fixture that is not one sends every paste down the fallback branch, which is how
   * the JWT path went untested while every test passed.
   */
  function jwt(claims: Record<string, unknown>): string {
    const part = (value: unknown) =>
      btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
    return `${part({ alg: "RS256", typ: "JWT" })}.${part(claims)}.${"s".repeat(43)}`
  }

  /** A token the stubbed login server will vouch for. Expires in an hour, as a real one does. */
  const TOKEN = jwt({ sub: "01ABC", exp: Math.floor(Date.now() / 1000) + 3600 })

  function post(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request("https://deck.example/auth/token", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://deck.example", ...headers },
      body: JSON.stringify(body),
    })
  }

  it("takes a token the login server vouches for and starts a session", async () => {
    const res = await worker.fetch(post({ token: TOKEN }), env())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ handle: "someone" })

    const cookie = res.headers.get("set-cookie") ?? ""
    expect(cookie).toContain("HttpOnly")
    expect(cookie).toContain("Secure")
    expect(cookie).toContain("SameSite=Lax")
  })

  it("never puts the pasted token in the reply or the cookie", async () => {
    const res = await worker.fetch(post({ token: TOKEN }), env())
    expect(await res.text()).not.toContain(TOKEN)
    expect(res.headers.get("set-cookie")).not.toContain(TOKEN)
  })

  it("keeps the token server side and spends it on that visitor's reads", async () => {
    const res = await worker.fetch(post({ token: TOKEN }), env())
    const id = /uw_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1]
    expect(id).toBeTruthy()

    const read = await worker.fetch(get(`/api/recap?${YEAR}`, `${SESSION_COOKIE}=${id}`), env())
    expect(read.status).toBe(200)
    expect(entireCalls()[0]![1].headers.authorization).toBe(`Bearer ${TOKEN}`)
  })

  it("refuses a token the login server will not answer for", async () => {
    upstream.mockImplementation(async (input: RequestInfo | URL) =>
      String(input).includes("/userinfo")
        ? new Response("no", { status: 401 })
        : new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    const res = await worker.fetch(post({ token: TOKEN }), env())
    expect(res.status).toBe(401)
    expect(((await res.json()) as { error: string }).error).toBe("token_rejected")
  })

  it("refuses a paste that is plainly not a token, without asking Entire", async () => {
    const res = await worker.fetch(
      post({ token: "$ entire auth token\neyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJhIn0.sig" }),
      env(),
    )
    expect(res.status).toBe(400)
    const userinfo = upstream.mock.calls.filter(([i]) => String(i).includes("/userinfo"))
    expect(userinfo).toHaveLength(0)
  })

  it("refuses a short paste rather than forwarding a fragment", async () => {
    const res = await worker.fetch(post({ token: "eyJhbGciOi" }), env())
    expect(res.status).toBe(400)
  })

  it("refuses a cross-origin post, so nobody can be logged into someone else's account", async () => {
    const res = await worker.fetch(
      post({ token: TOKEN }, { origin: "https://evil.example" }),
      env(),
    )
    expect(res.status).toBe(403)
    expect(res.headers.get("set-cookie")).toBeNull()
  })

  it("refuses a GET, which would put a credential in the URL", async () => {
    const res = await worker.fetch(get("/auth/token"), env())
    expect(res.status).toBe(405)
  })

  /**
   * A pasted token carries no refresh token, so the session must die when the credential does
   * rather than outlive it in KV for a fortnight and then fail upstream with nothing to say.
   */
  it("ends the session when the token's own exp says it does", async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 600
    const res = await worker.fetch(post({ token: jwt({ exp: expiresAt }) }), env())
    const id = /uw_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1]
    const stored = JSON.parse(sessions.store.get(`session:${id}`)!) as {
      expiresAt: number
      source: string
    }
    expect(stored.source).toBe("paste")
    expect(stored.expiresAt).toBe(expiresAt * 1000)
  })

  it("falls back to the session cap when the token carries no usable exp", async () => {
    const res = await worker.fetch(post({ token: jwt({ sub: "no-exp-here" }) }), env())
    const id = /uw_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1]
    const stored = JSON.parse(sessions.store.get(`session:${id}`)!) as { expiresAt: number }
    // Fourteen days, not ten minutes: a token that will not say when it expires must not be
    // treated as already expired.
    expect(stored.expiresAt).toBeGreaterThan(Date.now() + 13 * 24 * 60 * 60 * 1000)
  })

  it("works with no OAuth client registered, because that is the whole point", async () => {
    const res = await worker.fetch(post({ token: TOKEN }), env({ ENTIRE_CLIENT_ID: undefined }))
    expect(res.status).toBe(200)
  })

  it("lets a pasted session read on a deck with no client and no owner token", async () => {
    const bare = { ENTIRE_CLIENT_ID: undefined, ENTIRE_TOKEN: undefined }
    const res = await worker.fetch(post({ token: TOKEN }), env(bare))
    const id = /uw_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1]
    const read = await worker.fetch(get(`/api/recap?${YEAR}`, `${SESSION_COOKIE}=${id}`), env(bare))
    expect(read.status).toBe(200)
  })

  it("tells an expired paste to run the command again, not to sign in again", async () => {
    sessions.store.set(
      "session:stale",
      JSON.stringify({
        accessToken: TOKEN,
        handle: "someone",
        expiresAt: Date.now() - 1000,
        source: "paste",
      }),
    )
    const res = await worker.fetch(get(`/api/recap?${YEAR}`, `${SESSION_COOKIE}=stale`), env())
    expect(res.status).toBe(401)
    expect(((await res.json()) as { detail: string }).detail).toContain("Run the command again")
  })

  it("honours the expiry a JWT claims, rather than outliving the credential", async () => {
    // A JWT whose exp is two minutes out: the session must not be kept for the full fortnight.
    const exp = Math.floor(Date.now() / 1000) + 120
    const jwt = `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ exp }))}.sig`.replace(/=/g, "")
    const res = await worker.fetch(post({ token: jwt }), env())
    expect(res.status).toBe(200)
    const stored = JSON.parse([...sessions.store.values()].at(-1)!) as { expiresAt: number }
    expect(stored.expiresAt).toBeLessThan(Date.now() + 10 * 60_000)
  })
})

describe("when the login server does not know this client", () => {
  /** What the real server answers for an unregistered client id: 400, text/plain, one line. */
  function unknownClient() {
    upstream.mockImplementation(async (input: RequestInfo | URL) => {
      const href = String(input)
      if (href.includes("openid-configuration")) {
        return new Response(JSON.stringify(DISCOVERY), { status: 200 })
      }
      if (href.startsWith(`${ISSUER}/authorize`)) {
        return new Response("unable to retrieve client by id", { status: 400 })
      }
      if (href.includes("/userinfo")) {
        return new Response(JSON.stringify({ preferred_username: "someone" }), { status: 200 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
  }

  it("does not offer a sign-in that would dead-end on the login server", async () => {
    unknownClient()
    const res = await worker.fetch(get("/api/me"), env())
    expect(await res.json()).toMatchObject({ signInAvailable: false })
  })

  it("passes the login server's own reason back, because that is what shortens the fix", async () => {
    unknownClient()
    const res = await worker.fetch(get("/api/me"), env())
    expect(((await res.json()) as { signInProblem: string }).signInProblem).toBe(
      "unable to retrieve client by id",
    )
  })

  it("sends a direct hit on /auth/login home with a reason, not off to a 400", async () => {
    unknownClient()
    const res = await worker.fetch(get("/auth/login"), env())
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe("https://deck.example/?error=client_unknown")
  })

  it("asks the login server once and remembers the answer", async () => {
    unknownClient()
    await worker.fetch(get("/api/me"), env())
    await worker.fetch(get("/api/me"), env())
    const probes = upstream.mock.calls.filter(([i]) => String(i).startsWith(`${ISSUER}/authorize`))
    expect(probes).toHaveLength(1)
  })

  it("never follows the probe's redirect, so no sign-in is started by asking", async () => {
    await worker.fetch(get("/api/me"), env())
    const probe = upstream.mock.calls.find(([i]) => String(i).startsWith(`${ISSUER}/authorize`))
    expect(probe![1].redirect).toBe("manual")
  })

  it("keeps offering sign-in when the probe itself fails, rather than hiding a working one", async () => {
    upstream.mockImplementation(async (input: RequestInfo | URL) => {
      const href = String(input)
      if (href.includes("openid-configuration")) {
        return new Response(JSON.stringify(DISCOVERY), { status: 200 })
      }
      if (href.startsWith(`${ISSUER}/authorize`)) throw new Error("network is down")
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    const res = await worker.fetch(get("/api/me"), env())
    expect(await res.json()).toMatchObject({ signInAvailable: true })
  })

  it("does not render the login server's page when it answers with one", async () => {
    upstream.mockImplementation(async (input: RequestInfo | URL) => {
      const href = String(input)
      if (href.includes("openid-configuration")) {
        return new Response(JSON.stringify(DISCOVERY), { status: 200 })
      }
      if (href.startsWith(`${ISSUER}/authorize`)) {
        return new Response("<html>" + "x".repeat(500) + "</html>", { status: 400 })
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    })
    const res = await worker.fetch(get("/api/me"), env())
    const { signInProblem } = (await res.json()) as { signInProblem: string }
    expect(signInProblem).toBe("Refused with 400.")
    expect(signInProblem).not.toContain("<html>")
  })
})

describe("personal word analysis", () => {
  function postWords(cookie: string, origin = "https://deck.example") {
    return new Request("https://deck.example/api/words", {
      method: "POST",
      headers: { cookie, origin },
    })
  }

  const prompts = [
    {
      sessionId: "a",
      startedAt: "2026-09-11",
      prompt: "Please commit and push. See private@example.com and https://private.test.",
    },
    { sessionId: "b", startedAt: "2026-10-12", prompt: "Commit and push. One privateword." },
    { sessionId: "b", startedAt: "2026-10-12", prompt: "Commit and push." },
    { sessionId: "sub", startedAt: "2026-10-12", prompt: "Commit and push.", kind: "subagent" },
    { sessionId: "old", startedAt: "2025-10-12", prompt: "Commit and push." },
  ]
  function servePrompts() {
    upstream.mockImplementation(async () => Response.json({ sessions: prompts }))
  }

  it("protects the model and personal rows from owner and cross-origin requests", async () => {
    const run = vi.fn()
    const bindings = env({ ENTIRE_TOKEN: "owner", AI: { run } as unknown as Ai })
    expect((await worker.fetch(postWords(""), bindings)).status).toBe(403)
    expect(
      (await worker.fetch(postWords(signedIn().cookie, "https://other.example"), bindings)).status,
    ).toBe(403)
    expect(run).not.toHaveBeenCalled()
    expect(entireCalls()).toHaveLength(0)
  })

  it("sends aggregate terms, validates selections and isolates cached results by visitor", async () => {
    servePrompts()
    const run = vi.fn(async () => ({
      response: JSON.stringify({
        terms: ["commit and push", "invented", "commit and push"],
        observation: "You pair two instructions in one request.",
      }),
    }))
    const bindings = env({ AI: { run } as unknown as Ai })
    const request = () => postWords(signedIn().cookie)
    const result = await worker.fetch(request(), bindings)
    expect(result.headers.get("cache-control")).toContain("no-store")
    expect(await result.json()).toMatchObject({
      sessions: 2,
      turns: 0,
      excerpts: 2,
      since: "2026-09-11",
      until: "2026-10-12",
      words: [{ term: "commit and push", count: 2, sessions: 2 }],
      model: expect.stringContaining("llama"),
    })
    const payload = JSON.stringify(run.mock.calls[0])
    expect(payload).toContain("commit and push")
    expect(payload).not.toMatch(
      /privateword|private@example|private.test|visitor-token|Please commit/,
    )
    expect((await worker.fetch(request(), bindings)).status).toBe(200)
    expect(run).toHaveBeenCalledTimes(1)
    await worker.fetch(postWords(signedIn({ accessToken: "other-token" }).cookie), bindings)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it("retains counted terms when inference fails and retries on a later request", async () => {
    servePrompts()
    const run = vi.fn().mockRejectedValue(new Error("Unavailable"))
    const bindings = env({ AI: { run } as unknown as Ai })
    const { cookie } = signedIn()
    for (let i = 0; i < 2; i++) {
      const result = await worker.fetch(postWords(cookie), bindings)
      expect(await result.json()).toMatchObject({
        words: expect.arrayContaining([{ term: "commit and push", count: 2, sessions: 2 }]),
        observation: null,
        model: null,
      })
    }
    expect(run).toHaveBeenCalledTimes(2)
  })

  it("skips inference when the available sample has no repeating terms", async () => {
    upstream.mockImplementation(async () =>
      Response.json({
        sessions: [{ sessionId: "a", startedAt: "2026-10-15", prompt: "Rename dashboard." }],
      }),
    )
    const run = vi.fn()
    const result = await worker.fetch(
      postWords(signedIn().cookie),
      env({ AI: { run } as unknown as Ai }),
    )
    expect(await result.json()).toMatchObject({ sessions: 1, words: [], model: null })
    expect(run).not.toHaveBeenCalled()
  })
})
