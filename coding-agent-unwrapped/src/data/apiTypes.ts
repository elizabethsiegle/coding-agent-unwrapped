/**
 * The slice of the Entire API this deck actually reads.
 *
 * In the monorepo these came from a generated OpenAPI client. Regenerating that here would
 * drag in the whole schema for five endpoints, so this file names only the fields the
 * derivations touch, checked against live `/me/recap` and `/me/activity` responses.
 *
 * Narrower than the real payloads on purpose. A field that is not here is a field no card can
 * render, which is the point: the responses also carry prompts, repository names and token
 * counts per session, and the deck has no business reaching for them by accident.
 */

/** One day of the activity calendar. `count` is checkpoints, already bucketed by the server. */
export interface RecapDaily {
  date: string
  count: number
}

/** One skill the agent invoked, with how often. Absent on an agent that reports none. */
export interface RecapSkill {
  skill: string
  count: number
}

export interface RecapAgent {
  agentId: string
  agentLabel: string
  /** Null when the agent appears in the window with no checkpoints of the caller's own. */
  me: { checkpoints: number; skills?: RecapSkill[] } | null
}

/** GET /api/v1/me/recap */
export interface RecapResponse {
  since: string
  until: string
  summary: {
    me: { sessions: number; checkpoints: number; tokens: number }
    repoCount: number
    activeDays: number
  }
  /** Keyed by agent id, e.g. "claude", "codex", "unknown". */
  agents: Record<string, RecapAgent | null> | null
  daily: RecapDaily[]
  updated_at: string
}

/**
 * One hour bucket. The wire field is `agent`; the deck reads only `hour` and `value`, so the
 * agent id is carried through untouched rather than normalised into an enum it never consults.
 */
export interface HourlyContribution {
  date: string
  hour: number
  agent: string
  value: number
}

/** GET /api/v1/me/activity */
export interface ActivityResponse {
  stats: {
    /** Median length of an unbroken working stretch, in hours. Never wall clock. */
    continuity_hours: number
  }
  hourly_contributions: HourlyContribution[]
}

/**
 * One row of GET /api/v1/cache/user/sessions.
 *
 * Unreachable with a bearer token (see worker/index.ts), so in this deployment the publicity
 * card always renders unavailable. The type stays because the derivation is ported intact and
 * still carries its tests.
 */
export interface UserSessionRow {
  repo_full_name: string
  is_private: boolean
  isPublic: boolean
  checkpointCount: number
  /** Null for a session the API did not classify. The reviewer-agent filter must allow for it. */
  kind: string | null
  provider?: string
}

export interface UserSessionsResponse {
  sessions: UserSessionRow[]
}

/** The four phases a trail can be in. Narrow so a new one is a build error, not a lost bucket. */
export type TrailPhase = "planning" | "building" | "complete" | "closed"

export interface ProjectTrailItem {
  /** Canonical across projects. `number` is per-project and cannot identify a row on its own. */
  id: string
  number: number
  title: string
  phase: TrailPhase
  /** The row carries its project, not a URL: the path is assembled from forge plus project. */
  project: { reference: { forge: string; project: string } }
}

/** GET /api/v1/me/project-trails. Also bearer-unreachable; see the note above. */
export interface ProjectTrailsResponse {
  items: ProjectTrailItem[]
  /** Regions whose page could not be read. A non-empty list means `items` is incomplete. */
  partial: string[]
}

/**
 * Who the deck is about. On entire.com this came from the signed-in session. Here there is no
 * session, so it is supplied as configuration (see src/config.ts): the token already fixes
 * whose year this is, and the API never names them back.
 */
export interface AuthUser {
  username?: string | null
  display_name?: string | null
  github_login?: string | null
  provider?: string | null
}
