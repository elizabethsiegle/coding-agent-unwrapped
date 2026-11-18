// Trails are counted by `phase`, never `status`: every trail can be status "open", so status
// carries no signal. Titles are private user content: pass them through, never log them.

import type { ProjectTrailsResponse } from "@/data/apiTypes"

/**
 * The phase union the API actually returns, taken from the generated response rather than
 * written down here. It was `string` once, and that widening is why a whole phase could go
 * uncounted without the compiler saying a word: narrowing it makes the next phase the API adds
 * a build error in `countPhases` instead of a silently missing bucket on the card.
 */
export type TrailPhase = ProjectTrailsResponse["items"][number]["phase"]

export interface TrailLike {
  /**
   * The API's canonical trail id. `number` is per-project, so two projects both have a #1 and
   * it cannot identify a row in a list that spans projects, which /me/project-trails does.
   */
  id: string
  number: number
  url: string
  title: string
  phase: TrailPhase
}

/** One bucket per phase. All four are counted, and the total is their sum. */
export interface TrailPhaseCounts {
  complete: number
  building: number
  planning: number
  closed: number
}

export interface StalledTrail {
  /** Canonical id, for identity. `number` is per-project and is for display only. */
  id: string
  number: number
  url: string
  title: string
}

/** Placeholder titles like "test" and "trail" are not the joke, so require this many words. */
const MIN_TITLE_WORDS = 3

function wordCount(title: string): number {
  return title.trim().split(/\s+/).filter(Boolean).length
}

/**
 * Counts every phase explicitly. No `else` and no default bucket: an unhandled phase is a
 * compile error, because the alternative is a trail that the user can see in their own list
 * and that this deck quietly leaves out of "N trails".
 */
export function countPhases(trails: readonly TrailLike[]): TrailPhaseCounts {
  const counts: TrailPhaseCounts = { complete: 0, building: 0, planning: 0, closed: 0 }
  for (const t of trails) {
    switch (t.phase) {
      case "complete":
        counts.complete += 1
        break
      case "building":
        counts.building += 1
        break
      case "planning":
        counts.planning += 1
        break
      case "closed":
        counts.closed += 1
        break
      default:
        assertNoUncountedPhase(t.phase)
    }
  }
  return counts
}

/** Every trail that was counted, which is every trail in the list. */
export function trailTotal(phases: TrailPhaseCounts): number {
  return phases.complete + phases.building + phases.planning + phases.closed
}

/**
 * Reached only if the API grows a phase this module does not count, which TypeScript rejects at
 * the call site. At runtime an unknown phase is skipped rather than guessed at.
 */
function assertNoUncountedPhase(_phase: never): void {}

/** Planning trails with 3+ word titles, shortest title first (ties by trail number). */
export function pickStalledTrails(trails: readonly TrailLike[], limit = 3): StalledTrail[] {
  return trails
    .filter((t) => t.phase === "planning" && wordCount(t.title) >= MIN_TITLE_WORDS)
    .toSorted((a, b) => a.title.trim().length - b.title.trim().length || a.number - b.number)
    .slice(0, Math.max(0, limit))
    .map((t) => ({ id: t.id, number: t.number, url: t.url, title: t.title }))
}
