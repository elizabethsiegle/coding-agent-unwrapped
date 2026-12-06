/// <reference types="node" />
/// <reference types="vite/client" />
import { readFileSync } from "node:fs"
import ts from "typescript"
import { afterEach, expect, it, vi } from "vitest"

const config = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync("wrangler.jsonc", "utf8"),
).config
const sections = [config, config.env?.staging ?? config, config.env?.production ?? config]
const entrypoints = import.meta.glob<{
  default: { fetch(request: Request, env: any): Promise<Response> }
}>(["./index.ts", "./staging.ts"])
const denied = [
  "/api/me?token=owner",
  "/api/recap",
  "/api/activity",
  "/api/words",
  "/api/sessions",
  "/api/trails",
  "/api/unknown",
  "/auth/token",
  "/auth/login",
  "/auth/callback?code=x",
  "/auth/logout",
  "/auth/refresh",
  "/auth/unknown",
]

afterEach(() => vi.unstubAllGlobals())
it.each(["default", "staging", "production"])(
  "%s entrypoint stays static even with credentials and enable flags",
  async (name) => {
    const section = sections[["default", "staging", "production"].indexOf(name)]
    const worker = (await entrypoints[`./${section.main.replace("worker/", "")}`]!()).default
    const forbidden = vi.fn(() => {
      throw new Error("Dynamic authority was used")
    })
    vi.stubGlobal("fetch", forbidden)
    const assets = vi.fn(
      async () =>
        new Response("static preview", { status: 203, headers: { "x-asset": "preserved" } }),
    )
    const env = {
      ...section.vars,
      STAGING_ENABLED: "true",
      PRODUCTION_ENABLED: "true",
      ENTIRE_TOKEN: "owner-secret",
      ENTIRE_API_BASE_URL: "https://attacker.invalid",
      SESSIONS: { get: forbidden, put: forbidden, delete: forbidden },
      STAGING_SESSIONS: { get: forbidden, put: forbidden, delete: forbidden },
      PRODUCTION_SESSIONS: { get: forbidden, put: forbidden, delete: forbidden },
      AI: { run: forbidden },
      ASSETS: { fetch: assets },
    }
    for (const host of ["unwrapped.partial.to", "unwrapped.entire.io", "unexpected.invalid"]) {
      for (const method of ["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"]) {
        for (const path of ["/api/me", ...denied]) {
          const response = await worker.fetch(
            new Request(`https://${host}${path}`, {
              method,
              headers: {
                cookie: "uw_session=legacy; uw_flow=legacy",
                authorization: "Bearer owner-secret",
              },
            }),
            env,
          )
          const me = path === "/api/me" && method === "GET"
          expect(response.status, `${method} ${path} on ${host}`).toBe(me ? 200 : 403)
          expect(response.headers.get("cache-control")).toBe("private, no-store")
          expect(response.headers.get("set-cookie")).toBeNull()
          expect(await response.json()).toEqual(
            me ? { handle: null, mode: null, signInAvailable: false } : { error: "unavailable" },
          )
        }
      }
    }
    expect(forbidden).not.toHaveBeenCalled()
    expect(assets).not.toHaveBeenCalled()
    for (const path of ["/", "/preview/unwrapped.html", "/assets/app.js", "/some/page"]) {
      const request = new Request(`https://unexpected.invalid${path}`)
      const response = await worker.fetch(request, env)
      expect(response.status).toBe(203)
      expect(response.headers.get("x-asset")).toBe("preserved")
      expect(await response.text()).toBe("static preview")
      expect(assets).toHaveBeenLastCalledWith(request)
    }
  },
)
