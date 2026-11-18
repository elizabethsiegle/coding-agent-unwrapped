import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { request } from "@/lib/api/client"

import {
  TRAILS_PAGE_SIZE,
  trailsMayBePartial,
  monthWindows,
  unwrappedActivityQueryOptions,
  unwrappedMonthQueryOptions,
  unwrappedTrailLikes,
  unwrappedTrailsQueryOptions,
  unwrappedUserSessionsQueryOptions,
  unwrappedWindowQueryOptions,
} from "./unwrappedQueries"

// Every read goes through this one helper, against the Worker on this origin. There is no
// generated client here and no bearer token in the bundle: the Worker holds the credential.
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  request: vi.fn(),
}))

describe("monthWindows", () => {
  it("splits a multi-month span into UTC calendar months", () => {
    const w = monthWindows("2026-04-11T00:00:00Z", "2026-11-10T23:59:59Z")
    expect(w).toHaveLength(8)
    expect(w[0]).toMatchObject({ label: "A", since: "2026-04-01T00:00:00.000Z" })
    expect(w[7].until).toBe("2026-11-30T23:59:59.999Z")
  })

  it("returns exactly one bucket for a span inside one month", () => {
    expect(monthWindows("2026-04-11T00:00:00Z", "2026-04-20T00:00:00Z")).toHaveLength(1)
  })

  it("returns no buckets when until precedes since", () => {
    expect(monthWindows("2026-05-01T00:00:00Z", "2026-04-01T00:00:00Z")).toEqual([])
  })
})

describe("unwrappedWindowQueryOptions", () => {
  it("always sends since and until together with since before until", () => {
    const key = unwrappedWindowQueryOptions(2026).queryKey[0]
    expect(new Date(key.since) < new Date(key.until)).toBe(true)
  })

  it("never sends a timezone, which this endpoint does not accept", () => {
    expect(unwrappedWindowQueryOptions(2026).queryKey[0]).not.toHaveProperty("timezone")
  })
})

describe("unwrappedActivityQueryOptions", () => {
  it("keys on the timezone and timeframe it asks for", () => {
    const key = unwrappedActivityQueryOptions("UTC").queryKey[0] as {
      _id: string
      timeframe: string
      timezone: string
    }
    expect(key._id).toBe("activity")
    expect(key.timeframe).toBe("last-6-months")
    expect(key.timezone).toBe("UTC")
  })
})

describe("unwrappedTrailLikes", () => {
  it("maps trail rows to the shape the trail derivations read", () => {
    const rows = [
      {
        id: "T1",
        number: 4,
        title: "ship it",
        phase: "planning",
        project: { reference: { forge: "gh", project: "acme" } },
      },
    ] as unknown as Parameters<typeof unwrappedTrailLikes>[0]
    expect(unwrappedTrailLikes(rows)).toEqual([
      { id: "T1", number: 4, title: "ship it", phase: "planning", url: "/gh/acme/-/trails/4" },
    ])
  })
})

describe("trailsMayBePartial", () => {
  const resp = (n: number, partial: string[] = []) =>
    ({ items: Array.from({ length: n }), partial }) as unknown as Parameters<
      typeof trailsMayBePartial
    >[0]
  it("flags a full page or a server partial marker", () => {
    expect(trailsMayBePartial(resp(TRAILS_PAGE_SIZE))).toBe(true)
    expect(trailsMayBePartial(resp(3, ["unresolved_caller_login"]))).toBe(true)
    expect(trailsMayBePartial(resp(3))).toBe(false)
  })
})

describe("optional reads", () => {
  // The reads the deck can do without. Each is one a real account can be refused: a time zone
  // /me/activity rejects, one month of twelve that times out. Under a single suspense boundary
  // a throw from any of them blanks the whole year, so every one has to resolve instead.
  //
  // A stand-in for the query cache, so a failed read can be shown to leave an earlier success
  // in place instead of writing not-ok over it.
  let cached = new Map<string, unknown>()
  const context = {
    signal: new AbortController().signal,
    client: { getQueryData: (key: readonly unknown[]) => cached.get(JSON.stringify(key)) },
  } as never
  const run = async (options: { queryFn?: unknown }) =>
    await (options.queryFn as (c: never) => Promise<{ ok: boolean }>)(context)

  const MONTH = { since: "2026-03-01T00:00:00Z", until: "2026-03-31T23:59:59Z" }

  afterEach(() => {
    vi.restoreAllMocks()
    cached = new Map()
  })

  it("resolves the hourly read to not-ok when the zone is rejected", async () => {
    vi.mocked(request).mockRejectedValue(new Error("400"))
    await expect(run(unwrappedActivityQueryOptions("Mars/Olympus"))).resolves.toEqual({
      ok: false,
    })
  })

  it("resolves one month to not-ok without taking the other eleven with it", async () => {
    vi.mocked(request).mockRejectedValue(new Error("500"))
    await expect(run(unwrappedMonthQueryOptions(MONTH))).resolves.toEqual({ ok: false })
  })

  it("carries a month through when the read succeeds", async () => {
    const data = { summary: { me: {} } }
    vi.mocked(request).mockResolvedValue(data as never)
    await expect(run(unwrappedMonthQueryOptions(MONTH))).resolves.toEqual({ ok: true, data })
  })

  it("keeps a cached success when a background refetch fails", async () => {
    // A failed read here resolves rather than throws, so React Query treats it as fresh data.
    // Without this it would be written straight over figures already on screen and the persona
    // recomputed underneath the reader.
    const options = unwrappedMonthQueryOptions(MONTH)
    const data = { summary: { me: {} } }
    cached.set(JSON.stringify(options.queryKey), { ok: true, data })
    vi.mocked(request).mockRejectedValue(new Error("503"))
    await expect(run(options)).resolves.toEqual({ ok: true, data })
  })

  it("still reports not-ok when the first read fails with nothing cached", async () => {
    vi.mocked(request).mockRejectedValue(new Error("503"))
    await expect(run(unwrappedMonthQueryOptions(MONTH))).resolves.toEqual({ ok: false })
  })

  it("keeps optional entries off the cache key any other read would write", () => {
    expect(unwrappedMonthQueryOptions(MONTH).queryKey.at(-1)).toBe("unwrapped-optional")
  })
})

describe("reads a token cannot make", () => {
  // /me/project-trails and the user-sessions endpoint are guarded by requireAuth on a router
  // mounted ahead of the bearer one, so a token is answered 401 there however it is presented.
  // Asking anyway would spend a round trip per visitor to learn what is already known.
  // The `request` mock is module-scoped, so it still carries the calls the optional-read tests
  // above made. These two assert that it is never reached at all, which only means anything
  // from a clean slate.
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => vi.restoreAllMocks())

  const run = async (options: { queryFn?: unknown }) => {
    const context = {
      signal: new AbortController().signal,
      client: { getQueryData: () => undefined },
    } as never
    return await (options.queryFn as (c: never) => Promise<{ ok: boolean }>)(context)
  }

  it("resolves the trail list to not-ok without issuing a request", async () => {
    vi.mocked(request).mockRejectedValue(new Error("should not be called"))
    await expect(run(unwrappedTrailsQueryOptions())).resolves.toEqual({ ok: false })
    expect(request).not.toHaveBeenCalled()
  })

  it("resolves the visibility read to not-ok without issuing a request", async () => {
    vi.mocked(request).mockRejectedValue(new Error("should not be called"))
    await expect(run(unwrappedUserSessionsQueryOptions())).resolves.toEqual({ ok: false })
    expect(request).not.toHaveBeenCalled()
  })
})

describe("unwrappedWindowQueryOptions failure", () => {
  it("is the one read still allowed to throw, so it is not wrapped", () => {
    // The window recap carries every figure on the deck. A deck without it has nothing to show,
    // so it stays unwrapped and the suspense boundary catches it.
    expect(unwrappedWindowQueryOptions(2026).queryKey.at(-1)).not.toBe("unwrapped-optional")
  })
})
