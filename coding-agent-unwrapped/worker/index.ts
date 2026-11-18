/**
 * The deck's server side. Its only job is to hold the Entire token and spend it on a fixed
 * set of reads.
 *
 * The browser never sees the token. It calls same-origin `/api/...` paths, this Worker
 * attaches `Authorization: Bearer $ENTIRE_TOKEN` and forwards to the upstream host. That is
 * the whole reason the Worker exists: on entire.com the deck rode a session cookie, which a
 * page on workers.dev cannot be sent.
 *
 * Two deliberate limits:
 *
 * 1. `ROUTES` is an allowlist, and every query parameter is rebuilt here from scratch. A
 *    caller cannot choose the upstream path, add parameters, or widen a limit. Without that
 *    this would be an open proxy wearing someone's credentials.
 * 2. Only `/me/recap` and `/me/activity` are reachable at all. Trails and sessions live
 *    behind `requireAuth` (a browser session cookie) on a router mounted ahead of the bearer
 *    one, so a token gets 401 there no matter how it is presented. The deck treats both as
 *    optional reads and renders without them.
 */

const UPSTREAM = "https://entire.com"

/** Hard ceiling on `limit`, matching what the deck actually asks for. */
const MAX_LIMIT = 2000

export interface Env {
  /** CLI bearer token: `wrangler secret put ENTIRE_TOKEN`. Never sent to the browser. */
  ENTIRE_TOKEN?: string
  /** The handle that token belongs to. Public: the deck prints it on every card. */
  UNWRAPPED_HANDLE?: string
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}

/** Lower-cased, trimmed, no leading "@". The form a handle is compared in, never displayed in. */
export function normalizeHandle(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/^@+/, "").toLowerCase()
}

type Builder = (params: URLSearchParams) => string | null

/**
 * Each entry maps a public path to the upstream path plus the query it is allowed to carry.
 * Returning null rejects the request as a 400 rather than forwarding something half-formed.
 */
const ROUTES: Record<string, Builder> = {
  "/api/recap": (p) => {
    const since = isoOrNull(p.get("since"))
    const until = isoOrNull(p.get("until"))
    if (!since || !until) return null
    return `/api/v1/me/recap?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
  },
  "/api/activity": (p) => {
    const timezone = p.get("timezone")
    // Reject anything that is not plausibly an IANA zone before it reaches the upstream.
    if (!timezone || !/^[A-Za-z0-9+_\-/]{1,64}$/.test(timezone)) return null
    const timeframe = pickTimeframe(p.get("timeframe"))
    const limit = clampLimit(p.get("limit"))
    return (
      `/api/v1/me/activity?timeframe=${timeframe}` +
      `&timezone=${encodeURIComponent(timezone)}&limit=${limit}`
    )
  },
}

const TIMEFRAMES = new Set([
  "last-7-days",
  "last-30-days",
  "last-3-months",
  "last-6-months",
  "last-12-months",
])

function pickTimeframe(value: string | null): string {
  return value && TIMEFRAMES.has(value) ? value : "last-6-months"
}

function clampLimit(value: string | null): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return MAX_LIMIT
  return Math.min(Math.floor(n), MAX_LIMIT)
}

/** Echo the instant back in a canonical form, so only a real timestamp is ever forwarded. */
function isoOrNull(value: string | null): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request)
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405)

    // Who the deck is for. The Worker holds one token, so this is the one handle it can answer
    // for; everything else is a question it has no credential to ask.
    if (url.pathname === "/api/owner") {
      return json({ handle: env.UNWRAPPED_HANDLE ?? null }, 200)
    }

    const build = ROUTES[url.pathname]
    if (!build) return json({ error: "not_found" }, 404)

    const asked = normalizeHandle(url.searchParams.get("handle"))
    if (!asked) return json({ error: "bad_request", detail: "No handle given." }, 400)

    const owner = normalizeHandle(env.UNWRAPPED_HANDLE)
    if (!owner || asked !== owner) {
      /*
       * 501, not 404, and deliberately the same answer for every handle that is not the owner.
       *
       * The figures come from /api/v1/me/recap, which reports on whoever holds the credential
       * and takes no user parameter. There is no endpoint on entire.com today that returns a
       * recap for a named account: the one that would, GET /api/v1/public/accounts/{username}
       * /recap, is designed but unbuilt. So this is not "no such user", it is "this deck cannot
       * read anyone else's year", and saying 404 would claim knowledge it does not have.
       *
       * Answering identically whether or not the account exists also keeps this from being an
       * account-existence oracle, which a handle-keyed endpoint otherwise becomes for free.
       */
      return json(
        {
          error: "not_implemented",
          detail:
            "This deck can only read the account its own token belongs to. Reading somebody " +
            "else's year needs a public, handle-keyed endpoint that entire.com does not have yet.",
        },
        501,
      )
    }

    const token = env.ENTIRE_TOKEN
    if (!token) {
      return json(
        { error: "not_configured", detail: "Set ENTIRE_TOKEN: wrangler secret put ENTIRE_TOKEN" },
        503,
      )
    }

    const target = build(url.searchParams)
    if (!target) return json({ error: "bad_request" }, 400)

    let upstream: Response
    try {
      upstream = await fetch(`${UPSTREAM}${target}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      })
    } catch {
      return json({ error: "upstream_unreachable" }, 502)
    }

    if (!upstream.ok) {
      // Pass the status through so the deck can tell "expired token" from "no data", but never
      // the upstream body, which can name internals the deck has no reason to publish.
      const detail =
        upstream.status === 401
          ? "The Entire token is expired or was revoked. Re-run: wrangler secret put ENTIRE_TOKEN"
          : "Upstream read failed."
      return json({ error: "upstream_error", status: upstream.status, detail }, upstream.status)
    }

    // The year is over; these figures change at most once a day. A short edge cache keeps a
    // shared link from spending one upstream read per visitor.
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=300",
      },
    })
  },
}
