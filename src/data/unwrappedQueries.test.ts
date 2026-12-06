import { afterEach, describe, expect, it, vi } from "vitest"

import { request } from "@/lib/api/client"

import {
  monthWindows,
  unwrappedActivityQueryOptions,
  unwrappedMonthQueryOptions,
  unwrappedWindowQueryOptions,
} from "./unwrappedQueries"

/** Any handle: these assert on key shape and read plumbing, not on whose year it is. */
const HANDLE = "someone"

// Every read goes through this one helper, against the Worker on this origin. There is no
// generated client here and no bearer token in the bundle: the Worker holds the credential.
vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()),
  request: vi.fn(),
}))

describe("monthWindows", () => {
  it("uses twelve half-open calendar months and the exclusive annual end", () => {
    const windows = monthWindows("2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z")
    expect(windows).toHaveLength(12)
    expect(windows[0]!.until).toBe("2026-02-01T00:00:00.000Z")
    expect(windows[11]!.until).toBe("2027-01-01T00:00:00.000Z")
    expect(unwrappedWindowQueryOptions(HANDLE, 2026).queryKey[0].until).toBe("2027-01-01T00:00:00Z")
  })

  it("splits a multi-month span into UTC calendar months", () => {
    const w = monthWindows("2026-04-11T00:00:00Z", "2026-11-10T23:59:59Z")
    expect(w).toHaveLength(8)
    expect(w[0]).toMatchObject({ label: "A", since: "2026-04-01T00:00:00.000Z" })
    expect(w[7].until).toBe("2026-12-01T00:00:00.000Z")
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
    const key = unwrappedWindowQueryOptions(HANDLE, 2026).queryKey[0]
    expect(new Date(key.since) < new Date(key.until)).toBe(true)
  })

  it("never sends a timezone, which this endpoint does not accept", () => {
    expect(unwrappedWindowQueryOptions(HANDLE, 2026).queryKey[0]).not.toHaveProperty("timezone")
  })
})

describe("unwrappedActivityQueryOptions", () => {
  it("keys on the timezone and timeframe it asks for", () => {
    const key = unwrappedActivityQueryOptions(HANDLE, "UTC").queryKey[0] as {
      _id: string
      timeframe: string
      timezone: string
    }
    expect(key._id).toBe("activity")
    expect(key.timeframe).toBe("last-6-months")
    expect(key.timezone).toBe("UTC")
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
    await expect(run(unwrappedActivityQueryOptions(HANDLE, "Mars/Olympus"))).resolves.toEqual({
      ok: false,
    })
  })

  it("resolves one month to not-ok without taking the other eleven with it", async () => {
    vi.mocked(request).mockRejectedValue(new Error("500"))
    await expect(run(unwrappedMonthQueryOptions(HANDLE, MONTH))).resolves.toEqual({ ok: false })
  })

  it("carries a month through when the read succeeds", async () => {
    const data = { summary: { me: {} } }
    vi.mocked(request).mockResolvedValue(data as never)
    await expect(run(unwrappedMonthQueryOptions(HANDLE, MONTH))).resolves.toEqual({
      ok: true,
      data,
    })
  })

  it("keeps a cached success when a background refetch fails", async () => {
    // A failed read here resolves rather than throws, so React Query treats it as fresh data.
    // Without this it would be written straight over figures already on screen and the persona
    // recomputed underneath the reader.
    const options = unwrappedMonthQueryOptions(HANDLE, MONTH)
    const data = { summary: { me: {} } }
    cached.set(JSON.stringify(options.queryKey), { ok: true, data })
    vi.mocked(request).mockRejectedValue(new Error("503"))
    await expect(run(options)).resolves.toEqual({ ok: true, data })
  })

  it("still reports not-ok when the first read fails with nothing cached", async () => {
    vi.mocked(request).mockRejectedValue(new Error("503"))
    await expect(run(unwrappedMonthQueryOptions(HANDLE, MONTH))).resolves.toEqual({ ok: false })
  })

  it("keeps optional entries off the cache key any other read would write", () => {
    expect(unwrappedMonthQueryOptions(HANDLE, MONTH).queryKey.at(-1)).toBe("unwrapped-optional")
  })
})

describe("unwrappedWindowQueryOptions failure", () => {
  it("is the one read still allowed to throw, so it is not wrapped", () => {
    // The window recap carries every figure on the deck. A deck without it has nothing to show,
    // so it stays unwrapped and the suspense boundary catches it.
    expect(unwrappedWindowQueryOptions(HANDLE, 2026).queryKey.at(-1)).not.toBe("unwrapped-optional")
  })
})
