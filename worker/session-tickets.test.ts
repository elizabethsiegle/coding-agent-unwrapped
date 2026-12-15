/// <reference types="node" />
import { readFileSync } from "node:fs"
import ts from "typescript"
import { EncryptJWT, exportPKCS8, exportSPKI, generateKeyPair, jwtDecrypt, jwtVerify } from "jose"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PROFILES, type Profile } from "./deployment"
import { assertionKeysFor, ed25519Key, rsaKey } from "./testKeys"
import type { AssertionAlg } from "./tickets"

const HOST = "https://unwrapped.partial.to"
const ISSUER = "https://us.auth.partial.to"
let active: Profile
let endpointIssuer: string | undefined
const ACTIVITY = "/api/activity"
const ME = "/api/me"
let store: Map<string, string>
let network: ReturnType<typeof vi.fn>
let kv: KVNamespace
let home: string, lifetime: number, tokenLifetime: number, handle: string
let redirect: string, used: boolean
let profile: unknown, profileStatus: number
let assertionKey: string, publicKey: CryptoKey, cookieKey: Uint8Array
let mode: AssertionAlg
// Fresh modules per test: auth.ts holds an isolate-wide discovery cache.
let worker: (typeof import("./staging"))["default"]
let auth: typeof import("./auth")
let data: typeof import("./data")
let tickets: typeof import("./tickets")
let replacement: string | undefined, ticketFailure: string | undefined
let tokenClaims: Record<string, unknown>, delayed: boolean
let bootstrapFailure: string | undefined
let swapClaims: Record<string, unknown> | undefined
const accessToken = () =>
  `header.${btoa(
    JSON.stringify({
      iss: active.issuer,
      aud: active.issuer,
      client_id: active.clientId,
      sub: handle,
      exp: Math.floor(Date.now() / 1000) + lifetime,
      home_jurisdiction: home,
      ...tokenClaims,
    }),
  )}.signature`
async function unseal(cookie: string) {
  return (
    await jwtDecrypt(cookie.split("=")[1]!, cookieKey, {
      issuer: active.issuer,
      audience: active.origin,
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
    })
  ).payload
}
async function reseal(cookie: string, overrides: Record<string, unknown>) {
  return (
    "__Host-uw_session=" +
    (await new EncryptJWT({ ...(await unseal(cookie)), ...overrides })
      .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
      .encrypt(cookieKey))
  )
}
const json = (body: unknown) => Response.json(body)
function request(path: string, cookie = "", origin = active.origin, method = "GET") {
  return new Request(origin + path, { method, headers: { cookie, origin } })
}
function env(overrides: Record<string, unknown> = {}) {
  return {
    DEPLOYMENT_PROFILE: active.name,
    SESSIONS: kv,
    [active.sessionsBinding]: kv,
    [active.enabledVar]: "true",
    ENTIRE_ISSUER: active.issuer,
    ENTIRE_CLIENT_ID: active.clientId,
    [`${active.name.toUpperCase()}_ASSERTION_KEY`]: assertionKey,
    [`${active.name.toUpperCase()}_ASSERTION_ALG`]: mode,
    [`${active.name.toUpperCase()}_COOKIE_KEY`]: btoa(String.fromCharCode(...cookieKey)),
    ENTIRE_API_BASE_URL: "https://evil.example",
    ASSETS: { fetch: async () => new Response("static") },
    ...overrides,
  }
}
async function login(issuer = `&iss=${active.issuer}`) {
  const start = await worker.fetch(request("/auth/login"), env())
  expect(start.status).toBe(302)
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!
  const binding = start.headers.get("set-cookie")?.split(";")[0] ?? ""
  const path = `/auth/callback?code=provider-code&state=${state}${issuer}`
  const finish = await worker.fetch(request(path, binding), env())
  const session = finish.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("__Host-uw_session="))
  return { finish, path, binding, cookie: session?.split(";")[0] ?? "" }
}
beforeEach(async () => {
  vi.resetModules()
  ;[{ default: worker }, auth, data, tickets] = await Promise.all([
    import("./staging"),
    import("./auth"),
    import("./data"),
    import("./tickets"),
  ])
  mode = "RS256"
  ;({ pem: assertionKey, publicKey } = await assertionKeysFor(mode))
  cookieKey = crypto.getRandomValues(new Uint8Array(32))
  active = PROFILES.staging
  replacement = ticketFailure = bootstrapFailure = swapClaims = undefined
  tokenClaims = {}
  delayed = false
  endpointIssuer = undefined
  store = new Map()
  home = "us"
  profile = { global: { displayName: "Ada Lovelace" }, private: "profile-secret" }
  profileStatus = 200
  lifetime = 28800
  tokenLifetime = 28800
  handle = "alice"
  redirect = ""
  used = false
  kv = {
    get: vi.fn(async (key: string) => JSON.parse(store.get(key) ?? "null")),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value)
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key)
    }),
  } as unknown as KVNamespace
  network = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("openid-configuration")) {
      const issuer = endpointIssuer ?? active.issuer
      return json({
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/oauth/token",
        userinfo_endpoint: issuer + "/userinfo",
      })
    }
    if (url.includes("/authorize")) return new Response(null, { status: 302 })
    if (url.includes("/oauth/token")) {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      if (used) return new Response(null, { status: 400 })
      used = true
      return json({
        access_token: accessToken(),
        refresh_token: bootstrapFailure === "refresh" ? undefined : "never-store",
        expires_in: tokenLifetime,
      })
    }
    if (url.includes("/api/auth/session/")) {
      expect(init?.method).toBe("POST")
      expect(init?.redirect).toBe("manual")
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      const form = new URLSearchParams(String(init?.body))
      expect(form.get("client_id")).toBe(active.clientId)
      expect(form.get("client_assertion_type")).toBe(
        "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      )
      expect(form.has("client_secret")).toBe(false)
      expect(init?.headers).not.toHaveProperty("authorization")
      const { payload, protectedHeader } = await jwtVerify(
        form.get("client_assertion")!,
        publicKey,
        {
          issuer: active.clientId,
          subject: active.clientId,
          audience: active.issuer,
          algorithms: [mode],
        },
      )
      expect(protectedHeader.alg).toBe(mode)
      expect(payload.exp! - payload.iat!).toBe(60)
      expect(payload.jti).toMatch(/^[0-9a-f-]{36}$/)
      if (ticketFailure)
        return new Response(JSON.stringify({ error: ticketFailure }), { status: 401 })
      if (url.endsWith("/revoke")) return new Response(null)
      if (delayed && url.endsWith("/token"))
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7200000)
      if (url.endsWith("/swap")) expect(form.get("refresh_token")).toBe("never-store")
      if (url.endsWith("/swap") && bootstrapFailure === "swap") tokenClaims.sub = "stranger"
      if (url.endsWith("/swap") && swapClaims) Object.assign(tokenClaims, swapClaims)
      return json({
        access_token: accessToken(),
        token_type: "Bearer",
        expires_in: lifetime,
        ...(url.endsWith("/swap")
          ? { handle: "ents_predecessor" }
          : replacement
            ? { handle: replacement }
            : {}),
      })
    }
    if (redirect && url.includes(redirect))
      return new Response(null, { status: 302, headers: { location: "https://evil.example" } })
    if (url.endsWith("/userinfo")) {
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      return json({
        preferred_username: handle,
        sub: bootstrapFailure === "userinfo" ? "stranger" : handle,
      })
    }
    if (url === active.issuer + "/api/v1/me") {
      expect(init?.redirect).toBe("manual")
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      expect(init?.headers).toMatchObject({
        authorization: expect.stringContaining("Bearer header."),
      })
      if (profileStatus === 0) throw new DOMException("Timed out", "TimeoutError")
      return new Response(JSON.stringify(profile), {
        status: profileStatus,
        headers: { "content-type": "application/json", location: "https://evil.example" },
      })
    }
    throw new Error("Unexpected non-auth fetch: " + url)
  })
  vi.stubGlobal("fetch", network)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function expectSignedOut(response: Response) {
  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ handle: null, mode: null })
}
const spyConsole = () =>
  (["log", "warn", "error", "info", "debug"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => {}),
  )
it.each(["ASSERTION_KEY", "COOKIE_KEY"])(
  "missing, malformed or other-environment %s denies reads but clears admitted logout",
  async (key) => {
    const { cookie } = await login()
    const before = network.mock.calls.length
    for (const value of [undefined, "malformed"]) {
      const bindings = env({
        [`STAGING_${key}`]: value,
        [`PRODUCTION_${key}`]: env()[`STAGING_${key}`],
      })
      const read = await worker.fetch(request(ME, cookie), bindings)
      expect(read.status).toBe(200)
      expect(read.headers.get("set-cookie")).toBeNull()
      expect((await worker.fetch(request("/auth/login"), bindings)).status).toBe(403)
      expect(await (await worker.fetch(request("/api/me", cookie), bindings)).json()).toEqual({
        handle: null,
        mode: null,
        signInAvailable: false,
      })
      const logout = await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), bindings)
      expect(logout.status).toBe(502)
      expect(logout.headers.get("set-cookie")).toContain("Max-Age=0")
      expect(await logout.text()).toContain("revocation could not be confirmed")
    }
    expect(network).toHaveBeenCalledTimes(before)
  },
)
const MODES = ["RS256", "EdDSA"] as const
const pemBody = (pem: string) => pem.replace(/-----[^-]+-----|\s/g, "")
const swapKeys = async (alg: AssertionAlg) => {
  mode = alg
  ;({ pem: assertionKey, publicKey } = await assertionKeysFor(alg))
}
const assertionsSent = () =>
  network.mock.calls
    .filter(([url]) => String(url).includes("/api/auth/session/"))
    .map(([, init]) => new URLSearchParams(String(init?.body)).get("client_assertion")!)
const expectDenied = async (cookie: string, bindings: ReturnType<typeof env>) => {
  const before = network.mock.calls.length
  expect((await worker.fetch(request("/auth/login"), bindings)).status).toBe(403)
  expect(await (await worker.fetch(request(ME, cookie), bindings)).json()).toEqual({
    handle: null,
    mode: null,
    signInAvailable: false,
  })
  const logout = await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), bindings)
  expect(logout.status).toBe(502)
  expect(logout.headers.get("set-cookie")).toContain("Max-Age=0")
  expect(network).toHaveBeenCalledTimes(before)
}
describe.each(MODES)("%s assertions", (alg) => {
  beforeEach(() => swapKeys(alg))
  it(`signs verifiable assertions in ${alg} and completes login, resolve and logout`, async () => {
    const { cookie } = await login()
    expect((await worker.fetch(request(ME, cookie), env())).status).toBe(200)
    expect((await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), env())).status).toBe(
      302,
    )
    const routes = network.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes("/api/auth/session/"))
      .map((url) => url.split("/").at(-1))
    expect(routes).toEqual(["swap", "token", "revoke"])
    const assertions = assertionsSent()
    for (const assertion of assertions) {
      const { payload, protectedHeader } = await jwtVerify(assertion, publicKey, {
        algorithms: [alg],
      })
      expect(protectedHeader.alg).toBe(alg)
      expect(payload.exp! - payload.iat!).toBe(60)
    }
  })
  it(`assertions verify only under the configured ${alg} key`, async () => {
    await login()
    const other = alg === "EdDSA" ? await ed25519Key() : await rsaKey()
    const [assertion] = assertionsSent()
    await expect(jwtVerify(assertion!, other.publicKey, { algorithms: [alg] })).rejects.toThrow()
  })
  it(`denies ${alg} with the other kind's key`, async () => {
    const { cookie } = await login()
    const wrong = alg === "RS256" ? await ed25519Key() : await rsaKey()
    await expectDenied(cookie, env({ STAGING_ASSERTION_KEY: wrong.pem }))
  })
})
it("denies missing or unsupported ASSERTION_ALG", async () => {
  const { cookie } = await login()
  for (const value of [
    undefined,
    "",
    "eddsa",
    "rs256",
    "RS384",
    "ES256",
    "none",
    "EdDSA,RS256",
    "__proto__",
    "constructor",
    "toString",
  ])
    await expectDenied(cookie, env({ STAGING_ASSERTION_ALG: value }))
})
it.each(MODES)("denies RSA-2048, EC P-256 and public-only keys in %s mode", async (alg) => {
  await swapKeys(alg)
  const { cookie } = await login()
  const keys = [
    (await generateKeyPair("RS256", { extractable: true, modulusLength: 2048 })).privateKey,
    (await generateKeyPair("ES256", { extractable: true })).privateKey,
  ]
  const pems = await Promise.all(keys.map((key) => exportPKCS8(key)))
  pems.push(await exportSPKI(publicKey))
  for (const pem of pems) await expectDenied(cookie, env({ STAGING_ASSERTION_KEY: pem }))
})
it.each(MODES)("ignores another environment's ASSERTION_ALG in %s mode", async (alg) => {
  await swapKeys(alg)
  const { cookie } = await login()
  await expectDenied(
    cookie,
    env({ STAGING_ASSERTION_ALG: undefined, PRODUCTION_ASSERTION_ALG: alg }),
  )
})
it.each([
  ["EdDSA", "RS256"],
  ["RS256", "EdDSA"],
] as const)(
  "keeps a sealed session valid across an explicit %s to %s rotation",
  async (from, to) => {
    await swapKeys(from)
    const { cookie } = await login()
    const before = await (await worker.fetch(request(ME, cookie), env())).json()
    await swapKeys(to)
    const after = await (await worker.fetch(request(ME, cookie), env())).json()
    expect(before).toMatchObject({ handle: "alice" })
    expect(after).toEqual(before)
  },
)
it("never logs key material", async () => {
  const logs = spyConsole()
  const pems: string[] = []
  for (const alg of MODES) {
    await swapKeys(alg)
    pems.push(pemBody(assertionKey))
    used = false
    const { cookie } = await login()
    const wrong = alg === "RS256" ? await ed25519Key() : await rsaKey()
    pems.push(pemBody(wrong.pem))
    await expectDenied(cookie, env({ STAGING_ASSERTION_KEY: wrong.pem }))
  }
  const logged = JSON.stringify(logs.map((spy) => spy.mock.calls)).replace(/\\n|\s/g, "")
  for (const secret of [...pems, "ents_predecessor", ...assertionsSent()])
    expect(logged).not.toContain(secret)
  logs.forEach((spy) => spy.mockRestore())
})
it.each(["tampered", "encoding", "missing", "expired", "invalid_handle", "principal_mismatch"])(
  "logout never confirms %s without Core success",
  async (failure) => {
    let { cookie } = await login()
    if (failure === "tampered") cookie += "tampered"
    else if (failure === "encoding") cookie = "__Host-uw_session=%"
    else if (failure === "missing") cookie = ""
    else if (failure === "expired") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7200000)
    else ticketFailure = failure
    const res = await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), env())
    expect(res.status).toBe(502)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(await res.text()).toContain("revocation could not be confirmed")
  },
)
it.each(["decrypt", "sign"] as const)(
  "checks expiry after real asynchronous %s before Core fetch",
  async (phase) => {
    const { cookie } = await login()
    const deadline = (await unseal(cookie)).exp! * 1000
    const original = crypto.subtle[phase]
    vi.spyOn(crypto.subtle, phase).mockImplementation(async (...args: unknown[]) => {
      const result = await Reflect.apply(original, crypto.subtle, args)
      vi.spyOn(Date, "now").mockReturnValue(deadline)
      return result
    })
    const before = network.mock.calls.length
    const res = await worker.fetch(request(ME, cookie), env())
    await expectSignedOut(res)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(network).toHaveBeenCalledTimes(before)
  },
)
it.each([
  ["tampered", null],
  ["oversize", null],
  ["wrong key", null],
  ["iss", "https://evil.example"],
  ["aud", "https://evil.example"],
  ["ticket", "unknown"],
  ["sub", ""],
  ["handle", undefined],
  ["jti", 7],
  ["iat", undefined],
  ["exp", undefined],
  ["displayName", {}],
])("refuses invalid sealed cookie %s without Core or KV session access", async (field, value) => {
  let { cookie } = await login()
  if (field === "tampered") cookie += "bad"
  else if (field === "oversize") cookie = "__Host-uw_session=" + "x".repeat(4097)
  else if (field === "wrong key") cookieKey = crypto.getRandomValues(new Uint8Array(32))
  else cookie = await reseal(cookie, { [field]: value })
  const before = network.mock.calls.length
  vi.mocked(kv.get).mockClear()
  const res = await worker.fetch(request(ME, cookie), env())
  await expectSignedOut(res)
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  expect(network).toHaveBeenCalledTimes(before)
  expect(kv.get).not.toHaveBeenCalled()
})
it.each([
  [503, { error: "unavailable" }],
  [503, { error: "invalid_handle" }],
  [401, { error: "invalid_client" }],
  [401, { error: "unknown" }],
  [302, {}],
  [200, null],
  [200, { access_token: null }],
  [200, { token_type: "Basic" }],
  [200, { expires_in: "invalid" }],
  [200, { handle: "bad" }],
  [200, "malformed"],
  [0, "transport"],
  [0, "timeout"],
])("preserves cookie on unavailable protocol response %s/%j", async (status, body) => {
  const { cookie } = await login()
  const before = network.mock.calls.length
  network.mockImplementationOnce(async () => {
    if (!status)
      throw new DOMException("Unavailable", body === "timeout" ? "TimeoutError" : "NetworkError")
    const data =
      status === 200 && body && typeof body === "object"
        ? { access_token: accessToken(), token_type: "Bearer", expires_in: 28800, ...body }
        : body
    return new Response(body === "malformed" ? "{" : JSON.stringify(data), { status })
  })
  const res = await worker.fetch(request("/api/me", cookie), env())
  expect(res.status).toBe(502)
  expect(res.headers.get("set-cookie")).toBeNull()
  expect(await res.json()).toEqual({ error: "unavailable" })
  expect(network).toHaveBeenCalledTimes(before + 1)
})

it("hosted callback swaps refresh and never persists account credentials", async () => {
  const logs = spyConsole()
  const { cookie, finish } = await login()
  expect(network.mock.calls.filter(([url]) => String(url).endsWith("/swap"))).toHaveLength(1)
  const claims = await unseal(cookie)
  expect(claims).toMatchObject({
    ticket: "ents_predecessor",
    sub: "alice",
    handle: "alice",
    displayName: "Ada Lovelace",
  })
  expect(claims.exp! - claims.iat!).toBe(7200)
  expect(claims.jti).toBeTruthy()
  expect(Object.keys(claims).sort()).toEqual([
    "aud",
    "displayName",
    "exp",
    "handle",
    "iat",
    "iss",
    "jti",
    "sub",
    "ticket",
  ])
  expect(finish.headers.get("set-cookie")).toContain("HttpOnly; Secure; SameSite=Lax")
  expect(finish.headers.get("set-cookie")).not.toContain("Domain=")
  const viewer = await (await worker.fetch(request("/api/me", cookie), env())).text()
  const persisted = JSON.stringify([...store, logs.map((spy) => spy.mock.calls)]) + viewer
  for (const secret of ["header.", "never-store", "ents_predecessor"])
    expect(persisted).not.toContain(secret)
  logs.forEach((spy) => spy.mockRestore())
})

it("parallel viewer requests independently resolve the predecessor and preserve every successor deadline", async () => {
  const { cookie } = await login()
  const original = await unseal(cookie)
  replacement = "ents_successor"
  const before = network.mock.calls.length
  const responses = await Promise.all(
    Array.from({ length: 15 }, () => worker.fetch(request(ME, cookie), env())),
  )
  expect(responses.map((res) => res.status)).toEqual(Array(15).fill(200))
  const resolutions = network.mock.calls.slice(before)
  expect(resolutions).toHaveLength(15)
  for (const [url, init] of resolutions) {
    expect(String(url)).toBe(active.issuer + "/api/auth/session/token")
    expect(new URLSearchParams(String(init?.body)).get("handle")).toBe("ents_predecessor")
  }
  for (const res of responses)
    expect(await unseal(res.headers.get("set-cookie")!.split(";")[0]!)).toMatchObject({
      ticket: "ents_successor",
      iat: original.iat,
      exp: original.exp,
      jti: original.jti,
    })
  const successor = responses[0]!.headers.get("set-cookie")!.split(";")[0]!
  replacement = undefined
  expect((await worker.fetch(request(ME, successor), env())).headers.get("set-cookie")).toBeNull()
  expect(new URLSearchParams(String(network.mock.calls.at(-1)![1]?.body)).get("handle")).toBe(
    "ents_successor",
  )
  replacement = "ents_successor"
  const responseJson = Response.json.bind(Response)
  vi.spyOn(Response, "json").mockImplementation((body, init) => {
    if (body && typeof body === "object" && "signInAvailable" in body)
      throw new Error("response construction failed")
    return responseJson(body, init)
  })
  const failure = await worker.fetch(request(ME, cookie), env())
  expect(failure.status).toBe(502)
  expect(await unseal(failure.headers.get("set-cookie")!.split(";")[0]!)).toMatchObject({
    ticket: "ents_successor",
    exp: original.exp,
    jti: original.jti,
  })
})
it("rejects Core delayed past the original deadline before any account API use", async () => {
  const { cookie } = await login()
  replacement = "ents_successor"
  delayed = true
  const before = network.mock.calls.length
  const res = await worker.fetch(request(ME, cookie), env())
  await expectSignedOut(res)
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  expect(network.mock.calls.slice(before).map(([url]) => String(url))).toEqual([
    ISSUER + "/api/auth/session/token",
  ])
  vi.restoreAllMocks()
})
it.each(["invalid_client", "unavailable", "unknown"])(
  "preserves a valid cookie on %s",
  async (error) => {
    const { cookie } = await login()
    ticketFailure = error
    const res = await worker.fetch(request("/api/me", cookie), env())
    expect(res.status).toBe(502)
    expect(res.headers.get("set-cookie")).toBeNull()
  },
)
it.each([
  "invalid_handle",
  "account suspended",
  "account removed",
  "account not active",
  "principal_mismatch",
])("clears known ended %s", async (error) => {
  const { cookie } = await login()
  ticketFailure = error
  const res = await worker.fetch(request(ME, cookie), env())
  await expectSignedOut(res)
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
})
it.each([undefined, "invalid_client", "unavailable"])(
  "logout directly revokes and truthfully reports %s",
  async (error) => {
    const { cookie } = await login()
    ticketFailure = error
    const before = network.mock.calls.length
    for (let i = 0; i < 2; i++) {
      const res = await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), env())
      expect(res.status).toBe(error ? 502 : 302)
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
      if (error) expect(await res.text()).toContain("revocation could not be confirmed")
    }
    expect(network.mock.calls.slice(before).map(([url]) => String(url))).toEqual(
      Array(2).fill(ISSUER + "/api/auth/session/revoke"),
    )
  },
)
it.each([
  ["iss", "https://evil.example"],
  ["aud", "https://evil.example"],
  ["client_id", "other"],
  ["sub", "stranger"],
  ["exp", 0],
  ["exp", "invalid"],
  ["home_jurisdiction", "unknown"],
  ...["iss", "aud", "client_id", "sub", "exp", "home_jurisdiction"].map(
    (field): [string, unknown] => [field, undefined],
  ),
])("preserves the cookie but refuses invalid resolved %s", async (field, value) => {
  const { cookie } = await login()
  tokenClaims = { [field]: value }
  const before = network.mock.calls.length
  const res = await worker.fetch(request(ME, cookie), env())
  expect(res.status).toBe(502)
  expect(res.headers.get("set-cookie")).toBeNull()
  expect(network.mock.calls.slice(before)).toHaveLength(1)
  used = false
  expect((await login()).cookie).toBe("")
})
it("accepts a singleton issuer audience array on login and on resolved tokens", async () => {
  tokenClaims = { aud: [active.issuer] }
  const { cookie } = await login()
  expect(cookie).not.toBe("")
  const res = await worker.fetch(request(ME, cookie), env())
  expect(res.status).toBe(200)
  expect(await res.json()).toMatchObject({ handle: "alice" })
})
const badAudiences: [string, () => unknown][] = [
  ["empty array", () => []],
  ["other issuer array", () => ["https://evil.example"]],
  ["issuer then other", () => [active.issuer, "https://evil.example"]],
  ["other then issuer", () => ["https://evil.example", active.issuer]],
  ["duplicated issuer", () => [active.issuer, active.issuer]],
  ["issuer and number", () => [active.issuer, 1]],
  ["number array", () => [123]],
  ["nested array", () => [[active.issuer]]],
  ["null element", () => [null]],
  ["object", () => ({})],
  ["null", () => null],
  ["number", () => 123],
  ["empty string", () => ""],
]
it.each(badAudiences)("refuses malformed aud (%s) on login", async (_name, aud) => {
  tokenClaims = { aud: aud() }
  expect((await login()).cookie).toBe("")
  expect([...store.keys()].some((key) => key.startsWith("hosted-session:"))).toBe(false)
})
it.each([
  ["other issuer array", () => ["https://evil.example"]],
  ["issuer then other", () => [active.issuer, "https://evil.example"]],
])("refuses malformed aud (%s) only on the swap response", async (_name, aud) => {
  swapClaims = { aud: aud() }
  expect((await login()).cookie).toBe("")
  expect([...store.keys()].some((key) => key.startsWith("hosted-session:"))).toBe(false)
})
it("accepts a singleton issuer audience array only on the swap response", async () => {
  swapClaims = { aud: [active.issuer] }
  expect((await login()).cookie).not.toBe("")
})
it.each(badAudiences)("refuses malformed resolved aud (%s)", async (_name, aud) => {
  const { cookie } = await login()
  tokenClaims = { aud: aud() }
  const res = await worker.fetch(request(ME, cookie), env())
  expect(res.status).toBe(502)
  expect(res.headers.get("set-cookie")).toBeNull()
})
it.each(["refresh", "userinfo", "swap", "invalid_client"])(
  "refuses bootstrap %s without persistent credentials",
  async (failure) => {
    bootstrapFailure = failure
    if (failure === "invalid_client") ticketFailure = failure
    expect((await login()).cookie).toBe("")
    expect([...store.keys()].some((key) => key.startsWith("hosted-session:"))).toBe(false)
    expect([...store.values()].join()).not.toContain("never-store")
  },
)
it.each([
  "https://preview.workers.dev",
  "https://evil.example",
  "http://unwrapped.partial.to",
  "https://unwrapped.partial.to.evil.example",
])("denies dynamic work on %s before storage or credentials", async (origin) => {
  for (const path of [
    "/auth/login",
    "/auth/callback?code=x&state=x",
    ME,
    ACTIVITY,
    "/api/words",
    "/auth/token",
  ]) {
    const res = await worker.fetch(request(path, "uw_session=legacy", origin), env())
    expect(res.status).toBe(403)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(res.headers.get("cache-control")).toBe("private, no-store")
  }
  expect(kv.get).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
  expect(await (await worker.fetch(request("/", "", origin), env())).text()).toBe("static")
})
it.each([undefined, "", "false"])("requires explicit opt-in %s", async (flag) => {
  const res = await worker.fetch(request("/api/me"), env({ STAGING_ENABLED: flag }))
  expect(await res.json()).toEqual({ handle: null, mode: null, signInAvailable: false })
  expect((await worker.fetch(request("/auth/login"), env({ STAGING_ENABLED: flag }))).status).toBe(
    403,
  )
  expect(kv.get).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
})
it.each([
  "/auth/token",
  "/api/sessions",
  "/api/trails",
  "/auth/refresh",
  "/api/unknown",
  ME + "?repo=x",
  ME + "?since=x",
  "/api/recap?since=2025-01-01&until=2026-01-01",
  "/auth/login?next=//evil.example",
  "/auth/callback?code=x&state=x&iss=https://evil.example",
  `/auth/callback?iss=${ISSUER}&iss=${ISSUER}`,
  "/auth/callback?code=x&state=x&unknown=x",
])("rejects forbidden path/query %s before dispatch", async (path) => {
  expect((await worker.fetch(request(path), env())).status).toBe(403)
  expect(kv.get).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
})
it("rejects methods, missing/wrong logout Origin and malicious owner config", async () => {
  expect((await worker.fetch(request("/api/me", "", HOST, "POST"), env())).status).toBe(403)
  for (const origin of [null, "https://evil.example"]) {
    const req = new Request(HOST + "/auth/logout", {
      method: "POST",
      headers: origin ? { origin } : {},
    })
    expect((await worker.fetch(req, env())).status).toBe(403)
  }
  await expectSignedOut(await worker.fetch(request(ME, "uw_session=legacy"), env()))
  expect(network).not.toHaveBeenCalled()
})
it("binds PKCE to a short host-only browser cookie", async () => {
  const start = await worker.fetch(request("/auth/login"), env())
  const location = new URL(start.headers.get("location")!)
  expect(location.searchParams.get("scope")).toBe("openid profile offline_access")
  expect(location.searchParams.get("code_challenge_method")).toBe("S256")
  expect(location.searchParams.get("code_challenge")).toHaveLength(43)
  expect(start.headers.get("set-cookie")).toMatch(
    /^__Host-uw_flow=[\w.-]+; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=300$/,
  )
})
const CLEAR_FLOW = "__Host-uw_flow=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"
const discoveries = () =>
  network.mock.calls.filter(([url]) => String(url).endsWith("openid-configuration")).length
const exchanges = () =>
  network.mock.calls.filter(([url]) => String(url).includes("/oauth/token")).length
async function begin() {
  const start = await worker.fetch(request("/auth/login"), env())
  const authorize = new URL(start.headers.get("location") ?? HOST).searchParams
  return {
    status: start.status,
    state: authorize.get("state")!,
    challenge: authorize.get("code_challenge"),
    flow: start.headers.get("set-cookie")?.split(";")[0] ?? "",
  }
}
const callback = (state: string, cookie: string, query = "code=provider-code&state=") =>
  worker.fetch(request(`/auth/callback?${query}${state}`, cookie), env())
describe("stateless sign-in start", () => {
  it("costs no KV and one discovery fetch for a burst of anonymous starts", async () => {
    const starts = [await begin()]
    starts.push(...(await Promise.all(Array.from({ length: 50 }, begin))))
    expect(starts.map(({ status }) => status)).toEqual(Array(51).fill(302))
    expect(starts.every(({ flow }) => flow.startsWith("__Host-uw_flow=ey"))).toBe(true)
    expect(new Set(starts.map(({ flow }) => flow)).size).toBe(51)
    expect(kv.put).not.toHaveBeenCalled()
    expect(kv.get).not.toHaveBeenCalled()
    expect(discoveries()).toBe(1)
  })
  // A promise created by one request must not be awaited by another under workerd.
  it("shares no in-flight discovery between concurrent starts", async () => {
    await Promise.all([begin(), begin()])
    expect(discoveries()).toBe(2)
  })
  it("keeps a cached success when a racing discovery fetch fails later", async () => {
    network
      .mockImplementationOnce(network.getMockImplementation()!)
      .mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        return new Response(null, { status: 503 })
      })
    const raced = await Promise.all([begin(), begin()])
    expect(raced.map(({ status }) => status)).toEqual([302, 502])
    expect((await begin()).status).toBe(302)
    expect(discoveries()).toBe(2)
  })
  it("refetches discovery once after ten minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    await begin()
    vi.setSystemTime(Date.now() + 599_000)
    await begin()
    expect(discoveries()).toBe(1)
    vi.setSystemTime(Date.now() + 2_000)
    await begin()
    await begin()
    expect(discoveries()).toBe(2)
  })
  it("memoizes a failed refetch after a success has expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    await begin()
    vi.setSystemTime(Date.now() + 601_000)
    network.mockImplementationOnce(async () => new Response(null, { status: 503 }))
    expect((await begin()).status).toBe(502)
    vi.setSystemTime(Date.now() + 9_000)
    expect((await begin()).status).toBe(502)
    expect(discoveries()).toBe(2)
    vi.setSystemTime(Date.now() + 2_000)
    expect((await begin()).status).toBe(302)
    expect(discoveries()).toBe(3)
  })
  it.each([
    [
      "an upstream failure",
      () => network.mockImplementationOnce(async () => new Response(null, { status: 503 })),
    ],
    ["off-origin endpoints", () => (endpointIssuer = "https://evil.example")],
  ])("retries discovery after %s only after ten seconds", async (_name, fail) => {
    vi.useFakeTimers({ toFake: ["Date"] })
    fail()
    expect((await begin()).status).toBe(502)
    endpointIssuer = undefined
    vi.setSystemTime(Date.now() + 9_000)
    expect((await begin()).status).toBe(502)
    expect(discoveries()).toBe(1)
    vi.setSystemTime(Date.now() + 2_000)
    expect((await begin()).status).toBe(302)
    expect(discoveries()).toBe(2)
  })
})
describe("callback flow cookie", () => {
  it("exchanges a matching flow, signs in and clears the flow", async () => {
    const { state, flow, challenge } = await begin()
    const res = await callback(state, flow)
    expect(res.headers.get("location")).toBe(HOST + "/")
    const [, exchange] = network.mock.calls.find(([url]) => String(url).includes("/oauth/token"))!
    const verifier = new URLSearchParams(String(exchange?.body)).get("code_verifier")!
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))
    expect(Buffer.from(digest).toString("base64url")).toBe(challenge)
    expect(res.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^__Host-uw_session=/),
      CLEAR_FLOW,
    ])
    expect(exchanges()).toBe(1)
  })
  const tamper = (flow: string) => {
    const parts = flow.split(".")
    parts[3] = (parts[3]![0] === "A" ? "B" : "A") + parts[3]!.slice(1)
    return parts.join(".")
  }
  it.each<[string, (state: string, flow: string) => Promise<[string, string]>]>([
    ["a missing cookie", async (state) => [state, ""]],
    ["another flow's state", async (_state, flow) => [(await begin()).state, flow]],
    ["a tampered cookie", async (state, flow) => [state, tamper(flow)]],
    ["a garbled cookie", async (state) => [state, "__Host-uw_flow=%"]],
    ["a non-JWE cookie", async (state) => [state, "__Host-uw_flow=not.a.flow"]],
    ["an oversized cookie", async (state) => [state, "__Host-uw_flow=" + "a".repeat(5000)]],
    [
      "an expired cookie",
      async (state, flow) => {
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000)
        return [state, flow]
      },
    ],
    [
      "a session ticket presented as the flow",
      async (state) => {
        const { cookie } = await login()
        return [state, cookie.replace("__Host-uw_session=", "__Host-uw_flow=")]
      },
    ],
  ])("rejects %s before any exchange and clears the flow", async (_name, arrange) => {
    const { state: issued, flow: issuedFlow } = await begin()
    const [state, cookie] = await arrange(issued, issuedFlow)
    const before = exchanges()
    const res = await callback(state, cookie)
    expect(res.status).toBe(302)
    expect(res.headers.get("location")).toBe(HOST + "/?error=expired")
    expect(res.headers.getSetCookie()).toEqual([CLEAR_FLOW])
    expect(exchanges()).toBe(before)
  })
  it("does not accept a flow cookie as a session ticket", async () => {
    const { flow } = await begin()
    const res = await worker.fetch(
      request(ME, flow.replace("__Host-uw_flow=", "__Host-uw_session=")),
      env(),
    )
    await expectSignedOut(res)
    expect(res.headers.get("set-cookie")).toContain("__Host-uw_session=; ")
  })
  it.each([
    ["error=access_denied", "/?error=access_denied"],
    ["state=", "/?error=bad_callback"],
  ])("clears the flow on the %s redirect without an exchange", async (query, location) => {
    const { flow } = await begin()
    const res = await callback("", flow, query)
    expect(res.headers.get("location")).toBe(HOST + location)
    expect(res.headers.getSetCookie()).toEqual([CLEAR_FLOW])
    expect(exchanges()).toBe(0)
  })
  it.each([
    ["an extra error_description", "error=access_denied&error_description=x&state=s", {}],
    ["a mismatched iss", "code=x&state=s&iss=https://evil.example", {}],
    ["a duplicated key", "code=x&state=s&state=s", {}],
    ["unavailable tickets", "code=x&state=s", { STAGING_COOKIE_KEY: undefined }],
  ])(
    "clears the flow on a callback denied before dispatch for %s",
    async (_name, query, overrides) => {
      const { flow } = await begin()
      const res = await worker.fetch(request(`/auth/callback?${query}`, flow), env(overrides))
      expect(res.status).toBe(403)
      expect(res.headers.getSetCookie()).toEqual([CLEAR_FLOW])
      expect(exchanges()).toBe(0)
    },
  )
  it.each([
    [
      "a foreign host",
      () => request("/auth/callback?code=x&state=s", "", "https://evil.example"),
      {},
    ],
    [
      "a disabled deployment",
      () => request("/auth/callback?code=x&state=s"),
      { STAGING_ENABLED: "false" },
    ],
  ])("leaves the flow cookie alone on a callback to %s", async (_name, build, overrides) => {
    const res = await worker.fetch(build(), env(overrides))
    expect(res.status).toBe(403)
    expect(res.headers.getSetCookie()).toEqual([])
  })
  it("leaves the flow cookie alone on other denied routes", async () => {
    const { flow } = await begin()
    const res = await worker.fetch(request("/auth/login?next=/", flow), env())
    expect(res.status).toBe(403)
    expect(res.headers.getSetCookie()).toEqual([])
  })
  it("clears the flow when the exchange fails or sign-in throws", async () => {
    used = true
    let { state, flow } = await begin()
    const failed = await callback(state, flow)
    expect(failed.headers.get("location")).toBe(HOST + "/?error=exchange_failed")
    expect(failed.headers.getSetCookie()).toEqual([CLEAR_FLOW])
    used = false
    bootstrapFailure = "refresh"
    ;({ state, flow } = await begin())
    const thrown = await callback(state, flow)
    expect(thrown.status).toBe(502)
    expect(thrown.headers.getSetCookie()).toEqual([CLEAR_FLOW])
  })
})
it("caps the original browser session at two hours without persistent account credentials", async () => {
  const { finish, cookie } = await login()
  const maxAge = Number(/Max-Age=(\d+)/.exec(finish.headers.get("set-cookie")!)![1])
  expect(maxAge).toBeGreaterThan(7190)
  expect(maxAge).toBeLessThanOrEqual(7200)
  expect([...store.values()].join()).not.toContain("never-store")
  const state = await unseal(cookie)
  expect(Date.now() + maxAge * 1000).toBeLessThanOrEqual(state.exp! * 1000)
  expect(await (await worker.fetch(request(ME, cookie), env())).json()).toMatchObject({
    handle: "alice",
    mode: "visitor",
  })
  const before = network.mock.calls.length
  vi.spyOn(Date, "now").mockReturnValue(state.exp! * 1000)
  await expectSignedOut(await worker.fetch(request(ME, cookie), env()))
  expect(network).toHaveBeenCalledTimes(before)
})
it.each([
  [90, 28800],
  [28800, 90],
])(
  "honors shorter issuer/token deadline %s/%s without refreshing",
  async (issuerSeconds, responseSeconds) => {
    lifetime = issuerSeconds
    tokenLifetime = responseSeconds
    const { cookie, finish } = await login("")
    expect(finish.headers.get("set-cookie")).toMatch(/Max-Age=8\d|Max-Age=90/)
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 91000)
    await expectSignedOut(await worker.fetch(request(ME, cookie), env()))
    expect(network.mock.calls.filter(([url]) => String(url).includes("/oauth/token"))).toHaveLength(
      1,
    )
    vi.restoreAllMocks()
  },
)
it.each(["unknown", "", "too-short", "userinfo"])("fails closed for %s", async (failure) => {
  if (failure === "unknown" || failure === "") home = failure
  if (failure === "too-short") lifetime = 30
  if (failure === "userinfo") redirect = failure
  const { cookie } = await login()
  expect(cookie).toBe("")
})
it("leaves replay of a still-held flow cookie to provider code consumption", async () => {
  const { path, binding, cookie } = await login()
  expect(cookie).not.toBe("")
  const replay = await worker.fetch(request(path, binding), env())
  expect(replay.headers.get("set-cookie") ?? "").not.toContain("__Host-uw_session=")
  expect(replay.headers.get("location")).toBe(HOST + "/?error=exchange_failed")
  expect(exchanges()).toBe(2)
})
it("clears the cookie even when eventual KV logout deletion fails", async () => {
  const { cookie } = await login()
  vi.mocked(kv.delete).mockRejectedValue(new Error("KV unavailable"))
  const res = await worker.fetch(request("/auth/logout", cookie, HOST, "POST"), env())
  expect(res.status).toBe(302)
  expect(res.headers.get("set-cookie")).toContain("__Host-uw_session=; ")
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  expect(res.headers.get("cache-control")).toBe("private, no-store")
})

it("rejects a malformed token-response deadline before storing a hosted session", async () => {
  tokenLifetime = "invalid" as unknown as number
  const { cookie } = await login()
  expect(cookie).toBe("")
  expect([...store.keys()].some((key) => key.startsWith("hosted-session:"))).toBe(false)
})

it.each([undefined, "staging"])(
  "configured entrypoint %s denies dynamic work with opt-in off",
  async (environment) => {
    const config = ts.parseConfigFileTextToJson(
      "wrangler.jsonc",
      readFileSync("wrangler.jsonc", "utf8"),
    ).config
    const selected = environment ? { ...config, ...config.env?.[environment] } : config
    expect(selected.vars).toMatchObject({
      DEPLOYMENT_PROFILE: "staging",
      ENTIRE_CLIENT_ID: PROFILES.staging.clientId,
    })
    expect(selected.vars.STAGING_ENABLED ?? "false").toBe("false")
    const configured = (await import("../" + selected.main)).default
    const deployed = env({
      STAGING_ENABLED: undefined,
      STAGING_SESSIONS: selected.kv_namespaces ? kv : undefined,
      ...selected.vars,
    })
    const response = await configured.fetch(request("/api/me"), deployed)
    expect(await response.json()).toEqual({ handle: null, mode: null, signInAvailable: false })
    expect((await configured.fetch(request("/auth/login"), deployed)).status).toBe(403)
    expect(kv.get).not.toHaveBeenCalled()
    expect(network).not.toHaveBeenCalled()
    const enabled = env({ ...selected.vars, STAGING_ENABLED: "true" })
    expect((await configured.fetch(request("/auth/login"), enabled)).status).toBe(302)
    expect(selected.workers_dev).toBe(false)
    expect(selected.routes).toBeUndefined()
    expect(selected.observability.enabled).toBe(false)
    expect(selected.kv_namespaces).toEqual(
      environment ? [{ binding: "STAGING_SESSIONS" }] : undefined,
    )
  },
)

it("retains only an optional display name without replacing identity or rereading the profile", async () => {
  handle = "google_generated_123"
  const { cookie, finish } = await login()
  expect(finish.status).toBe(302)
  const viewer = await (await worker.fetch(request("/api/me", cookie), env())).json()
  expect(viewer).toMatchObject({ handle, displayName: "Ada Lovelace" })
  expect(JSON.stringify(viewer)).not.toContain("header.")
  const stored = await unseal(cookie)
  expect(stored).toMatchObject({ handle, displayName: "Ada Lovelace" })
  expect([...store.values()].join()).not.toContain("profile-secret")
  expect((await worker.fetch(request(ME, cookie), env())).status).toBe(200)
  await worker.fetch(request("/api/me", cookie), env())
  expect(network.mock.calls.filter(([url]) => String(url) === ISSUER + "/api/v1/me")).toHaveLength(
    1,
  )
})
it.each([503, 302, 0, "missing", "nonstring"])(
  "profile failure %s is display-only, never sign-in failure",
  async (failure) => {
    profileStatus = typeof failure === "number" ? failure : 200
    if (failure === "missing") profile = { global: {} }
    if (failure === "nonstring") profile = { global: { displayName: 42 } }
    const { cookie, finish } = await login()
    expect(finish.status).toBe(302)
    const viewer = await (await worker.fetch(request("/api/me", cookie), env())).json()
    expect(viewer).toMatchObject({ handle })
    expect(viewer).not.toHaveProperty("displayName")
    expect(JSON.stringify(viewer)).not.toContain("header.")
    expect((await worker.fetch(request(ME, cookie), env())).status).toBe(200)
  },
)

it.each(["/api/sessions", "/api/trails"])(
  "keeps authenticated data route %s denied before ticket or account API use",
  async (path) => {
    const { cookie } = await login()
    const before = network.mock.calls.length
    vi.mocked(kv.get).mockClear()
    for (const method of ["GET", "POST"]) {
      const res = await worker.fetch(request(path, cookie, active.origin, method), env())
      expect(res.status).toBe(403)
      expect(res.headers.get("cache-control")).toBe("private, no-store")
      expect(res.headers.get("set-cookie")).toBeNull()
    }
    expect(network).toHaveBeenCalledTimes(before)
    expect(kv.get).not.toHaveBeenCalled()
  },
)
describe("hosted words", () => {
  const FRAGMENT = "/api/v1/me/sessions"
  const SENTINEL = "SENTINEL-prompt-4471"
  const QUERY =
    "timeframe=last-6-months&limit=1000&since=2026-01-01T00:00:00Z&until=2026-12-31T23:59:59Z"
  const row = (id: string, extra: Record<string, unknown> = {}) => ({
    sessionId: id,
    startedAt: "2026-03-01T10:00:00Z",
    prompt: `please refactor widget code ${id === "s1" ? SENTINEL : ""}`,
    repo: "private/repo",
    name: "private name",
    ...extra,
  })
  const body = (rows: unknown = [row("s1"), row("s2")]) => ({ sessions: rows, user: { id: "u1" } })
  const MODEL_ANSWER = {
    terms: ["refactor widget"],
    observation: "You often ask for a refactor of one widget at a time.",
  }
  let ai: { run: ReturnType<typeof vi.fn> }
  let upstreamBody: () => Response | Promise<Response>
  const post = (cookie = "", origin = active.origin) =>
    request("/api/words", cookie, origin, "POST")
  const call = (cookie: string, bindings = env({ AI: ai })) => worker.fetch(post(cookie), bindings)
  const sessionCalls = () => network.mock.calls.filter(([url]) => String(url).includes(FRAGMENT))
  const wordPuts = () =>
    vi.mocked(kv.put).mock.calls.filter(([key]) => String(key).startsWith("words:"))
  const wordGets = () =>
    vi.mocked(kv.get).mock.calls.filter(([key]) => String(key).startsWith("words:"))
  const lapse = () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 3600 * 1000)
  const expectExpired = async (res: Response) => {
    expect(res.status).toBe(401)
    expect(res.headers.get("cache-control")).toBe("private, no-store")
    expect(await res.json()).toEqual({ error: "session_expired" })
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    expect(wordPuts()).toHaveLength(0)
  }
  const signIn = async () => {
    used = false
    const { cookie } = await login()
    vi.mocked(kv.put).mockClear()
    vi.mocked(kv.get).mockClear()
    return cookie
  }
  beforeEach(() => {
    ai = { run: vi.fn(async () => ({ response: JSON.stringify(MODEL_ANSWER) })) }
    upstreamBody = () => json(body())
    const rest = network.getMockImplementation() as typeof fetch
    network.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes(FRAGMENT) ? upstreamBody() : rest(input, init),
    )
  })

  describe.each(Object.values(PROFILES))("$name profile", (selected) => {
    beforeEach(() => {
      active = selected
    })
    it.each(Object.keys(selected.apis))(
      "analyzes the signed-in account's %s home region sessions",
      async (region) => {
        home = region
        const cookie = await signIn()
        const res = await call(cookie)
        expect(res.status).toBe(200)
        expect(res.headers.get("cache-control")).toBe("private, no-store")
        expect(await res.json()).toMatchObject({
          sessions: 2,
          words: [{ term: "refactor widget", count: 2, sessions: 2 }],
          observation: MODEL_ANSWER.observation,
          model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
        })
        expect(sessionCalls()).toHaveLength(1)
        const [url, init] = sessionCalls()[0]!
        expect(String(url)).toBe(
          `${selected.apis[region]}${FRAGMENT}?${new URLSearchParams(QUERY)}`,
        )
        expect(init?.redirect).toBe("manual")
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        expect(init?.headers).toMatchObject({
          authorization: expect.stringMatching(/^Bearer header\./),
          accept: "application/json",
        })
        expect(JSON.stringify(network.mock.calls)).not.toContain("evil.example")
      },
    )
  })

  describe("admission", () => {
    it.each([
      ["GET", "/api/words", undefined],
      ["PUT", "/api/words", undefined],
      ["DELETE", "/api/words", undefined],
      ["HEAD", "/api/words", undefined],
      ["POST", "/api/words?x=1", undefined],
      ["POST", "/api/words/", undefined],
      ["POST", "/api/words", "missing"],
      ["POST", "/api/words", "http://unwrapped.partial.to"],
      ["POST", "/api/words", "other"],
      ["POST", "/api/words", "https://evil.example"],
    ])("denies %s %s with origin %s before any read", async (method, path, origin) => {
      const cookie = await signIn()
      const before = network.mock.calls.length
      const other = PROFILES.production.origin
      const headers: Record<string, string> = { cookie }
      if (origin !== "missing")
        headers.origin = origin === "other" ? other : (origin ?? active.origin)
      const res = await worker.fetch(
        new Request(active.origin + path, { method, headers }),
        env({ AI: ai }),
      )
      expect(res.status).toBe(403)
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(kv.get).not.toHaveBeenCalled()
      expect(network).toHaveBeenCalledTimes(before)
      expect(ai.run).not.toHaveBeenCalled()
    })
    it("admits a bare-query POST with exact Origin", async () => {
      const cookie = await signIn()
      // An empty search carries no selector, so it passes the same gate as logout.
      const res = await worker.fetch(
        new Request(active.origin + "/api/words?", {
          method: "POST",
          headers: { cookie, origin: active.origin },
        }),
        env({ AI: ai }),
      )
      expect(res.status).toBe(200)
    })
    it("denies a signed-in POST when the cookie key is missing", async () => {
      const cookie = await signIn()
      const before = network.mock.calls.length
      const res = await call(cookie, env({ AI: ai, STAGING_COOKIE_KEY: undefined }))
      expect(res.status).toBe(403)
      expect(network).toHaveBeenCalledTimes(before)
      expect(wordGets()).toHaveLength(0)
    })
  })

  describe("authentication and expiry", () => {
    it("answers 401 not_signed_in without a cookie, touching nothing", async () => {
      const before = network.mock.calls.length
      const res = await call("")
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: "not_signed_in" })
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(network).toHaveBeenCalledTimes(before)
      expect(kv.get).not.toHaveBeenCalled()
    })
    it("clears an invalid cookie", async () => {
      const cookie = await signIn()
      await expectExpired(await call(cookie + "tampered"))
      expect(sessionCalls()).toHaveLength(0)
      expect(wordGets()).toHaveLength(0)
    })
    it.each([
      ["ticket", () => lapse()],
      ["token", () => vi.spyOn(Date, "now").mockReturnValue(Date.now() + 90000)],
    ])("expires when the %s has lapsed before the request", async (kind, advance) => {
      if (kind === "token") lifetime = 60
      const cookie = await signIn()
      advance()
      await expectExpired(await call(cookie))
      expect(sessionCalls()).toHaveLength(0)
      expect(wordGets()).toHaveLength(0)
      expect(ai.run).not.toHaveBeenCalled()
    })
    it("expires when the session lapses during the cache read and discards the cached body", async () => {
      const cookie = await signIn()
      await call(cookie)
      vi.mocked(kv.put).mockClear()
      vi.mocked(kv.get).mockImplementation((async (key: string) => {
        if (key.startsWith("words:")) lapse()
        return JSON.parse(store.get(key) ?? "null")
      }) as never)
      const res = await call(cookie)
      await expectExpired(res)
      expect(sessionCalls()).toHaveLength(1)
    })
    it("expires when the session lapses during the upstream read", async () => {
      const cookie = await signIn()
      upstreamBody = () => (lapse(), json(body()))
      await expectExpired(await call(cookie))
      expect(ai.run).not.toHaveBeenCalled()
    })
    it("expires when the session lapses during the AI run and caches nothing", async () => {
      const cookie = await signIn()
      ai.run.mockImplementation(async () => (lapse(), { response: JSON.stringify(MODEL_ANSWER) }))
      const res = await call(cookie)
      await expectExpired(res)
    })
    it("clears rather than rotates the cookie when the session lapses mid-read", async () => {
      const cookie = await signIn()
      replacement = "ents_successor"
      upstreamBody = () => (lapse(), json(body()))
      const res = await call(cookie)
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
      expect(res.headers.get("set-cookie")).not.toContain("ents_successor")
    })
  })

  describe("upstream handling", () => {
    it("never follows a redirect", async () => {
      const cookie = await signIn()
      upstreamBody = () =>
        new Response(null, { status: 302, headers: { location: "https://evil.example/x" } })
      const res = await call(cookie)
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({ error: "unavailable" })
      expect(sessionCalls()[0]![1]?.redirect).toBe("manual")
      expect(JSON.stringify(network.mock.calls)).not.toContain("evil.example")
      expect(wordPuts()).toHaveLength(0)
    })
    it.each([401, 403, 500])("passes upstream %s through without its body", async (status) => {
      const cookie = await signIn()
      upstreamBody = () => new Response("secret internals", { status })
      const res = await call(cookie)
      expect(res.status).toBe(status)
      const text = await res.text()
      expect(text).not.toContain("secret internals")
      expect(JSON.parse(text)).toMatchObject({ error: "upstream_error", status })
    })
    it.each([
      ["non-array sessions", { sessions: "nope" }],
      ["missing sessions", {}],
      ["string body", "text"],
    ])("answers 502 and caches nothing for %s", async (_name, malformed) => {
      const cookie = await signIn()
      upstreamBody = () => json(malformed)
      const res = await call(cookie)
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({ error: "unavailable" })
      expect(wordPuts()).toHaveLength(0)
      expect(ai.run).not.toHaveBeenCalled()
    })
  })

  describe("privacy", () => {
    it("keeps prompts and extra upstream fields out of every output", async () => {
      const logs = spyConsole()
      const cookie = await signIn()
      const res = await call(cookie)
      const sinks = [
        await res.text(),
        JSON.stringify(vi.mocked(kv.put).mock.calls),
        JSON.stringify(ai.run.mock.calls),
        JSON.stringify(logs.map((spy) => spy.mock.calls)),
      ]
      expect(ai.run).toHaveBeenCalledTimes(1)
      expect(Object.keys(ai.run.mock.calls[0]![1]).sort()).toEqual([
        "max_tokens",
        "messages",
        "response_format",
        "temperature",
      ])
      for (const sink of sinks)
        for (const secret of [SENTINEL, "private/repo", "private name"])
          expect(sink).not.toContain(secret)
      const table = JSON.parse(ai.run.mock.calls[0]![1].messages[1].content)
      for (const entry of table)
        expect(Object.keys(entry).sort()).toEqual(["count", "sessions", "term"])
    })
  })

  describe("AI outcomes and caching", () => {
    it("caches a model result for a day", async () => {
      const cookie = await signIn()
      await call(cookie)
      expect(wordPuts()).toHaveLength(1)
      const [key, value, options] = wordPuts()[0]!
      expect(key).toMatch(/^words:v1:2026:[0-9a-f]{16}$/)
      expect(options).toEqual({ expirationTtl: 86400 })
      expect(JSON.parse(String(value)).model).not.toBeNull()
    })
    it.each([
      ["throws", () => ai.run.mockRejectedValue(new Error("down")), true],
      ["is absent", () => undefined, false],
    ])("falls back and caches for 300s when the AI %s", async (_name, arrange, bound) => {
      arrange()
      const cookie = await signIn()
      const bindings = env(bound ? { AI: ai } : {})
      const res = await call(cookie, bindings)
      expect(res.status).toBe(200)
      const first = await res.json()
      expect(first).toMatchObject({
        model: null,
        observation: null,
        words: expect.arrayContaining([{ term: "refactor", count: 2, sessions: 2 }]),
      })
      expect(wordPuts()).toHaveLength(1)
      expect(wordPuts()[0]![2]).toEqual({ expirationTtl: 300 })
      expect(await (await call(cookie, bindings)).json()).toEqual(first)
      expect(sessionCalls()).toHaveLength(1)
    })
    it("caches an empty result", async () => {
      const cookie = await signIn()
      upstreamBody = () => json(body([]))
      const res = await call(cookie)
      expect(await res.json()).toMatchObject({ sessions: 0, words: [], model: null })
      expect(wordPuts()).toHaveLength(1)
      expect(wordPuts()[0]![2]).toEqual({ expirationTtl: 86400 })
    })
    it("serves a cached result without reading upstream or AI", async () => {
      const cookie = await signIn()
      const first = await (await call(cookie)).json()
      const res = await call(cookie)
      expect(await res.json()).toEqual(first)
      expect(sessionCalls()).toHaveLength(1)
      expect(ai.run).toHaveBeenCalledTimes(1)
    })
  })

  describe("cache identity", () => {
    const keyAfter = async (cookie: string) => {
      vi.mocked(kv.put).mockClear()
      await call(cookie)
      return wordPuts()[0]![0] as string
    }
    it("serves a second sign-in of the same account from one read and one inference", async () => {
      const first = await signIn()
      const firstBody = await (await call(first)).json()
      const key = wordPuts()[0]![0]
      const second = await signIn()
      expect(second).not.toBe(first)
      const res = await call(second)
      expect(await res.json()).toEqual(firstBody)
      expect(wordGets().map(([k]) => k)).toEqual([key])
      expect(sessionCalls()).toHaveLength(1)
      expect(ai.run).toHaveBeenCalledTimes(1)
      expect(key).toMatch(/^words:v1:2026:[0-9a-f]{16}$/)
    })
    it("misses for a different account or profile", async () => {
      const aliceKey = await keyAfter(await signIn())
      store.delete(aliceKey)
      handle = "bob"
      const bobKey = await keyAfter(await signIn())
      expect(bobKey).not.toBe(aliceKey)
      handle = "alice"
      active = PROFILES.production
      expect(await keyAfter(await signIn())).not.toBe(aliceKey)
    })
    it("misses for another account after the first is cached", async () => {
      await call(await signIn())
      handle = "bob"
      expect(await (await call(await signIn())).json()).toBeTruthy()
      expect(sessionCalls()).toHaveLength(2)
      expect(ai.run).toHaveBeenCalledTimes(2)
    })
    it("misses for the same account under another profile after the first is cached", async () => {
      await call(await signIn())
      active = PROFILES.production
      expect((await call(await signIn())).status).toBe(200)
      expect(sessionCalls()).toHaveLength(2)
      expect(ai.run).toHaveBeenCalledTimes(2)
    })
    it("survives bearer renewal through the successor cookie", async () => {
      const cookie = await signIn()
      replacement = "ents_successor"
      const first = await call(cookie)
      const successor = first.headers.get("set-cookie")!.split(";")[0]!
      expect(wordPuts()).toHaveLength(1)
      const second = await call(successor)
      expect(second.status).toBe(200)
      expect(sessionCalls()).toHaveLength(1)
      expect(wordPuts()).toHaveLength(1)
      expect(second.headers.get("set-cookie")).toContain("__Host-uw_session=")
      expect(second.headers.get("cache-control")).toBe("private, no-store")
    })
    it("preserves the successor cookie when the upstream fails", async () => {
      const cookie = await signIn()
      replacement = "ents_successor"
      upstreamBody = () => new Response(null, { status: 500 })
      const res = await call(cookie)
      expect((await unseal(res.headers.get("set-cookie")!.split(";")[0]!)).ticket).toBe(
        "ents_successor",
      )
    })
  })
})
describe("hosted recap", () => {
  const SINCE = "2026-01-01T00:00:00.000Z"
  const UNTIL = "2027-01-01T00:00:00.000Z"
  const window = (since = SINCE, until = UNTIL) =>
    `/api/recap?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
  const upstreamBody = (extra: Record<string, unknown> = {}) => ({
    since: SINCE,
    until: UNTIL,
    updated_at: "2026-06-01T00:00:00.000Z",
    summary: {
      me: { sessions: 3, checkpoints: 4, tokens: 5, secret: "x" },
      repoCount: 2,
      activeDays: 1,
      repos: ["private/repo"],
    },
    agents: null,
    daily: [{ date: "2026-03-01", count: 2, repo: "private/repo" }],
    user: { id: "u1" },
    ...extra,
  })
  const projected = {
    since: SINCE,
    until: UNTIL,
    updated_at: "2026-06-01T00:00:00.000Z",
    summary: { me: { sessions: 3, checkpoints: 4, tokens: 5 }, repoCount: 2, activeDays: 1 },
    agents: null,
    daily: [{ date: "2026-03-01", count: 2 }],
  }
  const ACTIVITY_QUERY = "timeframe=last-3-months&timezone=Australia%2FSydney&limit=500"
  const activityPath = (query = ACTIVITY_QUERY) => `${ACTIVITY}?${query}`
  const activityBody = (extra: Record<string, unknown> = {}) => ({
    stats: { continuity_hours: 12, streak: 9 },
    hourly_contributions: [
      { date: "2026-03-01", hour: 5, agent: "codex", value: 2, repo: "private/repo" },
    ],
    daily: [{ date: "2026-03-01", count: 2, repo: "private/repo" }],
    repos: ["private/repo"],
    user: { id: "u1" },
    ...extra,
  })
  const activityProjected = {
    stats: { continuity_hours: 12 },
    hourly_contributions: [{ date: "2026-03-01", hour: 5, agent: "codex", value: 2 }],
  }
  const routes = [
    {
      name: "recap",
      path: window(),
      fragment: "/api/v1/me/recap",
      upstreamUrl: (base: string) =>
        `${base}/api/v1/me/recap?since=${encodeURIComponent(SINCE)}&until=${encodeURIComponent(UNTIL)}`,
      body: () => upstreamBody(),
      projected,
    },
    {
      name: "activity",
      path: activityPath(),
      fragment: "/api/v1/me/activity",
      upstreamUrl: (base: string) => `${base}/api/v1/me/activity?${ACTIVITY_QUERY}`,
      body: () => activityBody(),
      projected: activityProjected,
    },
  ]
  const upstream = (handler: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
    const rest = network.getMockImplementation() as typeof fetch
    network.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      routes.some((route) => String(input).includes(route.fragment))
        ? handler(String(input), init)
        : rest(input, init),
    )
  }
  const upstreamCalls = (fragment: string) =>
    network.mock.calls.filter(([url]) => String(url).includes(fragment))
  const recapCalls = () => upstreamCalls("/api/v1/me/recap")
  const expectPrivate = (res: Response) =>
    expect(res.headers.get("cache-control")).toBe("private, no-store")

  describe.each(Object.values(PROFILES))("$name profile", (selected) => {
    beforeEach(() => {
      active = selected
    })
    describe.each(routes)("$name", (route) => {
      it.each(Object.keys(selected.apis))(
        "serves the signed-in account's read from its %s home region apiBase",
        async (region) => {
          home = region
          const { cookie } = await login()
          upstream(() => json(route.body()))
          const res = await worker.fetch(request(route.path, cookie), env())
          expect(res.status).toBe(200)
          expectPrivate(res)
          expect(await res.json()).toEqual(route.projected)
          expect(upstreamCalls(route.fragment)).toHaveLength(1)
          const [url, init] = upstreamCalls(route.fragment)[0]!
          expect(String(url)).toBe(route.upstreamUrl(selected.apis[region]!))
          expect(init?.redirect).toBe("manual")
          expect(init?.signal).toBeInstanceOf(AbortSignal)
          expect(init?.headers).toMatchObject({
            authorization: expect.stringMatching(/^Bearer header\./),
            accept: "application/json",
          })
          expect(network.mock.calls.some(([u]) => String(u).includes("evil.example"))).toBe(false)
        },
      )
    })
  })

  it("admits every 2026 calendar month and the full year", async () => {
    const { cookie } = await login()
    upstream((url) => {
      const query = new URL(url).searchParams
      return json(upstreamBody({ since: query.get("since"), until: query.get("until"), daily: [] }))
    })
    const windows = Array.from({ length: 12 }, (_, month) => [
      new Date(Date.UTC(2026, month, 1)).toISOString(),
      new Date(Date.UTC(2026, month + 1, 1)).toISOString(),
    ])
    windows.push([SINCE, UNTIL])
    for (const [since, until] of windows)
      expect((await worker.fetch(request(window(since!, until!), cookie), env())).status).toBe(200)
  })

  it("canonicalizes date-only same-instant input in the upstream URL", async () => {
    const { cookie } = await login()
    upstream(() => json(upstreamBody()))
    const res = await worker.fetch(request(window("2026-01-01", "2027-01-01"), cookie), env())
    expect(res.status).toBe(200)
    expect(String(recapCalls()[0]![0])).toBe(
      `${active.apis.us}/api/v1/me/recap?since=${encodeURIComponent(SINCE)}&until=${encodeURIComponent(UNTIL)}`,
    )
  })

  it.each([
    ["2025 year", window("2025-01-01T00:00:00.000Z", SINCE)],
    ["inclusive year end", window(SINCE, "2026-12-31T23:59:59Z")],
    ["past the year", window(SINCE, "2027-01-02T00:00:00.000Z")],
    ["two months", window(SINCE, "2026-03-01T00:00:00.000Z")],
    ["february to april", window("2026-02-01T00:00:00.000Z", "2026-04-01T00:00:00.000Z")],
    ["non-UTC offset", window("2026-01-01T00:00:00+01:00", "2026-02-01T00:00:00+01:00")],
    ["extra param", window() + "&limit=5"],
    ["duplicate param", window() + "&since=" + SINCE],
    ["missing until", `/api/recap?since=${encodeURIComponent(SINCE)}`],
    ["december 2025", window("2025-12-01T00:00:00.000Z", SINCE)],
    ["13 months from december 2025", window("2025-12-01T00:00:00.000Z", UNTIL)],
    ["since not first of month", window("2026-01-15T00:00:00.000Z", "2026-02-01T00:00:00.000Z")],
    ["since not at midnight", window("2026-01-01T05:00:00.000Z", "2026-02-01T00:00:00.000Z")],
    ["unparseable since", window("garbage", UNTIL)],
    ["unparseable until", window(SINCE, "garbage")],
  ])("denies %s before ticket or network", async (_name, path) => {
    const { cookie } = await login()
    const before = network.mock.calls.length
    vi.mocked(kv.get).mockClear()
    const res = await worker.fetch(request(path, cookie), env())
    expect(res.status).toBe(403)
    expectPrivate(res)
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(network).toHaveBeenCalledTimes(before)
    expect(kv.get).not.toHaveBeenCalled()
  })

  it("denies POST before ticket or network", async () => {
    const { cookie } = await login()
    const before = network.mock.calls.length
    const res = await worker.fetch(request(window(), cookie, active.origin, "POST"), env())
    expect(res.status).toBe(403)
    expect(network).toHaveBeenCalledTimes(before)
  })

  it("drops upstream fields outside the projection", async () => {
    const { cookie } = await login()
    upstream(() =>
      json(
        upstreamBody({
          agents: {
            codex: {
              agentId: "codex",
              agentLabel: "Codex",
              repos: ["private/repo"],
              me: {
                checkpoints: 1,
                sessions: 2,
                skills: [{ skill: "s", count: 1, repo: "r" }],
                x: 1,
              },
            },
            gone: null,
          },
        }),
      ),
    )
    const body = await (await worker.fetch(request(window(), cookie), env())).json()
    expect(body).toEqual({
      ...projected,
      agents: {
        codex: {
          agentId: "codex",
          agentLabel: "Codex",
          me: { checkpoints: 1, sessions: 2, skills: [{ skill: "s", count: 1 }] },
        },
        gone: null,
      },
    })
    expect(JSON.stringify(body)).not.toContain("private/repo")
  })

  const summary = (top: Record<string, unknown> = {}, me: Record<string, unknown> = {}) => ({
    summary: {
      me: { sessions: 3, checkpoints: 4, tokens: 5, ...me },
      repoCount: 2,
      activeDays: 1,
      ...top,
    },
  })

  it("projects null agent entries and a null me through", async () => {
    const { cookie } = await login()
    const agents = { gone: null, bare: { agentId: "b", agentLabel: "B", me: null } }
    upstream(() => json(upstreamBody({ agents })))
    const res = await worker.fetch(request(window(), cookie), env())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ...projected, agents })
  })

  it.each([
    ["wrong since", { since: "2026-02-01T00:00:00.000Z" }],
    ["wrong until", { until: "2026-12-31T00:00:00.000Z" }],
    ["daily before window", { daily: [{ date: "2025-12-31", count: 1 }] }],
    ["daily at until", { daily: [{ date: "2027-01-01", count: 1 }] }],
    ["negative count", { daily: [{ date: "2026-03-01", count: -1 }] }],
    ["non-numeric tokens", summary({}, { tokens: "5" })],
    ["non-numeric repoCount", summary({ repoCount: "2" })],
    ["non-numeric activeDays", summary({ activeDays: "1" })],
    ["non-numeric me.sessions", summary({}, { sessions: "3" })],
    ["non-numeric me.checkpoints", summary({}, { checkpoints: "4" })],
    ["malformed updated_at", { updated_at: "yesterday" }],
    ["array body", []],
    ["string body", "recap"],
  ])("fails closed on %s", async (_name, override) => {
    const { cookie } = await login()
    upstream(() =>
      json(
        Array.isArray(override) || typeof override === "string" ? override : upstreamBody(override),
      ),
    )
    const res = await worker.fetch(request(window(), cookie), env())
    expect(res.status).toBe(502)
    expectPrivate(res)
    expect(await res.json()).toEqual({ error: "unavailable" })
  })

  describe.each(routes)("$name upstream handling", (route) => {
    it("rejects upstream redirects without following", async () => {
      const { cookie } = await login()
      upstream(
        () => new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }),
      )
      const res = await worker.fetch(request(route.path, cookie), env())
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({ error: "unavailable" })
      expect(upstreamCalls(route.fragment)).toHaveLength(1)
      expect(network.mock.calls.some(([u]) => String(u).includes("evil.example"))).toBe(false)
    })

    it.each([401, 403, 500])("passes upstream %s through without its body", async (status) => {
      const { cookie } = await login()
      upstream(() => new Response("secret internals", { status }))
      const res = await worker.fetch(request(route.path, cookie), env())
      expect(res.status).toBe(status)
      expectPrivate(res)
      const text = await res.text()
      expect(text).not.toContain("secret internals")
      expect(JSON.parse(text)).toMatchObject({ error: "upstream_error", status })
    })

    it("returns 401 not_signed_in without a cookie", async () => {
      const before = network.mock.calls.length
      const res = await worker.fetch(request(route.path), env())
      expect(res.status).toBe(401)
      expectPrivate(res)
      expect(await res.json()).toEqual({ error: "not_signed_in" })
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(network).toHaveBeenCalledTimes(before)
    })

    it("returns 401 session_expired and clears an invalid cookie", async () => {
      const { cookie } = await login()
      const res = await worker.fetch(request(route.path, cookie + "tampered"), env())
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: "session_expired" })
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
      expect(upstreamCalls(route.fragment)).toHaveLength(0)
    })

    it("returns session_expired when the session lapses during the upstream read", async () => {
      const { cookie } = await login()
      upstream(() => {
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 3600 * 1000)
        return json(route.body())
      })
      const res = await worker.fetch(request(route.path, cookie), env())
      expect(res.status).toBe(401)
      expect(await res.json()).toEqual({ error: "session_expired" })
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
    })

    it("expires before any upstream call when the session is already past expiry", async () => {
      const session = {
        accessToken: "t",
        handle: "alice",
        expiresAt: Date.now() - 1,
        apiBase: active.origin,
        wordsIdentity: "id",
      }
      const params = new URL(active.origin + route.path).searchParams
      await expect(
        data.readData(route.path.split("?")[0] as "/api/recap", params, session),
      ).rejects.toBeInstanceOf(data.SessionExpired)
      expect(upstreamCalls(route.fragment)).toHaveLength(0)
    })

    it("clears the cookie rather than rotating it when the session lapses mid-read", async () => {
      const { cookie } = await login()
      replacement = "ents_successor"
      upstream(() => {
        vi.spyOn(Date, "now").mockReturnValue(Date.now() + 8 * 3600 * 1000)
        return json(route.body())
      })
      const res = await worker.fetch(request(route.path, cookie), env())
      expect(res.status).toBe(401)
      expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
      expect(res.headers.get("set-cookie")).not.toContain("ents_successor")
    })

    it.each(["success", "upstream 500", "redirect", "projection failure", "network error"])(
      "applies the successor cookie on %s",
      async (outcome) => {
        const { cookie } = await login()
        replacement = "ents_successor"
        upstream(() => {
          if (outcome === "upstream 500") return new Response(null, { status: 500 })
          if (outcome === "redirect") return new Response(null, { status: 302 })
          if (outcome === "network error") throw new Error("down")
          return json(outcome === "success" ? route.body() : [])
        })
        const res = await worker.fetch(request(route.path, cookie), env())
        const successor = res.headers.get("set-cookie")!
        expect(successor).toContain("__Host-uw_session=")
        expect(successor).not.toContain("Max-Age=0")
        expect((await unseal(successor.split(";")[0]!)).ticket).toBe("ents_successor")
      },
    )

    it("ignores env ENTIRE_API_BASE_URL", async () => {
      const { cookie } = await login()
      upstream(() => json(route.body()))
      await worker.fetch(request(route.path, cookie), env())
      const [url] = upstreamCalls(route.fragment)[0]!
      expect(String(url)).toContain(active.apis.us)
      expect(network.mock.calls.some(([u]) => String(u).includes("evil.example"))).toBe(false)
    })
  })

  describe("hourly activity", () => {
    const hour = (extra: Record<string, unknown> = {}) => ({
      date: "2026-03-01",
      hour: 5,
      agent: "codex",
      value: 2,
      ...extra,
    })

    it.each(["last-month", "last-3-months", "last-6-months"])(
      "admits timeframe %s with Sydney and UTC timezones",
      async (timeframe) => {
        const { cookie } = await login()
        upstream(() => json(activityBody()))
        for (const timezone of ["Australia/Sydney", "UTC"]) {
          const res = await worker.fetch(
            request(activityPath(`timeframe=${timeframe}&timezone=${timezone}`), cookie),
            env(),
          )
          expect(res.status).toBe(200)
        }
        expect(upstreamCalls("/api/v1/me/activity").map(([url]) => String(url))).toEqual([
          `${active.apis.us}/api/v1/me/activity?timeframe=${timeframe}&timezone=Australia%2FSydney`,
          `${active.apis.us}/api/v1/me/activity?timeframe=${timeframe}&timezone=UTC`,
        ])
      },
    )

    it("rebuilds the upstream URL in canonical key order", async () => {
      const { cookie } = await login()
      upstream(() => json(activityBody()))
      const res = await worker.fetch(
        request(activityPath("timezone=UTC&timeframe=last-month"), cookie),
        env(),
      )
      expect(res.status).toBe(200)
      expect(String(upstreamCalls("/api/v1/me/activity")[0]![0])).toBe(
        `${active.apis.us}/api/v1/me/activity?timeframe=last-month&timezone=UTC`,
      )
    })

    it.each(["1", "2000"])("admits limit %s and forwards it", async (limit) => {
      const { cookie } = await login()
      upstream(() => json(activityBody()))
      const res = await worker.fetch(
        request(activityPath(`timeframe=last-month&timezone=UTC&limit=${limit}`), cookie),
        env(),
      )
      expect(res.status).toBe(200)
      expect(String(upstreamCalls("/api/v1/me/activity")[0]![0])).toBe(
        `${active.apis.us}/api/v1/me/activity?timeframe=last-month&timezone=UTC&limit=${limit}`,
      )
    })

    it("sends a zero-padded limit upstream as the parsed number", async () => {
      const { cookie } = await login()
      upstream(() => json(activityBody()))
      const res = await worker.fetch(
        request(activityPath("timeframe=last-month&timezone=UTC&limit=0005"), cookie),
        env(),
      )
      expect(res.status).toBe(200)
      expect(String(upstreamCalls("/api/v1/me/activity")[0]![0])).toBe(
        `${active.apis.us}/api/v1/me/activity?timeframe=last-month&timezone=UTC&limit=5`,
      )
    })

    it.each([
      ["limit 0", activityPath("timeframe=last-month&timezone=UTC&limit=0")],
      ["limit 2001", activityPath("timeframe=last-month&timezone=UTC&limit=2001")],
      ["limit abc", activityPath("timeframe=last-month&timezone=UTC&limit=abc")],
      ["limit 12345", activityPath("timeframe=last-month&timezone=UTC&limit=12345")],
      ["limit 1.5", activityPath("timeframe=last-month&timezone=UTC&limit=1.5")],
      ["limit 1e3", activityPath("timeframe=last-month&timezone=UTC&limit=1e3")],
      ["limit 0x10", activityPath("timeframe=last-month&timezone=UTC&limit=0x10")],
      ["limit +5", activityPath("timeframe=last-month&timezone=UTC&limit=%2B5")],
      ["limit space-prefixed", activityPath("timeframe=last-month&timezone=UTC&limit=%205")],
      ["limit empty", activityPath("timeframe=last-month&timezone=UTC&limit=")],
      ["bad timeframe", activityPath("timeframe=last-12-months&timezone=UTC")],
      ["missing timeframe", activityPath("timezone=UTC")],
      ["missing timezone", activityPath("timeframe=last-month")],
      ["empty timezone", activityPath("timeframe=last-month&timezone=")],
      ["invalid timezone", activityPath("timeframe=last-month&timezone=Mars%2FBase")],
      ["unknown key", activityPath("timeframe=last-month&timezone=UTC&evil=1")],
      ["duplicate timezone", activityPath("timeframe=last-month&timezone=UTC&timezone=UTC")],
      ["user selector", activityPath("timeframe=last-month&timezone=UTC&user=bob")],
      ["repo selector", activityPath("timeframe=last-month&timezone=UTC&repo=private%2Frepo")],
      ["no query", ACTIVITY],
    ])("denies %s before ticket or network", async (_name, path) => {
      const { cookie } = await login()
      const before = network.mock.calls.length
      vi.mocked(kv.get).mockClear()
      const res = await worker.fetch(request(path, cookie), env())
      expect(res.status).toBe(403)
      expectPrivate(res)
      expect(res.headers.get("set-cookie")).toBeNull()
      expect(network).toHaveBeenCalledTimes(before)
      expect(kv.get).not.toHaveBeenCalled()
    })

    it("denies POST before ticket or network", async () => {
      const { cookie } = await login()
      const before = network.mock.calls.length
      const res = await worker.fetch(request(activityPath(), cookie, active.origin, "POST"), env())
      expect(res.status).toBe(403)
      expect(network).toHaveBeenCalledTimes(before)
    })

    it("reshapes only the listed fields", async () => {
      const { cookie } = await login()
      upstream(() =>
        json(
          activityBody({
            hourly_contributions: [
              hour({ repo: "private/repo", agentId: "x" }),
              hour({ hour: 23 }),
            ],
          }),
        ),
      )
      const body = await (await worker.fetch(request(activityPath(), cookie), env())).json()
      expect(body).toEqual({
        stats: { continuity_hours: 12 },
        hourly_contributions: [hour(), hour({ hour: 23 })],
      })
      expect(JSON.stringify(body)).not.toContain("private/repo")
    })

    it("does not truncate a large series", async () => {
      const { cookie } = await login()
      const rows = Array.from({ length: 3000 }, (_, index) =>
        hour({ date: `2026-03-${String((index % 28) + 1).padStart(2, "0")}`, hour: index % 24 }),
      )
      upstream(() => json(activityBody({ hourly_contributions: rows })))
      const body = await (
        await worker.fetch(
          request(activityPath("timeframe=last-6-months&timezone=UTC"), cookie),
          env(),
        )
      ).json()
      expect(body).toMatchObject({ hourly_contributions: rows })
    })

    it.each([
      ["hour 24", { hourly_contributions: [hour({ hour: 24 })] }],
      ["hour -1", { hourly_contributions: [hour({ hour: -1 })] }],
      ["hour 1.5", { hourly_contributions: [hour({ hour: 1.5 })] }],
      ["hour string", { hourly_contributions: [hour({ hour: "5" })] }],
      ["impossible date", { hourly_contributions: [hour({ date: "2026-02-30" })] }],
      ["timestamp date", { hourly_contributions: [hour({ date: "2026-03-01T00:00:00Z" })] }],
      ["negative value", { hourly_contributions: [hour({ value: -1 })] }],
      ["fractional value", { hourly_contributions: [hour({ value: 1.5 })] }],
      ["missing agent", { hourly_contributions: [hour({ agent: undefined })] }],
      ["missing continuity", { stats: {} }],
      ["negative continuity", { stats: { continuity_hours: -1 } }],
      ["missing stats", { stats: undefined }],
      ["non-array series", { hourly_contributions: {} }],
      ["null row", { hourly_contributions: [null] }],
    ])("fails closed on %s", async (_name, override) => {
      const { cookie } = await login()
      upstream(() => json(activityBody(override)))
      const res = await worker.fetch(request(activityPath(), cookie), env())
      expect(res.status).toBe(502)
      expectPrivate(res)
      expect(await res.json()).toEqual({ error: "unavailable" })
    })
  })
})
const DYNAMIC = ["/auth/login", "/auth/callback?code=x&state=x", "/api/me"]
function expectUntouched() {
  expect(kv.get).not.toHaveBeenCalled()
  expect(kv.put).not.toHaveBeenCalled()
  expect(kv.delete).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()
}
async function expectUnavailable(
  bindings: Parameters<typeof worker.fetch>[1],
  origin = active.origin,
) {
  const me = await worker.fetch(request("/api/me", "", origin), bindings)
  expect(await me.json()).toEqual({ handle: null, mode: null, signInAvailable: false })
  for (const path of DYNAMIC.filter((path) => path !== "/api/me"))
    expect((await worker.fetch(request(path, "", origin), bindings)).status).toBe(403)
  for (const path of ["/api/words", "/auth/logout"])
    expect((await worker.fetch(request(path, "", origin, "POST"), bindings)).status).toBe(403)
  expect(await (await worker.fetch(request("/", "", origin), bindings)).text()).toBe("static")
  expectUntouched()
}

describe.each(Object.values(PROFILES))("$name profile", (selected) => {
  const other = PROFILES[selected.name === "staging" ? "production" : "staging"]
  beforeEach(() => {
    active = selected
  })

  it.each(Object.keys(selected.apis))(
    "accepts a valid %s jurisdiction without reading its API",
    async (region) => {
      home = region
      const { finish, cookie } = await login()
      expect(finish.headers.get("location")).toBe(selected.origin + "/")
      expect(await (await worker.fetch(request(ME, cookie), env())).json()).toMatchObject({
        handle,
      })
      const urls = network.mock.calls.map(([url]) => String(url))
      expect(
        urls.some((url) => Object.values(selected.apis).some((base) => url.startsWith(base))),
      ).toBe(false)
    },
  )
  it("sends the profile's own client id and callback to the authorize endpoint", async () => {
    const start = await worker.fetch(request("/auth/login"), env())
    const location = new URL(start.headers.get("location")!)
    expect(location.origin).toBe(selected.issuer)
    expect(location.searchParams.get("client_id")).toBe(selected.clientId)
    expect(location.searchParams.get("redirect_uri")).toBe(selected.origin + "/auth/callback")
  })

  it.each([
    ["the flag is unset", { [selected.enabledVar]: undefined }],
    ["the flag is off", { [selected.enabledVar]: "false" }],
    ["the sessions binding is missing", { [selected.sessionsBinding]: undefined }],
    ["DEPLOYMENT_PROFILE is missing", { DEPLOYMENT_PROFILE: undefined }],
    ["the client id is the other profile's", { ENTIRE_CLIENT_ID: other.clientId }],
    ["the issuer is the other profile's", { ENTIRE_ISSUER: other.issuer }],
  ])("is unavailable without storage or network when %s", async (_name, overrides) => {
    await expectUnavailable(env(overrides))
  })

  it.each([other.origin, other.origin.replace("https:", "http:"), "https://evil.example"])(
    "denies requests for host %s before storage or credentials",
    async (origin) => {
      for (const path of DYNAMIC) {
        const res = await worker.fetch(request(path, "", origin), env())
        expect(res.status).toBe(403)
      }
      for (const path of ["/api/words", "/auth/logout"])
        expect((await worker.fetch(request(path, "", origin, "POST"), env())).status).toBe(403)
      expect(await (await worker.fetch(request("/", "", origin), env())).text()).toBe("static")
      expectUntouched()
    },
  )

  it.each(["/auth/logout", "/api/words"])(
    "denies POST %s on its own host carrying the other profile's Origin",
    async (path) => {
      const req = new Request(selected.origin + path, {
        method: "POST",
        headers: { origin: other.origin },
      })
      const res = await worker.fetch(req, env())
      expect(res.status).toBe(403)
      // The router's own words Origin check answers invalid_origin; this pins the hosted gate.
      expect(await res.json()).toEqual({ error: "unavailable" })
      expectUntouched()
    },
  )

  it.each([
    `&iss=${other.issuer}`,
    `&iss=${selected.issuer}&iss=${selected.issuer}`,
    `&iss=${encodeURIComponent(selected.issuer + "/")}`,
  ])("denies a callback carrying iss %s", async (iss) => {
    const res = await worker.fetch(request(`/auth/callback?code=x&state=x${iss}`), env())
    expect(res.status).toBe(403)
    expectUntouched()
  })

  it("refuses discovery endpoints on the other profile's issuer", async () => {
    endpointIssuer = other.issuer
    const res = await worker.fetch(request("/auth/login"), env())
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: "unavailable" })
    expect(res.headers.get("set-cookie")).toBeNull()
    expect(kv.put).not.toHaveBeenCalled()
  })

  it("discovers and reads the display name from the profile issuer, not ENTIRE_ISSUER", async () => {
    const bindings = {
      SESSIONS: kv,
      ENTIRE_ISSUER: "https://stale.example",
      ENTIRE_CLIENT_ID: selected.clientId,
      [auth.HOSTED_POLICY]: selected,
      [tickets.TICKETS]: (await tickets.prepareTickets(env(), selected))!,
    }
    const start = await auth.startLogin(bindings, new URL(selected.origin + "/auth/login"))
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!
    const binding = start.headers.get("set-cookie")!.split(";")[0]!
    const callback = `${selected.origin}/auth/callback?code=provider-code&state=${state}`
    await auth.completeLogin(
      bindings,
      new URL(callback),
      request(callback.slice(selected.origin.length), binding),
    )
    const urls = network.mock.calls.map(([url]) => String(url))
    expect(urls.filter((url) => url.endsWith("openid-configuration"))).toEqual([
      `${selected.issuer}/.well-known/openid-configuration`,
    ])
    expect(urls).toContain(`${selected.issuer}/api/v1/me`)
    expect(urls.some((url) => url.startsWith("https://stale.example"))).toBe(false)
  })

  it.each(
    ["au", "jp", "__proto__", "constructor", "hasOwnProperty"].filter(
      (region) => !Object.hasOwn(selected.apis, region),
    ),
  )("refuses a token whose home %s is outside the profile map", async (region) => {
    home = region
    const { cookie } = await login()
    expect(cookie).toBe("")
    expect([...store.keys()].some((key) => key.startsWith("hosted-session:"))).toBe(false)
  })
})

it.each([undefined, "", "Staging", "__proto__", "constructor", "preview"])(
  "denies a fully bound staging worker whose DEPLOYMENT_PROFILE is %j",
  async (selected) => {
    await expectUnavailable(env({ DEPLOYMENT_PROFILE: selected }))
  },
)

it("denies production selected over staging client, issuer and storage", async () => {
  await expectUnavailable(
    env({ DEPLOYMENT_PROFILE: "production", PRODUCTION_ENABLED: "true" }),
    PROFILES.production.origin,
  )
})

it("serves production assets but no dynamic work while it ships disabled and unbound", async () => {
  active = PROFILES.production
  await expectUnavailable({
    DEPLOYMENT_PROFILE: "production",
    PRODUCTION_ENABLED: "false",
    ENTIRE_ISSUER: PROFILES.production.issuer,
    ENTIRE_CLIENT_ID: PROFILES.production.clientId,
    ASSETS: { fetch: async () => new Response("static") },
  })
})

it("reports local-only logout when selected keys are absent", async () => {
  const res = await worker.fetch(
    request("/auth/logout", "", HOST, "POST"),
    env({ STAGING_COOKIE_KEY: undefined }),
  )
  expect(res.status).toBe(502)
  expect(await res.text()).toContain("revocation could not be confirmed")
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  expectUntouched()
})
it("clears malformed percent-encoded viewer cookies without Core or KV", async () => {
  const res = await worker.fetch(request(ME, "__Host-uw_session=%"), env())
  await expectSignedOut(res)
  expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  expectUntouched()
})
it.each(["Core failure", "successor encryption"])(
  "clears sessions when %s crosses original expiry",
  async (phase) => {
    const { cookie } = await login()
    const deadline = (await unseal(cookie)).exp! * 1000
    if (phase === "Core failure")
      network.mockImplementationOnce(async () => {
        vi.spyOn(Date, "now").mockReturnValue(deadline)
        throw new Error("Core unavailable")
      })
    else {
      replacement = "ents_successor"
      const encrypt = crypto.subtle.encrypt
      vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...args: unknown[]) => {
        const result = await Reflect.apply(encrypt, crypto.subtle, args)
        vi.spyOn(Date, "now").mockReturnValue(deadline)
        return result
      })
    }
    const res = await worker.fetch(request(ME, cookie), env())
    await expectSignedOut(res)
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0")
  },
)

describe("nosniff", () => {
  const SESSIONS = "/api/v1/me/sessions"
  const RECAP = "/api/recap?since=2026-01-01T00%3A00%3A00.000Z&until=2027-01-01T00%3A00%3A00.000Z"
  const ACTIVITY_PATH =
    "/api/activity?timeframe=last-3-months&timezone=Australia%2FSydney&limit=500"
  const recapBody = {
    since: "2026-01-01T00:00:00.000Z",
    until: "2027-01-01T00:00:00.000Z",
    updated_at: "2026-06-01T00:00:00.000Z",
    summary: { me: { sessions: 3, checkpoints: 4, tokens: 5 }, repoCount: 2, activeDays: 1 },
    agents: null,
    daily: [],
  }
  const activityBody = { stats: { continuity_hours: 12 }, hourly_contributions: [] }
  let upstream: () => Response
  beforeEach(() => {
    upstream = () => json({ sessions: [], user: { id: "u1" } })
    const rest = network.getMockImplementation() as typeof fetch
    network.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes("/api/v1/me/recap")) return json(recapBody)
      if (url.includes("/api/v1/me/activity")) return json(activityBody)
      if (url.includes(SESSIONS)) return upstream()
      return rest(input, init)
    })
  })
  const signedIn = async () => (await login()).cookie
  const cases: [string, number, () => Promise<Response>][] = [
    ["/api/me signed out", 200, async () => worker.fetch(request(ME), env())],
    ["/api/me signed in", 200, async () => worker.fetch(request(ME, await signedIn()), env())],
    ["/api/recap 200", 200, async () => worker.fetch(request(RECAP, await signedIn()), env())],
    [
      "/api/activity 200",
      200,
      async () => worker.fetch(request(ACTIVITY_PATH, await signedIn()), env()),
    ],
    [
      "POST /api/words 200",
      200,
      async () => worker.fetch(request("/api/words", await signedIn(), HOST, "POST"), env()),
    ],
    ["/auth/login 302", 302, async () => worker.fetch(request("/auth/login"), env())],
    ["/auth/callback success 302", 302, async () => (await login()).finish],
    [
      "/auth/callback provider error 302",
      302,
      async () => {
        const { state, flow } = await begin()
        return callback(state, flow, "error=access_denied&state=")
      },
    ],
    [
      "/auth/callback denial 403",
      403,
      async () => worker.fetch(request("/auth/callback?x=1"), env()),
    ],
    [
      "POST /auth/logout success 302",
      302,
      async () => worker.fetch(request("/auth/logout", await signedIn(), HOST, "POST"), env()),
    ],
    [
      "POST /auth/logout unconfirmed 502",
      502,
      async () =>
        worker.fetch(
          request("/auth/logout", "", HOST, "POST"),
          env({ STAGING_COOKIE_KEY: undefined }),
        ),
    ],
    ["/api/recap 401", 401, async () => worker.fetch(request(RECAP), env())],
    [
      "/api/recap thrown 502",
      502,
      async () => {
        const cookie = await signedIn()
        network.mockImplementationOnce(async () => {
          throw new Error("upstream down")
        })
        return worker.fetch(request(RECAP, cookie), env())
      },
    ],
    ["unknown /api path 403", 403, async () => worker.fetch(request("/api/nope"), env())],
    [
      "disabled deployment 403",
      403,
      async () => worker.fetch(request("/auth/login"), env({ STAGING_ENABLED: "false" })),
    ],
    [
      "disabled deployment /api/me",
      200,
      async () => worker.fetch(request(ME), env({ STAGING_ENABLED: "false" })),
    ],
    [
      "wrong host 403",
      403,
      async () => worker.fetch(request("/api/me", "", "https://evil.example"), env()),
    ],
  ]
  it.each(cases)("sets nosniff on %s", async (_name, status, run) => {
    const res = await run()
    expect(res.status).toBe(status)
    expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  })

  it("leaves asset passthrough responses untouched", async () => {
    const asset = new Response("static", { headers: { "content-type": "text/html" } })
    const res = await worker.fetch(
      request("/", "", HOST),
      env({ ASSETS: { fetch: async () => asset } }),
    )
    expect(res).toBe(asset)
    expect(res.headers.has("x-content-type-options")).toBe(false)
  })
})
