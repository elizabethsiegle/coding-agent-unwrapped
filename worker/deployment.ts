export type ProfileName = "staging" | "production"

export interface Profile {
  name: ProfileName
  origin: string
  issuer: string
  clientId: string
  sessionsBinding: "STAGING_SESSIONS" | "PRODUCTION_SESSIONS"
  enabledVar: "STAGING_ENABLED" | "PRODUCTION_ENABLED"
  apis: Readonly<Record<string, string>>
}

export const PROFILES: Readonly<Record<ProfileName, Profile>> = Object.freeze({
  staging: Object.freeze({
    name: "staging",
    origin: "https://unwrapped.partial.to",
    issuer: "https://us.auth.partial.to",
    clientId: "sessions-unwrapped-staging",
    sessionsBinding: "STAGING_SESSIONS",
    enabledVar: "STAGING_ENABLED",
    apis: Object.freeze({
      us: "https://aws-us-west-2.api.partial.to",
      eu: "https://aws-eu-west-1.api.partial.to",
    }),
  }),
  production: Object.freeze({
    name: "production",
    origin: "https://unwrapped.entire.io",
    issuer: "https://us.auth.entire.io",
    clientId: "unwrapped-entire",
    sessionsBinding: "PRODUCTION_SESSIONS",
    enabledVar: "PRODUCTION_ENABLED",
    apis: Object.freeze({
      us: "https://aws-us-east-2.api.entire.io",
      eu: "https://aws-eu-central-1.api.entire.io",
      au: "https://aws-ap-southeast-2.api.entire.io",
      in: "https://aws-ap-south-1.api.entire.io",
      uk: "https://aws-eu-west-2.api.entire.io",
      sg: "https://aws-ap-southeast-1.api.entire.io",
      br: "https://aws-sa-east-1.api.entire.io",
    }),
  }),
})

export function resolveProfile(
  env: Record<string, unknown>,
): { profile: Profile; sessions: KVNamespace } | null {
  const selected = env.DEPLOYMENT_PROFILE
  if (typeof selected !== "string" || !Object.hasOwn(PROFILES, selected)) return null
  const profile = PROFILES[selected as ProfileName]
  const sessions = env[profile.sessionsBinding]
  if (
    env[profile.enabledVar] !== "true" ||
    env.ENTIRE_CLIENT_ID !== profile.clientId ||
    env.ENTIRE_ISSUER !== profile.issuer ||
    !sessions
  )
    return null
  return { profile, sessions: sessions as KVNamespace }
}
