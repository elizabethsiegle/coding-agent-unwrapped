import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import worker, { normalizeHandle, type Env } from "./index"

const OWNER = "elizabethsiegle"

function env(overrides: Partial<Env> = {}): Env {
  return {
    ENTIRE_TOKEN: "test-token",
    UNWRAPPED_HANDLE: OWNER,
    ASSETS: { fetch: async () => new Response("<!doctype html>", { status: 200 }) },
    ...overrides,
  }
}

const YEAR = "since=2026-01-01T00:00:00Z&until=2026-12-31T23:59:59Z"

function get(path: string): Request {
  return new Request(`https://example.workers.dev${path}`)
}

let upstream: ReturnType<typeof vi.fn>

beforeEach(() => {
  upstream = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }))
  vi.stubGlobal("fetch", upstream)
})

afterEach(() => vi.unstubAllGlobals())

describe("the handle gate", () => {
  it("serves the owner's year", async () => {
    const res = await worker.fetch(get(`/api/recap?handle=${OWNER}&${YEAR}`), env())
    expect(res.status).toBe(200)
    expect(upstream).toHaveBeenCalledOnce()
  })

  it("accepts the owner's handle however it was typed", async () => {
    for (const typed of ["ElizabethSiegle", "@elizabethsiegle", "%20elizabethsiegle%20"]) {
      const res = await worker.fetch(get(`/api/recap?handle=${typed}&${YEAR}`), env())
      expect(res.status, typed).toBe(200)
    }
  })

  /**
   * The point of the whole gate. /me/recap reports on whoever holds the credential and takes no
   * user parameter, so a request for another handle must never reach it: the response would be
   * the owner's figures wearing a stranger's name.
   */
  it("never spends the token on a handle that is not the owner's", async () => {
    const res = await worker.fetch(get(`/api/recap?handle=someone-else&${YEAR}`), env())
    expect(res.status).toBe(501)
    expect(upstream).not.toHaveBeenCalled()
  })

  it("answers the same for every handle that is not the owner, existing or not", async () => {
    const a = await worker.fetch(get(`/api/recap?handle=torvalds&${YEAR}`), env())
    const b = await worker.fetch(get(`/api/recap?handle=zzzz-no-such-account&${YEAR}`), env())
    expect(a.status).toBe(b.status)
    expect(await a.json()).toEqual(await b.json())
  })

  it("refuses a read with no handle at all", async () => {
    const res = await worker.fetch(get(`/api/recap?${YEAR}`), env())
    expect(res.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it("gates the activity read the same way", async () => {
    const res = await worker.fetch(get("/api/activity?handle=someone-else&timezone=UTC"), env())
    expect(res.status).toBe(501)
    expect(upstream).not.toHaveBeenCalled()
  })

  it("refuses everything when no owner is configured", async () => {
    const res = await worker.fetch(
      get(`/api/recap?handle=${OWNER}&${YEAR}`),
      env({ UNWRAPPED_HANDLE: undefined }),
    )
    expect(res.status).toBe(501)
    expect(upstream).not.toHaveBeenCalled()
  })
})

describe("the upstream allowlist", () => {
  it("rebuilds the query rather than forwarding what it was given", async () => {
    await worker.fetch(
      get(`/api/activity?handle=${OWNER}&timezone=UTC&limit=999999&evil=1&timeframe=bogus`),
      env(),
    )
    const url = String(upstream.mock.calls[0]![0])
    expect(url).toContain("limit=2000")
    expect(url).toContain("timeframe=last-6-months")
    expect(url).not.toContain("evil")
    expect(url).not.toContain("999999")
    expect(url).not.toContain("bogus")
  })

  it("sends the credential upstream and never back to the caller", async () => {
    const res = await worker.fetch(get(`/api/recap?handle=${OWNER}&${YEAR}`), env())
    const sent = upstream.mock.calls[0]![1] as RequestInit
    expect((sent.headers as Record<string, string>).authorization).toBe("Bearer test-token")
    expect(JSON.stringify([...res.headers])).not.toMatch(/token|bearer/i)
    expect(await res.text()).not.toContain("test-token")
  })

  it("refuses a path that is not on the list", async () => {
    const res = await worker.fetch(get("/api/v1/me/commits"), env())
    expect(res.status).toBe(404)
    expect(upstream).not.toHaveBeenCalled()
  })

  it("refuses a method that is not GET", async () => {
    const res = await worker.fetch(
      new Request(`https://example.workers.dev/api/recap?handle=${OWNER}&${YEAR}`, {
        method: "POST",
      }),
      env(),
    )
    expect(res.status).toBe(405)
  })

  it("refuses a malformed timestamp before anything is forwarded", async () => {
    const res = await worker.fetch(get(`/api/recap?handle=${OWNER}&since=nope&until=nope`), env())
    expect(res.status).toBe(400)
    expect(upstream).not.toHaveBeenCalled()
  })

  it("names an expired token, which is the failure that needs a human", async () => {
    upstream.mockResolvedValue(new Response("nope", { status: 401 }))
    const res = await worker.fetch(get(`/api/recap?handle=${OWNER}&${YEAR}`), env())
    expect(res.status).toBe(401)
    expect(await res.text()).toMatch(/expired|revoked/i)
  })

  it("never passes an upstream error body through", async () => {
    upstream.mockResolvedValue(new Response("internal detail about a cell", { status: 500 }))
    const res = await worker.fetch(get(`/api/recap?handle=${OWNER}&${YEAR}`), env())
    expect(await res.text()).not.toContain("internal detail")
  })
})

describe("everything that is not the api", () => {
  it("hands the request to the built assets", async () => {
    const res = await worker.fetch(get("/elizabethsiegle"), env())
    expect(res.status).toBe(200)
    expect(await res.text()).toContain("<!doctype html>")
  })

  it("reports who this deck is for", async () => {
    const res = await worker.fetch(get("/api/owner"), env())
    expect(await res.json()).toEqual({ handle: OWNER })
  })
})

describe("normalizeHandle", () => {
  it("compares handles the way people type them", () => {
    expect(normalizeHandle(" @Elizabeth ")).toBe("elizabeth")
    expect(normalizeHandle(undefined)).toBe("")
  })
})
