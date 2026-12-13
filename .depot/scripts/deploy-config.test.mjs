// @vitest-environment node
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"
import { experimental_readRawConfig, unstable_readConfig } from "wrangler"

import { applyOverlay } from "./deploy-config.mjs"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
const overlayPath = (env) => join(repoRoot, ".depot", "deploy", `${env}.json`)

const rawConfig = () => ({
  name: "app",
  vars: { TOP: "1" },
  env: {
    staging: {
      vars: { A: "a", ENABLED: "false" },
      kv_namespaces: [{ binding: "SESSIONS" }],
    },
    production: { vars: { A: "a" } },
  },
})

describe("applyOverlay", () => {
  it("merges vars, kv ids and ai into the env block without mutating the input", () => {
    const raw = rawConfig()
    const before = structuredClone(raw)
    const out = applyOverlay(raw, "staging", {
      vars: { ENABLED: "true", ALG: "EdDSA" },
      ai: { binding: "AI" },
      kv_namespaces: [
        { binding: "SESSIONS", id: "abc" },
        { binding: "OTHER", id: "def" },
      ],
    })

    expect(out.env.staging.vars).toEqual({ A: "a", ENABLED: "true", ALG: "EdDSA" })
    expect(out.env.staging.ai).toEqual({ binding: "AI" })
    expect(out.env.staging.kv_namespaces).toEqual([
      { binding: "SESSIONS", id: "abc" },
      { binding: "OTHER", id: "def" },
    ])
    expect(out.env.production).toEqual(before.env.production)
    expect(out.vars).toEqual({ TOP: "1" })
    expect(raw).toEqual(before)
  })

  it("accepts an overlay whose kv id matches the one already declared", () => {
    const raw = rawConfig()
    raw.env.staging.kv_namespaces = [{ binding: "SESSIONS", id: "abc" }]
    const out = applyOverlay(raw, "staging", {
      kv_namespaces: [{ binding: "SESSIONS", id: "abc" }],
    })
    expect(out.env.staging.kv_namespaces).toEqual([{ binding: "SESSIONS", id: "abc" }])
  })

  it("throws for an env the config does not declare", () => {
    expect(() => applyOverlay(rawConfig(), "preview", {})).toThrow(/unknown env "preview"/)
  })

  it("treats inherited object keys as unknown envs", () => {
    expect(() => applyOverlay(rawConfig(), "constructor", {})).toThrow(/unknown env "constructor"/)
  })

  it("throws when the overlay kv id disagrees with the config", () => {
    const raw = rawConfig()
    raw.env.staging.kv_namespaces = [{ binding: "SESSIONS", id: "abc" }]
    expect(() =>
      applyOverlay(raw, "staging", { kv_namespaces: [{ binding: "SESSIONS", id: "zzz" }] }),
    ).toThrow(/SESSIONS.*abc.*zzz/)
  })

  it("throws for overlay keys other than vars, ai and kv_namespaces", () => {
    expect(() => applyOverlay(rawConfig(), "staging", { routes: ["x.example/*"] })).toThrow(
      /unsupported overlay key "routes"/,
    )
  })

  it("throws for an overlay kv entry without an id", () => {
    expect(() =>
      applyOverlay(rawConfig(), "staging", { kv_namespaces: [{ binding: "SESSIONS" }] }),
    ).toThrow(/SESSIONS.*id/)
  })
})

describe("committed overlays resolve to the recorded live settings", () => {
  // Hand-recorded snapshot of the live Cloudflare settings; update it together with the overlay.
  const live = {
    staging: {
      name: "coding-agent-unwrapped-staging",
      vars: {
        DEPLOYMENT_PROFILE: "staging",
        ENTIRE_ISSUER: "https://us.auth.partial.to",
        ENTIRE_CLIENT_ID: "sessions-unwrapped-staging",
        STAGING_ENABLED: "true",
        STAGING_ASSERTION_ALG: "EdDSA",
      },
      kv: [{ binding: "STAGING_SESSIONS", id: "d94a8d666cf446b489234ece092aa90b" }],
    },
    production: {
      name: "coding-agent-unwrapped-production",
      vars: {
        DEPLOYMENT_PROFILE: "production",
        ENTIRE_ISSUER: "https://us.auth.entire.io",
        ENTIRE_CLIENT_ID: "unwrapped-entire",
        PRODUCTION_ENABLED: "true",
        PRODUCTION_ASSERTION_ALG: "EdDSA",
      },
      kv: [{ binding: "PRODUCTION_SESSIONS", id: "8766710c57db4fce856444d27053d44c" }],
    },
  }

  it.each(Object.keys(live))("%s", (env) => {
    const { rawConfig: raw } = experimental_readRawConfig({
      config: join(repoRoot, "wrangler.jsonc"),
    })
    const generated = applyOverlay(raw, env, JSON.parse(readFileSync(overlayPath(env), "utf8")))
    const tmp = join(repoRoot, `.deploy-config-test-${env}.json`)
    writeFileSync(tmp, JSON.stringify(generated, null, 2))
    try {
      const resolved = unstable_readConfig({ config: tmp, env }, { hideWarnings: true })
      expect(resolved.name).toBe(live[env].name)
      expect(resolved.vars).toEqual(live[env].vars)
      expect(resolved.kv_namespaces.map(({ binding, id }) => ({ binding, id }))).toEqual(
        live[env].kv,
      )
      expect(resolved.ai.binding).toBe("AI")
    } finally {
      rmSync(tmp, { force: true })
    }
  })

  it.each(Object.keys(live))("%s overlay vars carry no secret names", (env) => {
    const { vars = {} } = JSON.parse(readFileSync(overlayPath(env), "utf8"))
    expect(Object.keys(vars).filter((name) => /(KEY|SECRET|TOKEN|PASSWORD)/i.test(name))).toEqual(
      [],
    )
  })

  it("flags a secret-named var in an overlay", () => {
    const names = ["STAGING_COOKIE_KEY", "API_TOKEN", "STAGING_ENABLED"]
    expect(names.filter((name) => /(KEY|SECRET|TOKEN|PASSWORD)/i.test(name))).toEqual([
      "STAGING_COOKIE_KEY",
      "API_TOKEN",
    ])
  })
})

describe("deploy-config CLI", () => {
  const script = join(repoRoot, ".depot", "scripts", "deploy-config.mjs")

  it("exits 2 with usage for an unknown environment", () => {
    const result = spawnSync(process.execPath, [script, "bogus"], { encoding: "utf8" })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("usage:")
  })

  it("writes the merged config to the given path", () => {
    const dir = mkdtempSync(join(tmpdir(), "deploy-config-"))
    const out = join(dir, "out.json")
    try {
      const result = spawnSync(process.execPath, [script, "staging", out], { encoding: "utf8" })
      expect(result.status).toBe(0)
      expect(JSON.parse(readFileSync(out, "utf8")).env.staging.vars.STAGING_ENABLED).toBe("true")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
