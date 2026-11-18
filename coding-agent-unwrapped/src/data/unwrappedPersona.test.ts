import { describe, expect, it } from "vitest"

import type { AgentStory } from "./unwrappedAgents"
import { derivePersona, mergeSkills, type SkillCount } from "./unwrappedPersona"
import type { RecapResponse } from "./unwrappedQueries"

function makeRecap(skillsByAgent: Record<string, SkillCount[]>): RecapResponse {
  const agents: Record<string, unknown> = {}
  for (const [id, skills] of Object.entries(skillsByAgent)) {
    agents[id] = {
      agentId: id,
      agentLabel: id,
      me: { sessions: 0, checkpoints: 0, tokens: 0, skills },
    }
  }
  return { agents } as unknown as RecapResponse
}

// Real figures, split across two agents so the merge has something to sum.
const recap = makeRecap({
  claude: [
    { skill: "superpowers:brainstorming", count: 200 },
    { skill: "superpowers:subagent-driven-development", count: 207 },
    { skill: "superpowers:writing-plans", count: 150 },
    { skill: "superpowers:finishing-a-development-branch", count: 117 },
    { skill: "cloudflare", count: 57 },
    { skill: "claude-api", count: 20 },
    { skill: "superpowers:executing-plans", count: 16 },
    { skill: "impeccable:impeccable", count: 13 },
    { skill: "superpowers:systematic-debugging", count: 10 },
  ],
  codex: [
    { skill: "superpowers:brainstorming", count: 19 },
    { skill: "superpowers:writing-plans", count: 54 },
  ],
})

const plannerSkills: SkillCount[] = [
  { skill: "superpowers:brainstorming", count: 219 },
  { skill: "superpowers:subagent-driven-development", count: 207 },
  { skill: "superpowers:writing-plans", count: 204 },
  { skill: "superpowers:finishing-a-development-branch", count: 117 },
  { skill: "cloudflare", count: 57 },
]

const loyalStory: AgentStory = {
  kind: "loyal",
  leadAgent: "claude",
  newcomer: null,
  arrivedMonth: null,
  leadTotal: 481,
  newcomerTotal: 0,
}
const noneStory: AgentStory = { ...loyalStory, kind: "none", leadAgent: null, leadTotal: 0 }
const secondAgent: AgentStory = {
  kind: "second-agent",
  leadAgent: "claude",
  newcomer: "codex",
  arrivedMonth: "2026-09",
  leadTotal: 481,
  newcomerTotal: 130,
}

describe("mergeSkills", () => {
  it("sums skill counts across agents and ranks them", () => {
    const merged = mergeSkills(recap)
    expect(merged[0]).toEqual({ skill: "superpowers:brainstorming", count: 219 })
    expect(merged[2]).toEqual({ skill: "superpowers:writing-plans", count: 204 })
  })

  it("breaks ties by skill name and tolerates missing skills", () => {
    const r = makeRecap({
      a: [
        { skill: "b", count: 1 },
        { skill: "a", count: 1 },
      ],
    })
    ;(r.agents as Record<string, unknown>).x = { me: {} }
    expect(mergeSkills(r).map((s) => s.skill)).toEqual(["a", "b"])
  })
})

describe("derivePersona", () => {
  it("names the planner when planning skills lead and trails sit in planning", () => {
    const p = derivePersona({
      skills: plannerSkills,
      phases: { complete: 26, building: 13, planning: 11, closed: 0 },
      story: loyalStory,
      nightShare: 0.12,
    })
    expect(p.title).toBe("THE PLANNER")
    expect(p.basis).toContain("skills")
    expect(p.basis).toContain("trail-phases")
  })

  it("does not name the planner when no trail is in planning", () => {
    const p = derivePersona({
      skills: plannerSkills,
      phases: { complete: 40, building: 0, planning: 0, closed: 0 },
      story: loyalStory,
      nightShare: 0.12,
    })
    expect(p.title).not.toBe("THE PLANNER")
  })

  it("does not name the planner when only one planning skill is near the top", () => {
    const p = derivePersona({
      skills: [
        { skill: "superpowers:brainstorming", count: 9 },
        { skill: "cloudflare", count: 8 },
        { skill: "claude-api", count: 7 },
      ],
      phases: { complete: 1, building: 0, planning: 5, closed: 0 },
      story: loyalStory,
      nightShare: 0,
    })
    expect(p.title).not.toBe("THE PLANNER")
  })

  it("matches any skill ending -plans after the namespace", () => {
    const p = derivePersona({
      skills: [
        { skill: "x:executing-plans", count: 9 },
        { skill: "superpowers:brainstorming", count: 8 },
      ],
      phases: { complete: 0, building: 0, planning: 1, closed: 0 },
      story: noneStory,
      nightShare: 0,
    })
    expect(p.title).toBe("THE PLANNER")
  })

  it("fires the switch-hitter only when the newcomer outright out-totals the lead", () => {
    const base = {
      skills: [],
      phases: { complete: 1, building: 1, planning: 0, closed: 0 },
      nightShare: 0,
    }
    expect(derivePersona({ ...base, story: secondAgent }).title).not.toBe("THE SWITCH-HITTER")
    const p = derivePersona({
      ...base,
      story: { ...secondAgent, leadTotal: 100, newcomerTotal: 130 },
    })
    expect(p.title).toBe("THE SWITCH-HITTER")
    expect(p.basis).toContain("agents")
  })

  it("names the night shift at a quarter of activity after dark", () => {
    const p = derivePersona({
      skills: [],
      phases: { complete: 1, building: 1, planning: 0, closed: 0 },
      story: noneStory,
      nightShare: 0.25,
    })
    expect(p.title).toBe("THE NIGHT SHIFT")
    expect(p.basis).toContain("night-share")
  })

  it("names the finisher at 70 percent complete and never on zero trails", () => {
    const f = derivePersona({
      skills: [],
      phases: { complete: 7, building: 3, planning: 0, closed: 0 },
      story: noneStory,
      nightShare: 0,
    })
    expect(f.title).toBe("THE FINISHER")
    const z = derivePersona({
      skills: [],
      phases: { complete: 0, building: 0, planning: 0, closed: 0 },
      story: noneStory,
      nightShare: 0,
    })
    expect(z.title).toBe("THE BUILDER")
    expect(z.why).not.toContain("NaN")
  })

  // 7 of 10 live trails reads as 70% complete, but the account has 50 trails: 40 of them are
  // closed. The completion rate the title rests on has to divide by every trail the user can
  // count, or the deck hands them a finisher's title they can disprove from their own list.
  it("divides the completion rate by every trail, closed ones included", () => {
    const p = derivePersona({
      skills: [],
      phases: { complete: 7, building: 0, planning: 3, closed: 40 },
      story: noneStory,
      nightShare: 0,
    })
    expect(p.title).not.toBe("THE FINISHER")
    expect(p.title).toBe("THE BUILDER")
  })

  it("quotes the full trail total in the finisher's reason", () => {
    const p = derivePersona({
      skills: [],
      phases: { complete: 45, building: 1, planning: 1, closed: 3 },
      story: noneStory,
      nightShare: 0,
    })
    expect(p.title).toBe("THE FINISHER")
    expect(p.why).toContain("45 of your 50 trails")
  })

  it("falls back to the builder when no rule fires", () => {
    const p = derivePersona({
      skills: [],
      phases: { complete: 0, building: 1, planning: 0, closed: 0 },
      story: noneStory,
      nightShare: 0,
    })
    expect(p.title).toBe("THE BUILDER")
    expect(p.basis).toEqual(["fallback"])
  })
})
