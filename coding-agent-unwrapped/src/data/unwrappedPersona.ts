import type { AgentStory } from "./unwrappedAgents"
import type { RecapResponse } from "./unwrappedQueries"
import { trailTotal, type TrailPhaseCounts } from "./unwrappedTrails"

// Source of truth for skills is /me/recap (agents[id].me.skills), the only endpoint that exposes
// skill invocation counts. Skill names and trail counts are private user content: never log them.

export interface SkillCount {
  skill: string
  count: number
}

export interface Persona {
  title: string
  /** One plain sentence quoting the figures that produced the title. No rankings or percentiles. */
  why: string
  /** Which sources decided the title: "skills", "trail-phases", "agents", "night-share", "fallback". */
  basis: string[]
}

export function mergeSkills(recap: RecapResponse): SkillCount[] {
  const totals = new Map<string, number>()
  for (const agent of Object.values(recap.agents ?? {})) {
    const skills = agent?.me?.skills
    if (!Array.isArray(skills)) continue
    for (const s of skills) {
      if (!s || typeof s.skill !== "string" || !Number.isFinite(s.count) || s.count <= 0) continue
      totals.set(s.skill, (totals.get(s.skill) ?? 0) + s.count)
    }
  }
  return [...totals.entries()]
    .map(([skill, count]) => ({ skill, count }))
    .sort((a, b) => b.count - a.count || a.skill.localeCompare(b.skill))
}

// Skill names are namespaced ("superpowers:writing-plans"), so judge the part after the colon.
function isPlanningSkill(skill: string): boolean {
  const name = skill.slice(skill.lastIndexOf(":") + 1)
  return name === "brainstorming" || name === "writing-plans" || name.endsWith("-plans")
}

const NIGHT_SHARE_THRESHOLD = 0.25
const FINISHER_SHARE_THRESHOLD = 0.7

function bareName(skill: string): string {
  return skill.slice(skill.lastIndexOf(":") + 1)
}

export function derivePersona(input: {
  skills: SkillCount[]
  phases: TrailPhaseCounts
  story: AgentStory
  nightShare: number
}): Persona {
  const { skills, phases, story, nightShare } = input

  // 1. THE PLANNER. The reference account's top two skills overall are brainstorming and
  // subagent-driven-development, so "top two are planning" cannot be read literally. The strictest
  // reading that holds: the #1 skill is planning-oriented and at least two of the top three are.
  const top3 = skills.slice(0, 3)
  const planningInTop3 = top3.filter((s) => isPlanningSkill(s.skill))
  if (
    top3.length > 0 &&
    isPlanningSkill(top3[0]!.skill) &&
    planningInTop3.length >= 2 &&
    phases.planning >= 1
  ) {
    const names = planningInTop3.map((s) => `${bareName(s.skill)} (${s.count})`).join(" and ")
    return {
      title: "THE PLANNER",
      why: `${names} are among your three most-used skills, and ${phases.planning} of your trails never left the planning phase.`,
      basis: ["skills", "trail-phases"],
    }
  }

  // 2. THE SWITCH-HITTER. Without per-month data, the only outright lead we can prove is a newcomer
  // whose total beats the incumbent. Under-firing is the correct failure direction.
  if (story.kind === "second-agent" && story.newcomerTotal > story.leadTotal) {
    return {
      title: "THE SWITCH-HITTER",
      why: `${story.newcomer ?? "Your newer agent"} logged ${story.newcomerTotal} checkpoints, more than ${story.leadAgent ?? "your first agent"} at ${story.leadTotal}.`,
      basis: ["agents"],
    }
  }

  // 3. THE NIGHT SHIFT.
  if (Number.isFinite(nightShare) && nightShare >= NIGHT_SHARE_THRESHOLD) {
    return {
      title: "THE NIGHT SHIFT",
      why: `${Math.round(nightShare * 100)}% of your activity landed after dark.`,
      basis: ["night-share"],
    }
  }

  // 4. THE FINISHER. The denominator is every trail, closed ones included: dividing by the
  // three live phases would read 7 complete out of 7 complete plus 3 planning as 70% while the
  // user's own list showed 50 trails. Guard the divide: zero trails must not match.
  const total = trailTotal(phases)
  if (total > 0 && phases.complete / total >= FINISHER_SHARE_THRESHOLD) {
    return {
      title: "THE FINISHER",
      why: `${phases.complete} of your ${total} trails reached complete.`,
      basis: ["trail-phases"],
    }
  }

  // 5. THE BUILDER.
  return {
    title: "THE BUILDER",
    why: "No single pattern stood out, so you get the default: you build.",
    basis: ["fallback"],
  }
}
