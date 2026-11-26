/**
 * Sign in with Entire.
 *
 * OAuth 2.0 authorization code with PKCE, against the entire-core login server. The deck is a
 * public client: the issuer's discovery document offers `token_endpoint_auth_method: "none"`,
 * so there is no client secret here and nothing to leak.
 *
 * The visitor's tokens never reach their browser. They are written to KV under an opaque
 * session id and the browser carries only that id, in an HttpOnly cookie. A token in a
 * JavaScript-readable cookie or in localStorage is one XSS away from being someone's whole
 * Entire account; an opaque id is worth nothing off this origin.
 */

export const SESSION_COOKIE = "uw_session"

/** How long a sign-in lasts without being used. The refresh token outlives it; this is a cap. */
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14

/** The authorize round trip is a few seconds of real time. Five minutes is generous. */
const FLOW_TTL_SECONDS = 300

/**
 * `openid` and `profile` identify the visitor (`preferred_username` is the handle the deck
 * prints), and `offline_access` returns a refresh token so a long read does not fail on an
 * access token that aged out mid-deck. Nothing wider is asked for: this deck reads two
 * aggregate endpoints and has no business holding repo or ops access.
 */
const SCOPE = "openid profile offline_access"

export interface Session {
  accessToken: string
  refreshToken?: string
  handle: string
  /** Epoch ms. Past this the access token is refreshed before the next upstream read. */
  expiresAt: number
  /**
   * How the credential arrived. A pasted token comes with no refresh token, so its expiry is
   * terminal rather than something to work around, and the deck has to say so differently.
   */
  source?: "oauth" | "paste"
}

interface FlowState {
  codeVerifier: string
  /** Where to send the browser once the exchange succeeds. Same-origin paths only. */
  next: string
}

interface Discovery {
  authorization_endpoint: string
  token_endpoint: string
  userinfo_endpoint: string
}

export interface AuthEnv {
  SESSIONS: KVNamespace
  ENTIRE_ISSUER?: string
  ENTIRE_CLIENT_ID?: string
}

/** Where the login server lives when nothing overrides it. */
export const DEFAULT_ISSUER = "https://us.auth.entire.io"

export function issuerOf(env: AuthEnv): string {
  return env.ENTIRE_ISSUER ?? DEFAULT_ISSUER
}

/* ── PKCE ──────────────────────────────────────────────────────────────────── */

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ""
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function randomId(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)))
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
  return base64url(digest)
}

/* ── Discovery ─────────────────────────────────────────────────────────────── */

let cachedDiscovery: { issuer: string; value: Discovery } | null = null

/**
 * The endpoints come from the issuer's own discovery document rather than being written down
 * here, so a login server that moves one does not silently break sign-in. Cached per isolate:
 * this is a static document and refetching it on every request would put the login server in
 * the path of every page load.
 */
async function discover(issuer: string): Promise<Discovery> {
  if (cachedDiscovery?.issuer === issuer) return cachedDiscovery.value
  const res = await fetch(`${issuer}/.well-known/openid-configuration`)
  if (!res.ok) throw new Error(`Discovery failed with ${res.status}`)
  const value = (await res.json()) as Discovery
  cachedDiscovery = { issuer, value }
  return value
}

/* ── Cookies ───────────────────────────────────────────────────────────────── */

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie")
  if (!header) return null
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=")
    if (key === name) return decodeURIComponent(rest.join("="))
  }
  return null
}

function sessionCookie(id: string, maxAge: number): string {
  // SameSite=Lax, not None: the deck is only ever opened top-level, and Lax is what makes the
  // cookie survive the redirect back from the login server while staying useless cross-site.
  return (
    `${SESSION_COOKIE}=${encodeURIComponent(id)}; Path=/; HttpOnly; Secure; ` +
    `SameSite=Lax; Max-Age=${maxAge}`
  )
}

/* ── Sessions ──────────────────────────────────────────────────────────────── */

export async function loadSession(env: AuthEnv, request: Request): Promise<Session | null> {
  const id = readCookie(request, SESSION_COOKIE)
  if (!id) return null
  return await env.SESSIONS.get<Session>(`session:${id}`, "json")
}

async function saveSession(env: AuthEnv, id: string, session: Session): Promise<void> {
  await env.SESSIONS.put(`session:${id}`, JSON.stringify(session), {
    expirationTtl: SESSION_TTL_SECONDS,
  })
}

/* ── The flow ──────────────────────────────────────────────────────────────── */

function redirectUri(url: URL): string {
  return `${url.origin}/auth/callback`
}

/** Same-origin paths only, so a crafted link cannot bounce somebody off this site after login. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/"
  return raw
}

export function isConfigured(env: AuthEnv): boolean {
  return Boolean(env.ENTIRE_ISSUER && env.ENTIRE_CLIENT_ID)
}

export async function startLogin(env: AuthEnv, url: URL): Promise<Response> {
  const { authorization_endpoint } = await discover(env.ENTIRE_ISSUER!)
  const state = randomId()
  const verifier = randomId(48)

  const flow: FlowState = { codeVerifier: verifier, next: safeNext(url.searchParams.get("next")) }
  await env.SESSIONS.put(`flow:${state}`, JSON.stringify(flow), {
    expirationTtl: FLOW_TTL_SECONDS,
  })

  const authorize = new URL(authorization_endpoint)
  authorize.search = new URLSearchParams({
    response_type: "code",
    client_id: env.ENTIRE_CLIENT_ID!,
    redirect_uri: redirectUri(url),
    scope: SCOPE,
    state,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: "S256",
  }).toString()

  return Response.redirect(authorize.toString(), 302)
}

export async function completeLogin(env: AuthEnv, url: URL): Promise<Response> {
  // The login server reports its own failures here (access_denied when somebody declines).
  const failure = url.searchParams.get("error")
  if (failure) return Response.redirect(`${url.origin}/?error=${encodeURIComponent(failure)}`, 302)

  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (!code || !state) return Response.redirect(`${url.origin}/?error=bad_callback`, 302)

  // One use. Reading it out before the exchange means a replayed callback finds nothing, which
  // is the whole job of `state`: without it a crafted callback can log somebody into an
  // account that is not theirs.
  const flow = await env.SESSIONS.get<FlowState>(`flow:${state}`, "json")
  await env.SESSIONS.delete(`flow:${state}`)
  if (!flow) return Response.redirect(`${url.origin}/?error=expired`, 302)

  const { token_endpoint, userinfo_endpoint } = await discover(env.ENTIRE_ISSUER!)
  const tokenRes = await fetch(token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri(url),
      client_id: env.ENTIRE_CLIENT_ID!,
      code_verifier: flow.codeVerifier,
    }),
  })
  if (!tokenRes.ok) return Response.redirect(`${url.origin}/?error=exchange_failed`, 302)

  const tokens = (await tokenRes.json()) as {
    access_token: string
    refresh_token?: string
    expires_in?: number
  }

  const handle = await fetchHandle(userinfo_endpoint, tokens.access_token)
  if (!handle) return Response.redirect(`${url.origin}/?error=no_username`, 302)

  const id = randomId()
  await saveSession(env, id, {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    handle,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  })

  return new Response(null, {
    status: 302,
    headers: {
      location: `${url.origin}${flow.next}`,
      "set-cookie": sessionCookie(id, SESSION_TTL_SECONDS),
    },
  })
}

/**
 * The handle the deck prints. `preferred_username` is the account's Entire username; the
 * GitHub handle is the fallback, and `sub` is never used because it is an opaque id nobody
 * recognises as themselves.
 */
async function fetchHandle(userinfoEndpoint: string, accessToken: string): Promise<string | null> {
  const res = await fetch(userinfoEndpoint, {
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
  })
  if (!res.ok) return null
  const claims = (await res.json()) as Record<string, unknown>
  for (const key of ["preferred_username", "name"]) {
    const value = claims[key]
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return null
}

/* ── Is the client actually registered? ────────────────────────────────────── */

/**
 * Whether the login server recognises this deck's client id, and this origin's callback.
 *
 * Worth a round trip because the failure is otherwise invisible until somebody clicks: an
 * unregistered client id sends them to a plain-text `400 unable to retrieve client by id` on
 * a domain they do not recognise, with no way back. The deck can know that in advance, so it
 * should, and offer the route that does work instead.
 *
 * The probe is the real authorize request with throwaway PKCE values. Nothing is stored
 * against it and the redirect is never followed, so it starts no sign-in: a registered client
 * answers 302 towards the login page and an unregistered one answers 400 with its reason.
 */
const CLIENT_CHECK_TTL_SECONDS = 300
const CLIENT_CHECK_TIMEOUT_MS = 4000

export interface ClientCheck {
  ok: boolean
  /** The login server's own words, when it refused. Short, and written for an operator. */
  detail?: string
}

export async function checkClient(env: AuthEnv, url: URL): Promise<ClientCheck> {
  if (!isConfigured(env)) return { ok: false, detail: "No client id is set." }

  const key = `client-check:${env.ENTIRE_CLIENT_ID}:${url.origin}`
  const cached = await env.SESSIONS.get<ClientCheck>(key, "json")
  if (cached) return cached

  let result: ClientCheck
  try {
    const { authorization_endpoint } = await discover(issuerOf(env))
    const probe = new URL(authorization_endpoint)
    probe.search = new URLSearchParams({
      response_type: "code",
      client_id: env.ENTIRE_CLIENT_ID!,
      redirect_uri: redirectUri(url),
      scope: SCOPE,
      state: "preflight",
      code_challenge: "preflight",
      code_challenge_method: "S256",
    }).toString()

    const res = await fetch(probe, {
      redirect: "manual",
      signal: AbortSignal.timeout(CLIENT_CHECK_TIMEOUT_MS),
    })

    if (res.status >= 300 && res.status < 400) {
      result = { ok: true }
    } else {
      // text/plain, one short line. Anything longer is a page, not a reason, so it is dropped
      // rather than shown: the deck has no business rendering the login server's HTML.
      const body = (await res.text()).trim()
      const detail = body.length > 0 && body.length <= 200 ? body : `Refused with ${res.status}.`
      result = { ok: false, detail }
    }
  } catch {
    // Unreachable or slow. Fail open: a working sign-in must not be hidden by a flaky probe,
    // and the worst case is the click the visitor would have made anyway.
    return { ok: true }
  }

  await env.SESSIONS.put(key, JSON.stringify(result), {
    expirationTtl: CLIENT_CHECK_TTL_SECONDS,
  })
  return result
}

/* ── Signing in with a pasted token ────────────────────────────────────────── */

/**
 * The terminal route: somebody runs `entire auth token` on their own machine and pastes the
 * result. It exists because registering an OAuth client is somebody else's step, and without
 * it a visitor has no way at all to see their own year.
 *
 * The pasted string is treated as a credential from the first byte. It is never logged, never
 * echoed, and never written anywhere the browser can read: it goes to KV under an opaque
 * session id exactly like an OAuth token, and the reply says only who it turned out to be.
 */

/** Enough to be a JWT, short enough that nobody is streaming a file into KV. */
const MIN_TOKEN_LENGTH = 20
const MAX_TOKEN_LENGTH = 8192

export async function loginWithToken(env: AuthEnv, request: Request, url: URL): Promise<Response> {
  if (request.method !== "POST") {
    return authJson({ error: "method_not_allowed" }, 405)
  }

  // Login CSRF: without this, a page elsewhere could POST its own token and quietly put a
  // visitor inside somebody else's account, where every figure they read would be a stranger's.
  const origin = request.headers.get("origin")
  if (origin && origin !== url.origin) {
    return authJson(
      { error: "bad_origin", detail: "That request did not come from this page." },
      403,
    )
  }

  let token: unknown
  try {
    token = ((await request.json()) as { token?: unknown }).token
  } catch {
    return authJson({ error: "bad_request", detail: "Send a JSON body with a token field." }, 400)
  }

  const trimmed = typeof token === "string" ? token.trim() : ""
  // A token is one opaque word. Anything with whitespace or control characters in it is a
  // paste of something else, and it should be refused here rather than sent to the login
  // server, which would have to be told about it to say no.
  if (
    trimmed.length < MIN_TOKEN_LENGTH ||
    trimmed.length > MAX_TOKEN_LENGTH ||
    // eslint-disable-next-line no-control-regex
    /[\s\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return authJson(
      {
        error: "malformed_token",
        detail: "That does not look like a token. Paste the whole single line, nothing else.",
      },
      400,
    )
  }

  // The only check that means anything: ask the login server who this is. A token it will not
  // answer for is a token the deck cannot read with either.
  const handle = await fetchHandle(`${issuerOf(env)}/userinfo`, trimmed)
  if (!handle) {
    return authJson(
      {
        error: "token_rejected",
        detail: "Entire did not accept that token. It may have expired: run the command again.",
      },
      401,
    )
  }

  const id = randomId()
  await saveSession(env, id, {
    accessToken: trimmed,
    handle,
    // A pasted token carries its own expiry and there is no refresh token to extend it, so
    // the session should die when the credential does rather than outlive it in KV.
    expiresAt: expiryOf(trimmed) ?? Date.now() + SESSION_TTL_SECONDS * 1000,
    source: "paste",
  })

  return new Response(JSON.stringify({ handle }), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": sessionCookie(id, SESSION_TTL_SECONDS),
    },
  })
}

/**
 * The `exp` a JWT claims, in epoch ms, read without verifying anything.
 *
 * This decides when to stop using the token, never whether to trust it: that was settled by
 * the login server answering `/userinfo`. A lie here can only shorten a session or let one
 * read fail honestly upstream.
 */
function expiryOf(token: string): number | null {
  const parts = token.split(".")
  if (parts.length !== 3) return null
  try {
    const payload = parts[1]!.replace(/-/g, "+").replace(/_/g, "/")
    const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "="))) as {
      exp?: unknown
    }
    if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) return null
    const ms = claims.exp * 1000
    return ms > Date.now() ? ms : null
  } catch {
    return null
  }
}

function authJson(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  })
}

export async function logout(env: AuthEnv, request: Request, url: URL): Promise<Response> {
  const id = readCookie(request, SESSION_COOKIE)
  if (id) await env.SESSIONS.delete(`session:${id}`)
  return new Response(null, {
    status: 302,
    headers: { location: `${url.origin}/`, "set-cookie": sessionCookie("", 0) },
  })
}

/**
 * The access token for this session, refreshed if it has aged out.
 *
 * Returns null when the session can no longer be used, which the caller turns into a 401 and
 * the deck turns into "sign in again" rather than a failure.
 */
export async function accessTokenFor(
  env: AuthEnv,
  request: Request,
  session: Session,
): Promise<string | null> {
  if (Date.now() < session.expiresAt - 30_000) return session.accessToken
  if (!session.refreshToken) return null

  const { token_endpoint } = await discover(env.ENTIRE_ISSUER!)
  const res = await fetch(token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: session.refreshToken,
      client_id: env.ENTIRE_CLIENT_ID!,
    }),
  })
  if (!res.ok) return null

  const tokens = (await res.json()) as {
    access_token: string
    refresh_token?: string
    expires_in?: number
  }
  const id = readCookie(request, SESSION_COOKIE)
  if (!id) return null

  await saveSession(env, id, {
    ...session,
    accessToken: tokens.access_token,
    // A rotating server returns a new refresh token; keep the old one when it does not.
    refreshToken: tokens.refresh_token ?? session.refreshToken,
    expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
  })
  return tokens.access_token
}
