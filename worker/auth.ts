/**
 * Sign in with Entire.
 *
 * OAuth 2.0 authorization code with PKCE, against the entire-core login server. The deck is a
 * public client: the issuer's discovery document offers `token_endpoint_auth_method: "none"`,
 * so there is no client secret here and nothing to leak.
 *
 * Credentials stay request-local: the browser holds a sealed ticket, never a token.
 */

import type { Profile } from "./deployment"
import {
  callTicket,
  clearTicket,
  identity,
  openTicket,
  sealTicket,
  TICKETS,
  type TicketContext,
  unconfirmedLogout,
} from "./tickets"

export const HOSTED_POLICY = Symbol("hosted-policy")
const HOSTED_COOKIE = "__Host-uw_session"

/** The authorize round trip is a few seconds of real time. Five minutes is generous. */
const FLOW_TTL_SECONDS = 300

/**
 * `openid` and `profile` identify the visitor (`preferred_username` is the handle the deck
 * prints); `offline_access` enables the hosted refresh-to-ticket swap or local refresh.
 * Core ticket bearers remain broad; these requested scopes do not narrow that authority.
 */
const SCOPE = "openid profile offline_access"

export interface Session {
  accessToken: string
  handle: string
  displayName?: string
  /** Epoch ms. Past this the access token is refreshed before the next upstream read. */
  expiresAt: number
  /** The account's home-region API origin, from the verified token claims. */
  apiBase?: string
  /** Profile, account and ticket id. Stable across bearer renewal; scopes derived caches. */
  wordsIdentity?: string
}

interface FlowState {
  codeVerifier: string
  binding: string
  deadline: number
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
  [HOSTED_POLICY]: Profile
  [TICKETS]: TicketContext
  ENTIRE_ISSUER?: string
  ENTIRE_CLIENT_ID?: string
}

export function issuerOf(env: AuthEnv): string {
  return env[HOSTED_POLICY].issuer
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

/**
 * The endpoints come from the issuer's own discovery document rather than being written down
 * here, so a login server that moves one does not silently break sign-in. Every endpoint must
 * stay on the pinned issuer's origin.
 */
async function discover(issuer: string, hosted: Profile): Promise<Discovery> {
  const res = await fetch(`${issuer}/.well-known/openid-configuration`, { redirect: "manual" })
  if (!res.ok) throw new Error(`Discovery failed with ${res.status}`)
  const value = (await res.json()) as Discovery
  if (
    [value.authorization_endpoint, value.token_endpoint, value.userinfo_endpoint].some(
      (endpoint) => new URL(endpoint).origin !== new URL(hosted.issuer).origin,
    )
  )
    throw new Error("Untrusted endpoint")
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

function sessionCookie(id: string, maxAge: number, name: string): string {
  // SameSite=Lax, not None: the deck is only ever opened top-level, and Lax is what makes the
  // cookie survive the redirect back from the login server while staying useless cross-site.
  return (
    `${name}=${encodeURIComponent(id)}; Path=/; HttpOnly; Secure; ` +
    `SameSite=Lax; Max-Age=${maxAge}`
  )
}

/* ── Sessions ──────────────────────────────────────────────────────────────── */

export async function loadSession(env: AuthEnv, request: Request): Promise<Session | null> {
  const context = env[TICKETS]
  try {
    const value = readCookie(request, HOSTED_COOKIE)
    if (!value) return null
    const state = await openTicket(context, value)
    if (state && Date.now() < state.exp * 1000) {
      context.deadline = state.exp * 1000
      const resolved = await callTicket(context, "token", { handle: state.ticket })
      if (resolved && Date.now() < context.deadline) {
        const claims = identity(resolved.token, context, state.sub)
        if (resolved.ticket)
          context.cookie = await sealTicket(context, { ...state, ticket: resolved.ticket })
        return {
          accessToken: resolved.token,
          handle: state.handle,
          displayName: state.displayName,
          expiresAt: Math.min(state.exp, claims.exp) * 1000,
          apiBase: claims.apiBase,
          wordsIdentity: `${context.profile.name}:${claims.sub}:${state.jti}`,
        }
      }
    }
  } catch (error) {
    if (context.deadline !== undefined && Date.now() < context.deadline) throw error
  }
  context.cookie = clearTicket
  return null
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

export async function startLogin(env: AuthEnv, url: URL): Promise<Response> {
  const { authorization_endpoint } = await discover(issuerOf(env), env[HOSTED_POLICY])
  const state = randomId()
  const verifier = randomId(48)

  const flow: FlowState = {
    codeVerifier: verifier,
    binding: randomId(),
    deadline: Date.now() + FLOW_TTL_SECONDS * 1000,
    next: safeNext(url.searchParams.get("next")),
  }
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

  return new Response(null, {
    status: 302,
    headers: {
      location: authorize.toString(),
      "set-cookie": sessionCookie(flow.binding, FLOW_TTL_SECONDS, "__Host-uw_flow"),
    },
  })
}

export async function completeLogin(env: AuthEnv, url: URL, request: Request): Promise<Response> {
  // The login server reports its own failures here (access_denied when somebody declines).
  const failure = url.searchParams.get("error")
  if (failure) return Response.redirect(`${url.origin}/?error=${encodeURIComponent(failure)}`, 302)

  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (!code || !state) return Response.redirect(`${url.origin}/?error=bad_callback`, 302)

  // KV deletion is replay reduction; Core atomically consumes the provider code.
  const flow = await env.SESSIONS.get<FlowState>(`flow:${state}`, "json")
  await env.SESSIONS.delete(`flow:${state}`)
  if (
    !flow ||
    !flow.binding ||
    readCookie(request, "__Host-uw_flow") !== flow.binding ||
    !flow.deadline ||
    flow.deadline <= Date.now()
  )
    return Response.redirect(`${url.origin}/?error=expired`, 302)

  const { token_endpoint, userinfo_endpoint } = await discover(issuerOf(env), env[HOSTED_POLICY])
  const tokenRes = await fetch(token_endpoint, {
    redirect: "manual",
    signal: AbortSignal.timeout(4000),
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

  const context = env[TICKETS]
  const initial = identity(tokens.access_token, context)
  const handle = await fetchHandle(userinfo_endpoint, tokens.access_token, initial.sub)
  const expiresAt = Date.now() + (tokens.expires_in ?? 3600) * 1000
  if (!handle || !tokens.refresh_token) throw new Error("Invalid hosted identity")
  const iat = Math.floor(Date.now() / 1000)
  const exp = Math.floor(Math.min(iat + 7200, initial.exp, expiresAt / 1000))
  if (!Number.isFinite(exp) || exp < iat + 60) throw new Error("Invalid token deadline")
  context.deadline = exp * 1000
  const swapped = await callTicket(context, "swap", { refresh_token: tokens.refresh_token })
  if (!swapped?.ticket) throw new Error("Swap unavailable")
  identity(swapped.token, context, initial.sub)
  if (Date.now() >= exp * 1000) throw new Error("Session expired")
  context.cookie = await sealTicket(context, {
    ticket: swapped.ticket,
    sub: initial.sub,
    handle,
    displayName: await fetchDisplayName(env, swapped.token),
    iat,
    exp,
    jti: crypto.randomUUID(),
  })
  return new Response(null, { status: 302, headers: { location: `${url.origin}${flow.next}` } })
}

/**
 * The handle the deck prints. `preferred_username` is the account's Entire username; the
 * GitHub handle is the fallback, and `sub` is never used because it is an opaque id nobody
 * recognises as themselves.
 */
async function fetchHandle(
  userinfoEndpoint: string,
  accessToken: string,
  subject: string,
): Promise<string | null> {
  const res = await fetch(userinfoEndpoint, {
    redirect: "manual",
    signal: AbortSignal.timeout(4000),
    headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
  })
  if (!res.ok) return null
  const claims = (await res.json()) as Record<string, unknown>
  if (claims.sub !== subject) return null
  for (const key of ["preferred_username", "name"]) {
    const value = claims[key]
    if (typeof value === "string" && value.trim()) return value.trim()
  }
  return null
}

async function fetchDisplayName(env: AuthEnv, accessToken: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${issuerOf(env)}/api/v1/me`, {
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
    })
    if (!res.ok) return undefined
    const profile = (await res.json()) as { global?: { displayName?: unknown } } | null
    const name = profile?.global?.displayName
    return typeof name === "string" && name.trim() ? name.trim() : undefined
  } catch {
    return undefined
  }
}

export async function logout(env: AuthEnv, request: Request, url: URL): Promise<Response> {
  const context = env[TICKETS]
  context.cookie = clearTicket
  try {
    const id = readCookie(request, HOSTED_COOKIE)
    const state = id ? await openTicket(context, id) : null
    if (!state) throw new Error("Unconfirmed session")
    await callTicket(context, "revoke", { handle: state.ticket })
  } catch {
    return unconfirmedLogout()
  }
  return new Response(null, { status: 302, headers: { location: `${url.origin}/` } })
}
