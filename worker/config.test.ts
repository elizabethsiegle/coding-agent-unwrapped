/// <reference types="node" />
import { readFileSync } from "node:fs"
import ts from "typescript"
import { expect, it } from "vitest"
import { PROFILES, type ProfileName } from "./deployment"

const config = ts.parseConfigFileTextToJson(
  "wrangler.jsonc",
  readFileSync("wrangler.jsonc", "utf8"),
).config
const sections: [string, ProfileName, Record<string, any>][] = [
  ["default", "staging", config],
  ["staging", "staging", config.env.staging],
  ["production", "production", config.env.production],
]

it.each(sections)(
  "%s selects the %s profile with its own issuer and client",
  (_, name, section) => {
    const profile = PROFILES[name]
    expect(section.main).toBe("worker/staging.ts")
    expect(section.vars).toMatchObject({
      DEPLOYMENT_PROFILE: name,
      ENTIRE_ISSUER: profile.issuer,
      ENTIRE_CLIENT_ID: profile.clientId,
    })
  },
)

it.each(sections.slice(1))(
  "%s committed config defaults every enable flag to off",
  (_, __, section) => {
    const flags = Object.entries(section.vars).filter(([key]) => key.endsWith("_ENABLED"))
    expect(flags.length).toBeGreaterThan(0)
    for (const [, value] of flags) expect(value).toBe("false")
  },
)

it("default has no enable flag and no sessions binding, so it denies dynamic work", () => {
  expect(Object.keys(config.vars).filter((key) => key.endsWith("_ENABLED"))).toEqual([])
  expect(config.kv_namespaces).toBeUndefined()
})

// The workers.dev subdomain endpoint is account-wide; a deploy token scoped to the two
// Workers cannot call it, and the Worker only answers on its profile origin anyway.
it.each(sections)("%s has the workers.dev URL off", (_, __, section) => {
  const resolved = { ...config, ...section }
  expect(resolved.workers_dev).toBe(false)
})

it("staging keeps its sessions binding", () => {
  expect(config.env.staging.kv_namespaces).toEqual([{ binding: PROFILES.staging.sessionsBinding }])
})

it.each(sections.slice(0, 2))("%s sets no production flag", (_, __, section) => {
  expect(section.vars.PRODUCTION_ENABLED).toBeUndefined()
})

// Committed defaults only: live production (enabled, AI, KV) is recorded in
// .depot/deploy/production.json and applied by the pipeline.
it("production committed defaults are a separate, unbound, unrouted worker", () => {
  const production = config.env.production
  expect(production.name).toBe("coding-agent-unwrapped-production")
  expect(production.vars).toEqual({
    DEPLOYMENT_PROFILE: "production",
    ENTIRE_ISSUER: PROFILES.production.issuer,
    ENTIRE_CLIENT_ID: PROFILES.production.clientId,
    PRODUCTION_ENABLED: "false",
  })
  expect(production.kv_namespaces).toBeUndefined()
  expect(production.ai).toBeUndefined()
  for (const section of [config, production]) {
    expect(section.route).toBeUndefined()
    expect(section.routes).toBeUndefined()
  }
})
