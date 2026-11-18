import { describe, expect, it } from "vitest"

import {
  derivePublicity,
  publicShare,
  unavailablePublicity,
  type PublicitySession,
} from "./unwrappedPublicity"

function row(over: Partial<PublicitySession>): PublicitySession {
  return {
    repo_full_name: "acme/widgets",
    is_private: false,
    isPublic: false,
    checkpointCount: 1,
    kind: null,
    provider: "github",
    ...over,
  }
}

const names = (repos: Array<{ fullName: string }>) => repos.map((r) => r.fullName)

describe("derivePublicity", () => {
  it("claims nothing from no rows", () => {
    const p = derivePublicity([])
    expect(p.isEmpty).toBe(true)
    expect(p.isUnavailable).toBe(false)
    expect(p.isPartial).toBe(false)
    expect(p.publicRepos).toEqual([])
    expect(p.checkpoints).toEqual({ inPublicRepos: 0, total: 0 })
    expect(publicShare(p)).toBe(0)
  })

  it("splits sessions and checkpoints by repository visibility", () => {
    const p = derivePublicity([
      row({ repo_full_name: "acme/open", checkpointCount: 10 }),
      row({ repo_full_name: "acme/open", checkpointCount: 5 }),
      row({ repo_full_name: "acme/closed", is_private: true, checkpointCount: 85 }),
    ])
    expect(p.sessions).toEqual({ inPublicRepos: 2, total: 3 })
    expect(p.checkpoints).toEqual({ inPublicRepos: 15, total: 100 })
    expect(names(p.publicRepos)).toEqual(["acme/open"])
    expect(names(p.privateRepos)).toEqual(["acme/closed"])
    expect(publicShare(p)).toBeCloseTo(0.15)
  })

  it("counts a session shared out of a private repo separately, on neither side", () => {
    // Reachable by its link, never enumerable by handle, so a handle deck does not count it and
    // neither does the public side here.
    const p = derivePublicity([
      row({ repo_full_name: "acme/closed", is_private: true, isPublic: true, checkpointCount: 7 }),
    ])
    expect(p.sharedFromPrivateRepos).toBe(1)
    expect(p.sessions).toEqual({ inPublicRepos: 0, total: 1 })
    expect(p.checkpoints).toEqual({ inPublicRepos: 0, total: 7 })
    expect(p.publicRepos).toEqual([])
    expect(names(p.privateRepos)).toEqual(["acme/closed"])
  })

  it("counts same-named repositories on different forges as two", () => {
    // The row carries `provider` precisely because a GitHub and an Entire repository can share a
    // full name. Keyed by name alone they would collapse into one and undercount the split.
    const p = derivePublicity([
      row({ repo_full_name: "acme/app", provider: "github" }),
      row({ repo_full_name: "acme/app", provider: "entire" }),
    ])
    expect(p.publicRepos).toHaveLength(2)
    expect(p.publicRepos.map((r) => r.provider).sort()).toEqual(["entire", "github"])
    expect(p.sessions.total).toBe(2)
  })

  it("excludes reviewer-agent sessions from both sides", () => {
    const p = derivePublicity([
      row({ repo_full_name: "acme/open", checkpointCount: 10 }),
      row({ repo_full_name: "acme/open", checkpointCount: 999, kind: "agent_review" }),
    ])
    expect(p.sessions).toEqual({ inPublicRepos: 1, total: 1 })
    expect(p.checkpoints).toEqual({ inPublicRepos: 10, total: 10 })
  })

  it("dedupes and sorts repository names", () => {
    const p = derivePublicity([
      row({ repo_full_name: "zz/last" }),
      row({ repo_full_name: "aa/first" }),
      row({ repo_full_name: "zz/last" }),
    ])
    expect(names(p.publicRepos)).toEqual(["aa/first", "zz/last"])
    expect(p.sessions.total).toBe(3)
  })

  it("drops a row with no repository rather than bucketing it", () => {
    const p = derivePublicity([row({ repo_full_name: "   ", checkpointCount: 99 })])
    expect(p.sessions.total).toBe(0)
    expect(p.checkpoints.total).toBe(0)
    expect(p.isEmpty).toBe(true)
  })

  it("treats a non-finite checkpoint count as zero rather than poisoning the total", () => {
    const p = derivePublicity([row({ checkpointCount: Number.NaN }), row({ checkpointCount: 4 })])
    expect(p.checkpoints.total).toBe(4)
    expect(p.sessions.total).toBe(2)
  })

  it("carries the truncation flag through, so a capped read is not read as a total", () => {
    expect(derivePublicity([row({})], { isPartial: true }).isPartial).toBe(true)
    expect(derivePublicity([row({})]).isPartial).toBe(false)
  })

  it("separates a failed read from a read that found nothing", () => {
    const failed = unavailablePublicity()
    expect(failed.isUnavailable).toBe(true)
    expect(failed.isEmpty).toBe(false)
    expect(derivePublicity([]).isUnavailable).toBe(false)
  })
})
