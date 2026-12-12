import { completeLogin, HOSTED_POLICY, loadSession, logout, startLogin } from "./auth"
import { activityQuery, calendarWindow, readData, SessionExpired } from "./data"
import { resolveProfile } from "./deployment"
import { clearFlow, clearTicket, prepareTickets, TICKETS, unconfirmedLogout } from "./tickets"
import { readWords } from "./words"

interface HostedEnv extends Record<string, unknown> {
  ASSETS: { fetch(request: Request): Promise<Response> }
  AI?: Ai
}
const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } })
const signedOut = () => reply({ handle: null, mode: null, signInAvailable: false }, 200)

export default {
  async fetch(request: Request, env: HostedEnv): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (!pathname.startsWith("/api/") && !pathname.startsWith("/auth/"))
      return env.ASSETS.fetch(request)
    const response = await handle(request, env)
    const headers = new Headers(response.headers)
    headers.set("x-content-type-options", "nosniff")
    return new Response(response.body, { status: response.status, headers })
  },
}

async function handle(request: Request, env: HostedEnv): Promise<Response> {
  const url = new URL(request.url)
  const me = url.pathname === "/api/me" && request.method === "GET" && !url.search
  const resolved = resolveProfile(env)
  if (!resolved) return me ? signedOut() : reply({ error: "unavailable" }, 403)
  if (url.origin !== resolved.profile.origin) return reply({ error: "unavailable" }, 403)
  const response = await serve(request, env, url, me, resolved)
  if (url.pathname !== "/auth/callback") return response
  // On the profile's own origin every callback outcome, denials and thrown failures
  // included, ends the sign-in flow. Disabled or foreign-host responses stay inert.
  const headers = new Headers(response.headers)
  headers.append("set-cookie", clearFlow)
  return new Response(response.body, { status: response.status, headers })
}

async function serve(
  request: Request,
  env: HostedEnv,
  url: URL,
  me: boolean,
  { profile, sessions }: NonNullable<ReturnType<typeof resolveProfile>>,
): Promise<Response> {
  const { pathname: path, searchParams: params } = url
  const allowed =
    me ||
    (path === "/auth/logout" || path === "/api/words"
      ? request.method === "POST" && request.headers.get("origin") === profile.origin && !url.search
      : request.method === "GET" &&
        ((path === "/auth/login" && !url.search) ||
          (path === "/api/recap" && calendarWindow(params)) ||
          (path === "/api/activity" && activityQuery(params)) ||
          (path === "/auth/callback" &&
            (!params.has("iss") || params.get("iss") === profile.issuer) &&
            [...params.keys()].every((key) => ["code", "state", "error", "iss"].includes(key)) &&
            new Set(params.keys()).size === params.size)))
  if (!allowed) return reply({ error: "unavailable" }, 403)
  const tickets = await prepareTickets(env, profile)
  if (!tickets && path === "/auth/logout") return unconfirmedLogout()
  if (!tickets) return me ? signedOut() : reply({ error: "unavailable" }, 403)
  const auth = {
    ENTIRE_ISSUER: profile.issuer,
    ENTIRE_CLIENT_ID: profile.clientId,
    [HOSTED_POLICY]: profile,
    [TICKETS]: tickets,
  }
  let response: Response
  try {
    if (path === "/auth/login") response = await startLogin(auth, url)
    else if (path === "/auth/callback") response = await completeLogin(auth, url, request)
    else if (path === "/auth/logout") response = await logout(auth, request, url)
    else if (path === "/api/recap" || path === "/api/activity" || path === "/api/words") {
      const session = await loadSession(auth, request)
      if (!session)
        response = reply({ error: tickets.cookie ? "session_expired" : "not_signed_in" }, 401)
      else if (path === "/api/words") response = await readWords(session, sessions, env.AI)
      else response = await readData(path, params, session)
    } else {
      const session = await loadSession(auth, request)
      response = reply(
        {
          handle: session?.handle ?? null,
          displayName: session?.displayName,
          mode: session ? "visitor" : null,
          signInAvailable: true,
        },
        200,
      )
    }
  } catch (error) {
    if (error instanceof SessionExpired) {
      tickets.cookie = clearTicket
      response = reply({ error: "session_expired" }, 401)
    } else response = reply({ error: "unavailable" }, 502)
  }
  const headers = new Headers(response.headers)
  headers.set("cache-control", "private, no-store")
  if (tickets.cookie) headers.set("set-cookie", tickets.cookie)
  return new Response(response.body, { status: response.status, headers })
}
