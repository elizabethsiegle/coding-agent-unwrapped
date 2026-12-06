import { describe, expect, it } from "vitest"
import { PROFILES, resolveProfile } from "./deployment"

const kv = {} as KVNamespace

const stagingEnv = {
  DEPLOYMENT_PROFILE: "staging",
  ENTIRE_CLIENT_ID: "sessions-unwrapped-staging",
  ENTIRE_ISSUER: "https://us.auth.partial.to",
  STAGING_ENABLED: "true",
  STAGING_SESSIONS: kv,
}

const productionEnv = {
  DEPLOYMENT_PROFILE: "production",
  ENTIRE_CLIENT_ID: "unwrapped-entire",
  ENTIRE_ISSUER: "https://us.auth.entire.io",
  PRODUCTION_ENABLED: "true",
  PRODUCTION_SESSIONS: kv,
}

describe("resolveProfile", () => {
  it("resolves staging only with matching client, issuer, flag and binding", () => {
    const resolved = resolveProfile(stagingEnv)
    expect(resolved?.profile).toBe(PROFILES.staging)
    expect(resolved?.sessions).toBe(kv)
    expect(resolved?.profile.origin).toBe("https://unwrapped.partial.to")

    expect(resolveProfile({ ...stagingEnv, ENTIRE_CLIENT_ID: "unwrapped-entire" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, ENTIRE_CLIENT_ID: undefined })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, ENTIRE_ISSUER: "https://us.auth.entire.io" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, STAGING_ENABLED: "false" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, STAGING_ENABLED: undefined })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, STAGING_SESSIONS: undefined })).toBeNull()
  })

  it("resolves production only with PRODUCTION_SESSIONS, unwrapped-entire, us.auth.entire.io and PRODUCTION_ENABLED", () => {
    const resolved = resolveProfile(productionEnv)
    expect(resolved?.profile).toBe(PROFILES.production)
    expect(resolved?.sessions).toBe(kv)
    expect(resolved?.profile.origin).toBe("https://unwrapped.entire.io")

    expect(
      resolveProfile({ ...productionEnv, ENTIRE_CLIENT_ID: "sessions-unwrapped-staging" }),
    ).toBeNull()
    expect(
      resolveProfile({ ...productionEnv, ENTIRE_ISSUER: "https://us.auth.partial.to" }),
    ).toBeNull()
    expect(resolveProfile({ ...productionEnv, PRODUCTION_ENABLED: "false" })).toBeNull()
    expect(resolveProfile({ ...productionEnv, PRODUCTION_ENABLED: undefined })).toBeNull()
    expect(resolveProfile({ ...productionEnv, PRODUCTION_SESSIONS: undefined })).toBeNull()
  })

  it("returns null for missing or unknown DEPLOYMENT_PROFILE", () => {
    expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: undefined })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: "" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: "Staging" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: "dev" })).toBeNull()
    expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: 1 })).toBeNull()
    for (const key of ["__proto__", "constructor", "toString", "hasOwnProperty"])
      expect(resolveProfile({ ...stagingEnv, DEPLOYMENT_PROFILE: key })).toBeNull()
  })

  it("returns null when only the other profile's binding is present", () => {
    expect(
      resolveProfile({ ...productionEnv, PRODUCTION_SESSIONS: undefined, STAGING_SESSIONS: kv }),
    ).toBeNull()
    expect(
      resolveProfile({ ...stagingEnv, STAGING_SESSIONS: undefined, PRODUCTION_SESSIONS: kv }),
    ).toBeNull()
    expect(
      resolveProfile({
        ...productionEnv,
        ENTIRE_CLIENT_ID: "sessions-unwrapped-staging",
        ENTIRE_ISSUER: "https://us.auth.partial.to",
        PRODUCTION_SESSIONS: undefined,
        STAGING_ENABLED: "true",
        STAGING_SESSIONS: kv,
      }),
    ).toBeNull()
  })
})

describe("PROFILES", () => {
  it("production api map has exactly the seven verified jurisdictions", () => {
    expect(PROFILES.production.apis).toEqual({
      us: "https://aws-us-east-2.api.entire.io",
      eu: "https://aws-eu-central-1.api.entire.io",
      au: "https://aws-ap-southeast-2.api.entire.io",
      in: "https://aws-ap-south-1.api.entire.io",
      uk: "https://aws-eu-west-2.api.entire.io",
      sg: "https://aws-ap-southeast-1.api.entire.io",
      br: "https://aws-sa-east-1.api.entire.io",
    })
  })

  it("staging api map has exactly us and eu", () => {
    expect(PROFILES.staging.apis).toEqual({
      us: "https://aws-us-west-2.api.partial.to",
      eu: "https://aws-eu-west-1.api.partial.to",
    })
  })

  it("maps are frozen", () => {
    expect(Object.isFrozen(PROFILES)).toBe(true)
    for (const profile of Object.values(PROFILES)) {
      expect(Object.isFrozen(profile)).toBe(true)
      expect(Object.isFrozen(profile.apis)).toBe(true)
    }
  })
})
