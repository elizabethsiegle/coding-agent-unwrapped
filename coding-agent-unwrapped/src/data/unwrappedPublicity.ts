import type { UserSessionsResponse } from "@/data/apiTypes"

/**
 * What a deck of yours would look like to somebody who can only see what you made public.
 *
 * These are your own figures, shown to you, about your own repositories, and counting what is
 * held back is the entire point: it is the only way to answer "what would anybody else actually
 * see?" before you decide whether to share.
 *
 * The same numbers on a deck ABOUT somebody else would be the opposite of this. An excluded
 * count there discloses the volume and timing of a stranger's private work, so a deck built
 * from a handle may say which repositories it counted and nothing about what it could not. That
 * deck does not exist yet; when it does, this distinction is the first thing it has to honour.
 *
 * Source: GET /api/v1/cache/user/sessions, which returns the caller's own sessions with
 * `is_private` per repository and `isPublic` per session.
 */

type SessionRow = UserSessionsResponse["sessions"][number]

/**
 * The fields this derivation reads. Narrow on purpose: the session rows also carry prompts,
 * display names and token counts, and none of that belongs in a visibility summary.
 *
 * `checkpointCount` is a real per-session checkpoint count. It is not `daily_contributions`,
 * which counts something else entirely and runs about 2.5x higher. Sessions summed here are
 * comparable with recap's checkpoints but not identical, because this read covers its own
 * window.
 */
export type PublicitySession = Pick<
  SessionRow,
  "repo_full_name" | "is_private" | "isPublic" | "checkpointCount" | "kind"
> &
  Partial<Pick<SessionRow, "provider">>

/**
 * A repository, identified the way the API identifies one: by forge AND name. A GitHub repo and
 * an Entire-native repo can carry the same `repo_full_name`, which is why the row carries
 * `provider` at all, so counting by name alone merges two different repositories into one and
 * undercounts both sides of the split.
 */
export interface PublicityRepo {
  provider: string
  fullName: string
}

export interface UnwrappedPublicity {
  /** Repositories with at least one session in this read, by visibility, sorted and deduped. */
  publicRepos: PublicityRepo[]
  privateRepos: PublicityRepo[]
  sessions: { inPublicRepos: number; total: number }
  checkpoints: { inPublicRepos: number; total: number }
  /**
   * Sessions shared individually out of a private repository. Reachable by whoever holds the
   * link and deliberately never counted by a handle deck, so they are reported separately
   * rather than folded into either side.
   */
  sharedFromPrivateRepos: number
  /**
   * True when the read hit its row cap, so these are a sample of the window rather than its
   * totals. The card says so: a percentage drawn from a truncated list is not the share it
   * looks like, and this deck's whole claim is that its figures are checkable.
   */
  isPartial: boolean
  /** True when the read did not come back. Every figure is then zero for want of an answer. */
  isUnavailable: boolean
  /** True when the read came back with no sessions at all. */
  isEmpty: boolean
}

export const EMPTY_PUBLICITY: UnwrappedPublicity = {
  publicRepos: [],
  privateRepos: [],
  sessions: { inPublicRepos: 0, total: 0 },
  checkpoints: { inPublicRepos: 0, total: 0 },
  sharedFromPrivateRepos: 0,
  isPartial: false,
  isUnavailable: false,
  isEmpty: true,
}

export function unavailablePublicity(): UnwrappedPublicity {
  return { ...EMPTY_PUBLICITY, isUnavailable: true, isEmpty: false }
}

/**
 * Splits the caller's own sessions by what a stranger could reach.
 *
 * Repository visibility is the only signal counted, matching the handle deck's own rule: a
 * session shared out of a private repository is reachable by link but is not enumerable by
 * handle, so it is counted into `sharedFromPrivateRepos` and into neither repo side.
 *
 * A row with no repository name is dropped rather than bucketed, since it cannot be attributed
 * to either side honestly.
 */
export function derivePublicity(
  rows: readonly PublicitySession[],
  options: { isPartial?: boolean } = {},
): UnwrappedPublicity {
  const publicRepos = new Map<string, PublicityRepo>()
  const privateRepos = new Map<string, PublicityRepo>()
  let publicSessions = 0
  let publicCheckpoints = 0
  let totalSessions = 0
  let totalCheckpoints = 0
  let sharedFromPrivateRepos = 0

  for (const row of rows) {
    // A reviewer agent's session is not the account holder's own work, and Home already excludes
    // it from this endpoint. Excluded here too, so a row that slips past the server-side filter
    // (an older cell, a cached response) cannot inflate the split either.
    if (row.kind === "agent_review") continue
    const fullName = row.repo_full_name?.trim()
    if (!fullName) continue
    const provider = row.provider ?? "unknown"
    const repo: PublicityRepo = { provider, fullName }
    const key = `${provider}:${fullName}`
    const checkpoints = Number.isFinite(row.checkpointCount) ? row.checkpointCount : 0
    totalSessions += 1
    totalCheckpoints += checkpoints

    if (row.is_private) {
      privateRepos.set(key, repo)
      if (row.isPublic) sharedFromPrivateRepos += 1
      continue
    }
    publicRepos.set(key, repo)
    publicSessions += 1
    publicCheckpoints += checkpoints
  }

  const byName = (a: PublicityRepo, b: PublicityRepo) =>
    a.fullName.localeCompare(b.fullName) || a.provider.localeCompare(b.provider)

  return {
    publicRepos: [...publicRepos.values()].sort(byName),
    privateRepos: [...privateRepos.values()].sort(byName),
    sessions: { inPublicRepos: publicSessions, total: totalSessions },
    checkpoints: { inPublicRepos: publicCheckpoints, total: totalCheckpoints },
    sharedFromPrivateRepos,
    isPartial: options.isPartial ?? false,
    isUnavailable: false,
    isEmpty: totalSessions === 0,
  }
}

/**
 * The share of this read that a handle deck would count, 0 to 1. Zero when nothing was read,
 * so a caller never divides by an absent answer.
 */
export function publicShare(publicity: UnwrappedPublicity): number {
  const { total, inPublicRepos } = publicity.checkpoints
  return total === 0 ? 0 : inPublicRepos / total
}
