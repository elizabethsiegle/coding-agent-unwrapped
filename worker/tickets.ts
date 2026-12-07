import { decodeJwt, EncryptJWT, importPKCS8, jwtDecrypt, SignJWT } from "jose"
import type { Profile } from "./deployment"

export const TICKETS = Symbol("tickets")
export interface TicketState {
  ticket: string
  sub: string
  handle: string
  displayName?: string
  iat: number
  exp: number
  jti: string
}
export interface TicketContext {
  profile: Profile
  assertionKey: CryptoKey
  cookieKey: Uint8Array
  cookie?: string
  deadline?: number
}
export const clearTicket = "__Host-uw_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
export const unconfirmedLogout = () =>
  new Response(
    "Signed out locally; account session revocation could not be confirmed. Try again later.",
    { status: 502, headers: { "set-cookie": clearTicket, "cache-control": "private, no-store" } },
  )
const ASSERTION_ALG = "RS256"
const MIN_RSA_MODULUS_BITS = 3072
const now = () => Math.floor(Date.now() / 1000)
const nonempty = (value: unknown): value is string => typeof value === "string" && value.length > 0

export async function prepareTickets(env: Record<string, unknown>, profile: Profile) {
  try {
    const prefix = profile.name.toUpperCase()
    const cookieKey = Uint8Array.from(atob(String(env[`${prefix}_COOKIE_KEY`])), (c) =>
      c.charCodeAt(0),
    )
    if (cookieKey.length !== 32) return null
    const assertionKey = await importPKCS8(String(env[`${prefix}_ASSERTION_KEY`]), ASSERTION_ALG)
    const alg = assertionKey.algorithm as { name: string; modulusLength: number }
    if (alg.name !== "RSASSA-PKCS1-v1_5" || alg.modulusLength < MIN_RSA_MODULUS_BITS) return null
    return { profile, assertionKey, cookieKey } as TicketContext
  } catch {
    return null
  }
}

export function identity(token: string, context: TicketContext, subject?: string) {
  const claims = decodeJwt(token)
  const { profile } = context
  if (
    claims.iss !== profile.issuer ||
    claims.aud !== profile.issuer ||
    claims.client_id !== profile.clientId ||
    !nonempty(claims.sub) ||
    (subject !== undefined && claims.sub !== subject) ||
    !Number.isFinite(claims.exp) ||
    claims.exp! <= now() ||
    !nonempty(claims.home_jurisdiction) ||
    !Object.hasOwn(profile.apis, claims.home_jurisdiction)
  )
    throw new Error("Unavailable identity")
  return { sub: claims.sub, exp: claims.exp!, apiBase: profile.apis[claims.home_jurisdiction] }
}

export async function callTicket(
  context: TicketContext,
  route: "swap" | "token" | "revoke",
  fields: Record<string, string>,
) {
  const { profile } = context
  const assertion = await new SignJWT({})
    .setProtectedHeader({ alg: ASSERTION_ALG, typ: "JWT" })
    .setIssuer(profile.clientId)
    .setSubject(profile.clientId)
    .setAudience(profile.issuer)
    .setIssuedAt(now())
    .setExpirationTime(now() + 60)
    .setJti(crypto.randomUUID())
    .sign(context.assertionKey)
  if (context.deadline !== undefined && Date.now() >= context.deadline) {
    context.cookie = clearTicket
    return null
  }
  const response = await fetch(`${profile.issuer}/api/auth/session/${route}`, {
    method: "POST",
    redirect: "manual",
    signal: AbortSignal.timeout(4000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      ...fields,
      client_id: profile.clientId,
      client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: assertion,
    }),
  })
  if (route === "revoke" && response.status === 200) return null
  const data = (await response.json()) as Record<string, unknown>
  if (!response.ok) {
    if (
      route !== "revoke" &&
      response.status === 401 &&
      [
        "invalid_handle",
        "account suspended",
        "account removed",
        "account not active",
        "principal_mismatch",
        "invalid_refresh_token",
      ].includes(String(data.error))
    )
      return null
    throw new Error("Ticket unavailable")
  }
  if (
    route === "revoke" ||
    !nonempty(data.access_token) ||
    data.token_type !== "Bearer" ||
    typeof data.expires_in !== "number" ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0 ||
    (data.handle !== undefined && (!nonempty(data.handle) || !data.handle.startsWith("ents_"))) ||
    (route === "swap" && !data.handle)
  )
    throw new Error("Invalid ticket response")
  return { token: data.access_token, ticket: data.handle as string | undefined }
}

export async function sealTicket(context: TicketContext, state: TicketState) {
  const value = await new EncryptJWT({
    ticket: state.ticket,
    handle: state.handle,
    ...(state.displayName ? { displayName: state.displayName } : {}),
  })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer(context.profile.issuer)
    .setAudience(context.profile.origin)
    .setSubject(state.sub)
    .setIssuedAt(state.iat)
    .setExpirationTime(state.exp)
    .setJti(state.jti)
    .encrypt(context.cookieKey)
  const cookie = `__Host-uw_session=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(state.exp - Date.now() / 1000)}`
  if (cookie.length > 4096 || state.exp <= now()) throw new Error("Invalid session cookie")
  return cookie
}

export async function openTicket(
  context: TicketContext,
  value: string,
): Promise<TicketState | null> {
  try {
    if (value.length > 4096) return null
    const { payload } = await jwtDecrypt(value, context.cookieKey, {
      issuer: context.profile.issuer,
      audience: context.profile.origin,
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
      currentDate: new Date(Date.now()),
    })
    if (
      !nonempty(payload.ticket) ||
      !payload.ticket.startsWith("ents_") ||
      !nonempty(payload.sub) ||
      !nonempty(payload.handle) ||
      !nonempty(payload.jti) ||
      !Number.isInteger(payload.iat) ||
      !Number.isInteger(payload.exp) ||
      payload.iat! > now() ||
      payload.exp! - payload.iat! > 7200 ||
      (payload.displayName !== undefined && !nonempty(payload.displayName))
    )
      return null
    return payload as unknown as TicketState
  } catch {
    return null
  }
}
