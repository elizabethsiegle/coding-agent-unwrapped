/**
 * The deck's server side.
 *
 * It reads the regional Entire API (`aws-us-east-2.api.entire.io`) rather than the BFF at
 * entire.com. That matters: the BFF puts `/me/sessions` and `/me/project-trails` behind a
 * session cookie, so a bearer token cannot reach them, while the regional API serves all of
 * `/me/recap`, `/me/activity`, `/me/sessions` and `/me/project-trails` to a bearer token.
 *
 * There are two ways the Worker can be holding a credential, and it prefers them in this order:
 *
 *  1. A signed-in visitor (worker/auth.ts). Their tokens live in KV, the browser only ever
 *     holds an opaque session id, and the deck shows them their own year. This is the mode
 *     that makes the deck work for anybody, and it needs ENTIRE_CLIENT_ID.
 *  2. ENTIRE_TOKEN, the owner's own token, as a single-user fallback. Everybody who opens the
 *     site then sees the token holder's year, because `/me/...` reports on whoever holds the
 *     credential. Useful before an OAuth client exists. Read the warning on `ownerHandle`.
 *
 * `ROUTES` is an allowlist and every query parameter is rebuilt here from scratch, so a caller
 * cannot choose the upstream path, add parameters, or widen a limit. Without that this would be
 * an open proxy wearing whichever credential is handy.
 */

import { UNWRAPPED_YEAR } from "../src/data/unwrappedYear"
import type { WordAnalysis } from "../src/data/wordAnalysis"
import { analyzeWords, sessionExcerpts, WORD_MODEL } from "./wordAnalysis"
import {
  accessTokenFor,
  checkClient,
  completeLogin,
  isConfigured,
  issuerOf,
  loadSession,
  loginWithToken,
  logout,
  startLogin,
  type AuthEnv,
} from "./auth"

/** The regional API. `/me/...` is served to a bearer token here; the BFF gates most of it. */
const DEFAULT_UPSTREAM = "https://aws-us-east-2.api.entire.io"

/** Hard ceiling on `limit` for routes the spec does not cap. */
const MAX_LIMIT = 2000

/** `/me/recap` and `/me/sessions` declare `maximum: 1000`; past it the API answers 422. */
const MAX_PAGE = 1000

export interface Env extends AuthEnv {
  AI?: WorkerBindings["AI"]
  ASSETS: { fetch: (request: Request) => Promise<Response> }
  /** Owner's Entire token. Set it and the deck serves that one person's year to every visitor. */
  ENTIRE_TOKEN?: string
  ENTIRE_API_BASE_URL?: string
}

type Builder = (params: URLSearchParams) => string | null

/**
 * Each entry maps a public path to the upstream path plus the query it is allowed to carry.
 * Returning null rejects the request as a 400 rather than forwarding something half-formed.
 *
 * No entry takes a user: these read `/me/...`, and the "me" is whoever's credential is in play.
 */
const ROUTES: Record<string, Builder> = {
  // `since`/`until` genuinely widen this one, up to about a year, which is the only way to get
  // a full calendar year out of the API: every `timeframe` preset stops at six months.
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
    const limit = clampLimit(p.get("limit"), MAX_LIMIT)
    return (
      `/api/v1/me/activity?timeframe=${timeframe}` +
      `&timezone=${encodeURIComponent(timezone)}&limit=${limit}`
    )
  },
  // Unlike recap, `since`/`until` only ever narrow this one. Asking for a year still returns
  // six months, so anything that has to cover a full year comes from `/api/recap` instead.
  "/api/sessions": (p) => {
    const since = isoOrNull(p.get("since"))
    const until = isoOrNull(p.get("until"))
    const limit = clampLimit(p.get("limit"), MAX_PAGE)
    const window =
      since && until ? `&since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}` : ""
    return `/api/v1/me/sessions?limit=${limit}${window}`
  },
  "/api/trails": (p) => {
    const perPage = clampLimit(p.get("per_page"), 100)
    return `/api/v1/me/project-trails?per_page=${perPage}&sort=updated`
  },
}

/**
 * Routes that will only ever be read for somebody signed in as themselves.
 *
 * `/me/recap` and `/me/activity` are aggregates: counts, days and hours. These two are not.
 * A session row carries its name, its repository and the prompt that started it; a trail row
 * carries its title. In owner mode the deck is holding one person's ENTIRE_TOKEN and serving
 * every visitor with it, so answering these there would hand the token holder's working life
 * to whoever opened the link. The command pane reads both. Words reads personal session prompts on request.
 */
const VISITOR_ONLY = new Set(["/api/sessions", "/api/trails", "/api/words"])

/** The timeframes the API actually declares. Anything else is a 422, so it never goes out. */
const TIMEFRAMES = new Set(["last-month", "last-3-months", "last-6-months"])

function pickTimeframe(value: string | null): string {
  return value && TIMEFRAMES.has(value) ? value : "last-6-months"
}

function clampLimit(value: string | null, max: number): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return max
  return Math.min(Math.floor(n), max)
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

const NOT_CONFIGURED = {
  error: "not_configured",
  detail:
    "This deck has no way to read Entire. Either set ENTIRE_CLIENT_ID, an OAuth client whose " +
    "redirect URI allowlist contains this origin's /auth/callback, so visitors can sign in; " +
    "or set ENTIRE_TOKEN to serve one person's year to everybody.",
}

/* ── Credentials ───────────────────────────────────────────────────────────── */

interface Credential {
  token: string
  handle: string | null
  /** "visitor" is their own year. "owner" is the ENTIRE_TOKEN holder's year, shown to all. */
  mode: "visitor" | "owner"
}

/** How long a resolved owner handle is trusted. Short, so a swapped token relabels quickly. */
const OWNER_HANDLE_TTL_SECONDS = 3600

/**
 * A fingerprint of the token, so the cache key cannot carry the credential itself and a
 * swapped ENTIRE_TOKEN never reads back the previous owner's name.
 */
async function fingerprint(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}

/**
 * Who the ENTIRE_TOKEN belongs to, asked of the login server rather than configured by hand,
 * so the name on the deck can never drift from the credential actually being spent. Cached in
 * KV rather than per isolate: every isolate shares the answer, and a test gets a fresh one.
 */
async function ownerHandle(env: Env): Promise<string | null> {
  const token = env.ENTIRE_TOKEN
  if (!token) return null

  const key = `owner:handle:${await fingerprint(token)}`
  const cached = await env.SESSIONS.get<string>(key, "json")
  if (cached) return cached

  const issuer = issuerOf(env)
  try {
    const res = await fetch(`${issuer}/userinfo`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    })
    if (!res.ok) return null
    const claims = (await res.json()) as { preferred_username?: string; handle?: string }
    const handle = claims.preferred_username ?? claims.handle ?? null
    if (handle) {
      await env.SESSIONS.put(key, JSON.stringify(handle), {
        expirationTtl: OWNER_HANDLE_TTL_SECONDS,
      })
    }
    return handle
  } catch {
    return null
  }
}

type CredentialResult =
  | { ok: true; credential: Credential }
  | { ok: false; reason: "expired"; source: "oauth" | "paste" }
  | { ok: false; reason: "none" }

/** A visitor's own credential always wins; ENTIRE_TOKEN is only the fallback. */
async function credentialFor(env: Env, request: Request): Promise<CredentialResult> {
  const session = await loadSession(env, request)
  if (session) {
    const token = await accessTokenFor(env, request, session)
    if (!token) return { ok: false, reason: "expired", source: session.source ?? "oauth" }
    return { ok: true, credential: { token, handle: session.handle, mode: "visitor" } }
  }
  if (env.ENTIRE_TOKEN) {
    return {
      ok: true,
      credential: { token: env.ENTIRE_TOKEN, handle: await ownerHandle(env), mode: "owner" },
    }
  }
  return { ok: false, reason: "none" }
}

/**
 * Whether the deck has any way to read at all. Pasting a token is always one, so this only
 * ever answers false for a request carrying no session of its own.
 */
function canRead(env: Env): boolean {
  return isConfigured(env) || Boolean(env.ENTIRE_TOKEN)
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname.startsWith("/auth/")) return await handleAuth(request, env, url)
    if (url.pathname.startsWith("/api/")) return await handleApi(request, env, url)
    return env.ASSETS.fetch(request)
  },
}

async function handleAuth(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/auth/logout") return await logout(env, request, url)
  // Before the ENTIRE_CLIENT_ID gate on purpose: pasting a token is exactly what a visitor
  // does when no OAuth client is registered, so it cannot be gated on one existing.
  if (url.pathname === "/auth/token") return await loginWithToken(env, request, url)
  if (!isConfigured(env)) return json(NOT_CONFIGURED, 503)
  if (url.pathname === "/auth/login") {
    // Checked here too, not just on the landing page: a bookmark or a stale tab can reach
    // this directly, and the visitor should come back to a page that explains itself rather
    // than land on the login server's error text.
    const client = await checkClient(env, url)
    if (!client.ok) return Response.redirect(`${url.origin}/?error=client_unknown`, 302)
    return await startLogin(env, url)
  }
  if (url.pathname === "/auth/callback") return await completeLogin(env, url)
  return json({ error: "not_found" }, 404)
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const words = url.pathname === "/api/words"
  if (request.method !== (words ? "POST" : "GET")) return json({ error: "method_not_allowed" }, 405)
  if (words && request.headers.get("origin") !== url.origin)
    return json({ error: "invalid_origin" }, 403)

  // Who the deck is for, and how it got there. Answered before any credential is spent so the
  // landing page can tell "sign in" from "sign-in is not set up" from "already showing a year".
  if (url.pathname === "/api/me") {
    const session = await loadSession(env, request)
    const handle = session?.handle ?? (env.ENTIRE_TOKEN ? await ownerHandle(env) : null)
    // Only offered once the login server has confirmed it knows this client. Otherwise the
    // button is a one-way trip to a plain-text 400 on somebody else's domain. Asked even for
    // a signed-in visitor, so the field describes the deployment rather than the request: the
    // answer is cached for five minutes, so this is a KV read, not a round trip each time.
    const client = await checkClient(env, url)
    return json(
      {
        handle,
        signInAvailable: client.ok,
        signInProblem: isConfigured(env) && !client.ok ? client.detail : undefined,
        mode: session ? "visitor" : env.ENTIRE_TOKEN ? "owner" : null,
      },
      200,
    )
  }

  const build = ROUTES[url.pathname]
  if (!words && !build) return json({ error: "not_found" }, 404)

  // The session is consulted before the configuration gate, because a visitor who pasted
  // their own token has a perfectly good credential on a deployment that has neither an
  // OAuth client nor an owner token, and must not be told the deck cannot read.
  const result = await credentialFor(env, request)
  if (!result.ok) {
    if (result.reason === "none" && !canRead(env)) return json(NOT_CONFIGURED, 503)
    if (result.reason === "expired") {
      return json(
        {
          error: "session_expired",
          detail:
            result.source === "paste"
              ? "That token has expired. Run the command again and paste the new one."
              : "That sign-in has expired. Sign in again.",
        },
        401,
      )
    }
    return json({ error: "not_signed_in", detail: "Sign in to read your year." }, 401)
  }
  const credential = result.credential

  if (credential.mode === "owner" && VISITOR_ONLY.has(url.pathname)) {
    return json(
      {
        error: "visitor_only",
        detail:
          "That read is personal: session names, repositories and trail titles. This deck " +
          "will only make it for somebody signed in as themselves, never with the token it " +
          "is sharing with every visitor.",
      },
      403,
    )
  }

  if (words) return personalWords(env, credential.token)
  const target = build!(url.searchParams)
  if (!target) return json({ error: "bad_request" }, 400)

  const base = env.ENTIRE_API_BASE_URL ?? DEFAULT_UPSTREAM

  let upstream: Response
  try {
    upstream = await fetch(`${base}${target}`, {
      headers: { authorization: `Bearer ${credential.token}`, accept: "application/json" },
    })
  } catch {
    return json({ error: "upstream_unreachable" }, 502)
  }

  if (!upstream.ok) {
    // Pass the status through so the deck can tell "sign in again" from "no data", but never
    // the upstream body, which can name internals the deck has no reason to publish.
    const detail =
      upstream.status === 401 || upstream.status === 403
        ? "Entire refused that read. Try signing in again."
        : "Upstream read failed."
    return json({ error: "upstream_error", status: upstream.status, detail }, upstream.status)
  }

  // One person's figures. Private to them, so this must never be cached by a shared cache:
  // in visitor mode two people get two different answers from the same URL.
  return new Response(upstream.body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "private, no-store",
    },
  })
}

async function personalWords(env: Env, token: string): Promise<Response> {
  const key = `words:v1:${UNWRAPPED_YEAR}:${await fingerprint(token)}`
  const cached = await env.SESSIONS.get<WordAnalysis>(key, "json")
  if (cached) return json(cached, 200)
  const query = new URLSearchParams({
    timeframe: "last-6-months",
    limit: "1000",
    since: `${UNWRAPPED_YEAR}-01-01T00:00:00Z`,
    until: `${UNWRAPPED_YEAR}-12-31T23:59:59Z`,
  })
  try {
    const response = await fetch(
      `${env.ENTIRE_API_BASE_URL ?? DEFAULT_UPSTREAM}/api/v1/me/sessions?${query}`,
      {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
      },
    )
    if (!response.ok)
      return json({ detail: "Entire could not read your session prompts." }, response.status)
    const data = await response.json<{ sessions?: unknown }>()
    const result = await analyzeWords(
      sessionExcerpts(data.sessions, UNWRAPPED_YEAR),
      async (input) => {
        if (!env.AI) throw new Error("Missing AI binding")
        const output = await env.AI.run(WORD_MODEL, input)
        return typeof output === "object" && "response" in output ? output.response : output
      },
    )
    if (result.model || !result.words.length) {
      await env.SESSIONS.put(key, JSON.stringify(result), { expirationTtl: 86400 })
    }
    return json(result, 200)
  } catch {
    return json({ detail: "Could not read the session prompts. Try again." }, 502)
  }
}
