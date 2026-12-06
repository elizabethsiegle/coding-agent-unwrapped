interface HostedEnv {
  ASSETS: { fetch(request: Request): Promise<Response> }
}

// This baseline has no dynamic authority, even when credentials or enable flags are present.
export default {
  async fetch(request: Request, env: HostedEnv): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
      const me = request.method === "GET" && url.pathname === "/api/me" && !url.search
      return Response.json(
        me ? { handle: null, mode: null, signInAvailable: false } : { error: "unavailable" },
        { status: me ? 200 : 403, headers: { "cache-control": "private, no-store" } },
      )
    }
    return env.ASSETS.fetch(request)
  },
}
