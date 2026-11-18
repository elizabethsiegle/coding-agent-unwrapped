import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import { buildProfile, type UnwrappedProfile } from "@/data/unwrappedProfile"
import type { RecapResponse } from "@/data/unwrappedQueries"
import type { TrailLike, TrailPhase } from "@/data/unwrappedTrails"

import {
  AgentsCard,
  ColophonCard,
  CoverCard,
  NightCard,
  PersonaCard,
  PublicityCard,
  RhythmCard,
  ShareCard,
  SkillsCard,
  TrailsCard,
  WordsCard,
  YearCard,
} from "."
import { BASIS_SOURCES } from "./PersonaCard"

// ─── Fixtures ────────────────────────────────────────────────────────────────
// Shaped after the reference account in the design spec: window 11 Apr to 10 Nov 2026,
// 779 checkpoints, claude 481 / codex 130 / unknown 168, monthly buckets summing to 782.

type Daily = Array<{ date: string; count: number }>
type Skills = Array<{ skill: string; count: number }>

function datesBetween(first: string, last: string): string[] {
  const out: string[] = []
  const day = new Date(`${first}T00:00:00Z`)
  const end = new Date(`${last}T00:00:00Z`)
  while (day.getTime() <= end.getTime()) {
    out.push(day.toISOString().slice(0, 10))
    day.setUTCDate(day.getUTCDate() + 1)
  }
  return out
}

// Three active days in every seven, weighted so October is clearly the biggest month and
// 9 September is the single biggest day.
function referenceDaily(): Daily {
  return datesBetween("2026-04-11", "2026-11-10").map((date, i) => {
    if (date === "2026-09-09") return { date, count: 53 }
    // The window ends on its last active row, so pin both edges of the covered window.
    if (date === "2026-11-10") return { date, count: 3 }
    if (i % 7 >= 3) return { date, count: 0 }
    const month = date.slice(0, 7)
    const count = month === "2026-10" ? 20 : month === "2026-09" ? 4 : 3
    return { date, count }
  })
}

function agent(id: string, checkpoints: number, skills: Skills = []) {
  return [
    id,
    { agentId: id, agentLabel: id, me: { checkpoints, sessions: 0, tokens: 0, skills } },
  ] as const
}

function recapOf(input: {
  daily: Daily
  agents: Record<string, number>
  skills?: Record<string, Skills>
  summary?: { checkpoints: number; sessions: number; tokens: number; repoCount: number }
}): RecapResponse {
  const summary = input.summary ?? {
    checkpoints: 779,
    sessions: 117,
    tokens: 48_200_000,
    repoCount: 45,
  }
  return {
    daily: input.daily,
    agents: Object.fromEntries(
      Object.entries(input.agents).map(([id, n]) => agent(id, n, input.skills?.[id] ?? [])),
    ),
    summary: {
      me: { checkpoints: summary.checkpoints, sessions: summary.sessions, tokens: summary.tokens },
      repoCount: summary.repoCount,
    },
  } as unknown as RecapResponse
}

const MONTH_KEYS = [
  ["A", "2026-04"],
  ["M", "2026-05"],
  ["J", "2026-06"],
  ["J", "2026-07"],
  ["A", "2026-08"],
  ["S", "2026-09"],
  ["O", "2026-10"],
  ["N", "2026-11"],
] as const

// Monthly buckets sum to 782 against 779 in the window: the three-checkpoint boundary drift.
const REFERENCE_MONTH_COUNTS: Array<Record<string, number>> = [
  { claude: 40, unknown: 60 },
  { claude: 60, unknown: 50 },
  { claude: 55, unknown: 30 },
  { claude: 45, unknown: 20 },
  { claude: 70, unknown: 3 },
  { claude: 55, codex: 48 },
  { claude: 137, codex: 76 },
  { claude: 25, codex: 8 },
]

function monthsOf(counts: Array<Record<string, number>>) {
  return MONTH_KEYS.map(([label, month], i) => ({
    label,
    month,
    recap: recapOf({ daily: [], agents: counts[i] ?? {} }),
  }))
}

const REFERENCE_SKILLS: Record<string, Skills> = {
  claude: [
    { skill: "superpowers:brainstorming", count: 219 },
    { skill: "superpowers:subagent-driven-development", count: 207 },
    { skill: "superpowers:writing-plans", count: 204 },
    { skill: "superpowers:finishing-a-development-branch", count: 117 },
    { skill: "cloudflare", count: 57 },
  ],
}

// The same shape `unwrappedTrailLikes` builds: an internal route path, not an absolute URL.
function trail(number: number, phase: TrailPhase, title: string): TrailLike {
  return { id: `t-${number}`, number, phase, title, url: `/gh/acme/-/trails/${number}` }
}

// 50 trails: 26 complete, 13 building, 11 planning. "test trail" is two words, so the
// stalled picker must skip it.
function referenceTrails(): TrailLike[] {
  const trails: TrailLike[] = []
  for (let i = 1; i <= 26; i++) trails.push(trail(i, "complete", `finished piece of work ${i}`))
  for (let i = 27; i <= 39; i++) trails.push(trail(i, "building", `work in progress ${i}`))
  trails.push(trail(29, "planning", "make background red"))
  trails.push(trail(45, "planning", "change background to green"))
  trails.push(trail(51, "planning", "swap the paper background for a soft bay blue"))
  trails.push(trail(52, "planning", "test trail"))
  for (let i = 53; i <= 59; i++) {
    trails.push(trail(i, "planning", `a longer planning title that never got going ${i}`))
  }
  return trails
}

const REFERENCE_HOURS = [
  { hour: 0, value: 20 },
  { hour: 1, value: 5 },
  { hour: 2, value: 3 },
  { hour: 3, value: 2 },
  { hour: 5, value: 1 },
  { hour: 6, value: 12 },
  { hour: 7, value: 30 },
  { hour: 8, value: 55 },
  { hour: 9, value: 88 },
  { hour: 10, value: 96 },
  { hour: 11, value: 110 },
  { hour: 12, value: 92 },
  { hour: 13, value: 104 },
  { hour: 14, value: 121 },
  { hour: 15, value: 133 },
  { hour: 16, value: 140 },
  { hour: 17, value: 118 },
  { hour: 18, value: 96 },
  { hour: 19, value: 84 },
  { hour: 20, value: 90 },
  { hour: 21, value: 101 },
  { hour: 22, value: 100 },
  { hour: 23, value: 94 },
]

function profileOf(overrides: Partial<Parameters<typeof buildProfile>[0]> = {}): UnwrappedProfile {
  return buildProfile({
    handle: "lizzie",
    recap: recapOf({
      daily: referenceDaily(),
      agents: { claude: 481, codex: 130, unknown: 168 },
      skills: REFERENCE_SKILLS,
    }),
    months: monthsOf(REFERENCE_MONTH_COUNTS),
    trails: referenceTrails(),
    hourly: REFERENCE_HOURS,
    hourStats: { continuity_hours: 2.8 },
    hoursWindowLabel: "13 May to 10 Nov 2026",
    timezone: "Europe/London",
    ...overrides,
  })
}

const referenceProfile = profileOf()

const allCompleteProfile = profileOf({
  trails: referenceTrails()
    .filter((t) => t.phase !== "planning")
    .map((t) => ({ ...t, phase: "complete" })),
})

const partialTrailsProfile = profileOf({ trailsPartial: true })

// 60 trails: the same 50 as the reference account plus 10 that were closed. Closed is the
// fourth phase, and the one the counting used to drop.
const withClosedTrailsProfile = profileOf({
  trails: [
    ...referenceTrails(),
    ...Array.from({ length: 10 }, (_, i) => trail(300 + i, "closed", `abandoned idea number ${i}`)),
  ],
})

const emptyProfile = profileOf({
  recap: recapOf({
    daily: datesBetween("2026-01-01", "2026-01-31").map((date) => ({ date, count: 0 })),
    agents: {},
    summary: { checkpoints: 0, sessions: 0, tokens: 0, repoCount: 0 },
  }),
  months: [],
  trails: [],
  hourly: [],
  hourStats: undefined,
  hoursWindowLabel: "no hourly activity",
})

// A newcomer that overtakes the agent that was leading before it arrived: `leadAgent` is
// still called the lead, but `leadTotal` is the smaller number.
const overtakenProfile = profileOf({
  recap: recapOf({
    daily: referenceDaily(),
    agents: { claude: 100, codex: 400 },
    skills: { claude: [{ skill: "cloudflare", count: 9 }] },
  }),
  months: monthsOf([
    { claude: 30 },
    { claude: 30 },
    { claude: 40 },
    { claude: 5, codex: 90 },
    { claude: 5, codex: 90 },
    { claude: 5, codex: 90 },
    { claude: 5, codex: 70 },
    { claude: 5, codex: 60 },
  ]),
})

// Two named agents, both running from the first month. `deriveAgentStory` has no clean arrival
// to report, so it falls back to kind "loyal": the copy must not read that as "one agent".
const twoAgentsFromTheStartProfile = profileOf({
  recap: recapOf({
    daily: referenceDaily(),
    agents: { claude: 16, codex: 11 },
    skills: REFERENCE_SKILLS,
  }),
  months: monthsOf([
    { claude: 5, codex: 3 },
    { claude: 4, codex: 6 },
    { claude: 7, codex: 2 },
    { claude: 5, codex: 3 },
    { claude: 4, codex: 6 },
    { claude: 7, codex: 2 },
    { claude: 5, codex: 3 },
    { claude: 4, codex: 6 },
  ]),
})

// Recap has checkpoints, /me/activity has no hour rows at all: reachable whenever the last
// activity is older than the hourly endpoint's six-month window.
const noHourRowsProfile = profileOf({
  hourly: [],
  hourStats: undefined,
  hoursWindowLabel: "no hourly activity",
})

const loyalProfile = profileOf({
  recap: recapOf({
    daily: referenceDaily(),
    agents: { claude: 481 },
    skills: REFERENCE_SKILLS,
  }),
  months: monthsOf(REFERENCE_MONTH_COUNTS.map((m) => ({ claude: m.claude ?? 0 }))),
})

// Three named agents, one of which arrived cleanly in month four and one in month six.
// `deriveAgentStory` reports the earliest clean arrival, so kind is "second-agent" on an
// account that ran three agents.
const threeAgentsProfile = profileOf({
  recap: recapOf({
    daily: referenceDaily(),
    agents: { claude: 487, codex: 162, opencode: 18 },
    skills: REFERENCE_SKILLS,
  }),
  months: monthsOf([
    { claude: 40 },
    { claude: 60 },
    { claude: 55 },
    { claude: 45, codex: 10 },
    { claude: 70, codex: 20 },
    { claude: 55, codex: 48, opencode: 5 },
    { claude: 137, codex: 76, opencode: 9 },
    { claude: 25, codex: 8, opencode: 4 },
  ]),
})

// No skills, one agent, and most of the hour rows after dark: the persona rests on the hour
// rows alone, which is a different source from the reference account's.
const nightShiftProfile = profileOf({
  recap: recapOf({ daily: referenceDaily(), agents: { claude: 481 } }),
  months: monthsOf(REFERENCE_MONTH_COUNTS.map((m) => ({ claude: m.claude ?? 0 }))),
  hourly: [
    { hour: 14, value: 40 },
    { hour: 23, value: 60 },
  ],
})

const ALL_CARDS = [
  ["CoverCard", CoverCard],
  ["YearCard", YearCard],
  ["TrailsCard", TrailsCard],
  ["RhythmCard", RhythmCard],
  ["NightCard", NightCard],
  ["AgentsCard", AgentsCard],
  ["WordsCard", WordsCard],
  ["SkillsCard", SkillsCard],
  ["PersonaCard", PersonaCard],
  ["ShareCard", ShareCard],
  ["ColophonCard", ColophonCard],
] as const

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("the eleven cards", () => {
  it("shows the covered window verbatim on the cover", () => {
    render(<CoverCard profile={referenceProfile} />)
    expect(screen.getByText(/11 Apr to 10 Nov 2026/)).toBeInTheDocument()
  })

  it("discloses the mixed window on the rhythm card", () => {
    render(<RhythmCard profile={referenceProfile} />)
    expect(screen.getByText(/activity window/i)).toBeInTheDocument()
  })

  it("discloses the server-side daily buckets on the rhythm card", () => {
    render(<RhythmCard profile={referenceProfile} />)
    expect(screen.getByText(/server/i)).toBeInTheDocument()
  })

  it("discloses the month bucket drift on the agents card", () => {
    render(<AgentsCard profile={referenceProfile} />)
    expect(screen.getByText(/782/)).toBeInTheDocument()
  })

  it("pairs the drift with the agent total, not with summary checkpoints", () => {
    const profile = profileOf({
      recap: recapOf({
        daily: referenceDaily(),
        agents: { claude: 481, codex: 130, unknown: 168 },
        skills: REFERENCE_SKILLS,
        // summary.me.checkpoints deliberately disagrees with sum(recap.agents) = 779.
        summary: { checkpoints: 700, sessions: 117, tokens: 1, repoCount: 45 },
      }),
    })
    render(<AgentsCard profile={profile} />)
    const proof = screen.getByTestId("agents-proof")
    expect(proof).toHaveTextContent("782")
    expect(proof).toHaveTextContent("779")
    expect(proof).not.toHaveTextContent("700")
  })

  it("names the unattributed band on the agents card", () => {
    render(<AgentsCard profile={referenceProfile} />)
    expect(screen.getByTestId("agents-proof")).toHaveTextContent(
      /unattributed|could not attribute/i,
    )
  })

  it("says the lead finished ahead only when the lead total is the larger number", () => {
    render(<AgentsCard profile={referenceProfile} />)
    expect(screen.getByTestId("agents-lead")).toHaveTextContent(/finished the window ahead/i)
  })

  // Two window totals prove who ended in front. They do not prove who led in every month, and
  // the monthly bars sit directly under this sentence, so an "all the way through" claim can be
  // contradicted by the chart beside it.
  it("claims only what two window totals prove, never a month-by-month lead", () => {
    render(<AgentsCard profile={referenceProfile} />)
    const lead = screen.getByTestId("agents-lead")
    expect(lead).not.toHaveTextContent(/stayed ahead|whole window|throughout|every month/i)
    expect(lead).toHaveTextContent(/481/)
    expect(lead).toHaveTextContent(/130/)
  })

  it("never claims the lead held when the newcomer overtook it", () => {
    render(<AgentsCard profile={overtakenProfile} />)
    const lead = screen.getByTestId("agents-lead")
    expect(lead).not.toHaveTextContent(/stayed ahead|finished the window ahead/i)
    expect(lead).toHaveTextContent(/400/)
  })

  // `deriveAgentStory` reports the earliest clean arrival, which on a three-agent account need
  // not be the second agent. The cover counts named agents and would say "3 agents, side by
  // side" on the same deck.
  it("never calls a three-agent account a second agent turning up", () => {
    expect(threeAgentsProfile.story.kind).toBe("second-agent")
    expect(threeAgentsProfile.namedAgents).toHaveLength(3)
    render(<AgentsCard profile={threeAgentsProfile} />)
    const headline = screen.getByTestId("agents-headline")
    expect(headline).not.toHaveTextContent(/second agent/i)
    expect(headline).toHaveTextContent(/3 agents/i)
  })

  it("agrees with the cover about how many agents there were", () => {
    render(<CoverCard profile={threeAgentsProfile} />)
    expect(screen.getByText(/3 agents, side by side/i)).toBeInTheDocument()
  })

  it("gives a loyal account its own headline", () => {
    render(<AgentsCard profile={loyalProfile} />)
    expect(screen.getByTestId("agents-headline")).toHaveTextContent(/loyal/i)
  })

  it("never calls a two-agent account loyal just because no newcomer arrived cleanly", () => {
    expect(twoAgentsFromTheStartProfile.story.kind).toBe("loyal")
    render(<AgentsCard profile={twoAgentsFromTheStartProfile} />)
    const headline = screen.getByTestId("agents-headline")
    expect(headline).not.toHaveTextContent(/loyal/i)
    expect(headline).toHaveTextContent(/2 agents/i)
  })

  it("never tells a two-agent account it ran one agent all year", () => {
    render(<CoverCard profile={twoAgentsFromTheStartProfile} />)
    expect(screen.queryByText(/One agent, all year/i)).not.toBeInTheDocument()
    expect(screen.getByText(/2 agents, side by side/i)).toBeInTheDocument()
  })

  it("names no peak hour when there are checkpoints but no hour rows", () => {
    expect(noHourRowsProfile.isEmpty).toBe(false)
    render(<RhythmCard profile={noHourRowsProfile} />)
    expect(screen.queryByText(/peak at/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/00:00/)).not.toBeInTheDocument()
    expect(screen.getByText(/no hour rows/i)).toBeInTheDocument()
  })

  it("measures no night share when there are no hour rows to measure", () => {
    render(<NightCard profile={noHourRowsProfile} />)
    expect(screen.queryByText(/0% of your tracked activity/i)).not.toBeInTheDocument()
    expect(screen.queryByTestId("night-late-hour")).not.toBeInTheDocument()
  })

  it("states the zone the hour rows were bucketed in on the night card", () => {
    render(<NightCard profile={referenceProfile} />)
    expect(screen.getByTestId("night-proof")).toHaveTextContent("bucketed in Europe/London")
  })

  it("states the zone on the rhythm proof line", () => {
    render(<RhythmCard profile={referenceProfile} />)
    expect(screen.getByTestId("card-proof")).toHaveTextContent("bucketed in Europe/London")
  })

  it("renders no quote block when no trail is stalled", () => {
    render(<TrailsCard profile={allCompleteProfile} />)
    expect(screen.queryByTestId("stalled-trails")).not.toBeInTheDocument()
  })

  it("lists the stalled trails when there are some", () => {
    render(<TrailsCard profile={referenceProfile} />)
    const stalled = screen.getByTestId("stalled-trails")
    expect(stalled).toHaveTextContent("make background red")
    expect(stalled).not.toHaveTextContent("test trail")
  })

  it("counts closed trails in the trails card total", () => {
    render(<TrailsCard profile={withClosedTrailsProfile} />)
    // 26 complete, 13 building, 11 planning, 10 closed. A user who counts their own list gets 60.
    expect(screen.getByText(/60 trails/)).toBeInTheDocument()
    expect(screen.queryByText(/50 trails/)).not.toBeInTheDocument()
  })

  it("says what happened to the closed trails rather than leaving a gap in the total", () => {
    const { container } = render(<TrailsCard profile={withClosedTrailsProfile} />)
    expect(container.textContent).toMatch(/10 were closed/)
  })

  it("does not mention closed trails when there are none", () => {
    const { container } = render(<TrailsCard profile={referenceProfile} />)
    expect(container.textContent).not.toMatch(/were closed|was closed/)
  })

  // The API hands back a path, not a URL. Rendered as-is this deck would point every trail at
  // its own origin, where nothing of the sort exists, so each one is resolved against
  // entire.com and opened away from the deck rather than on top of it.
  it("links a stalled trail to entire.com in a new tab", () => {
    render(<TrailsCard profile={referenceProfile} />)
    const links = within(screen.getByTestId("stalled-trails")).getAllByRole("link")
    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      expect(link.getAttribute("href")).toMatch(/^https:\/\/entire\.com\/gh\/acme\/-\/trails\/\d+$/)
      expect(link).toHaveAttribute("target", "_blank")
      expect(link).toHaveAttribute("rel", "noreferrer")
    }
  })

  it("discloses a possibly truncated trail list on the trails card", () => {
    render(<TrailsCard profile={partialTrailsProfile} />)
    expect(screen.getByTestId("trails-proof")).toHaveTextContent(/truncat|first page|at least/i)
  })

  it("discloses the truncated trail list wherever the persona is explained", () => {
    render(<PersonaCard profile={partialTrailsProfile} />)
    expect(screen.getByTestId("persona-receipt")).toHaveTextContent(/truncat|first page|at least/i)
  })

  it("states that the persona carries no ranking or estimate", () => {
    render(<PersonaCard profile={referenceProfile} />)
    expect(screen.getByTestId("persona-receipt")).toHaveTextContent(
      /No ranking, no percentile, no time-saved estimate/i,
    )
  })

  it("renders an empty state instead of NaN for a user with no activity", () => {
    render(<YearCard profile={emptyProfile} />)
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Infinity/)).not.toBeInTheDocument()
  })

  it("never tells an empty account it peaks at midnight", () => {
    render(<NightCard profile={emptyProfile} />)
    expect(screen.queryByText(/00:00/)).not.toBeInTheDocument()
    expect(screen.queryByText(/midnight/i)).not.toBeInTheDocument()
  })

  it("names the busiest late hour from the data, not a hardcoded hour", () => {
    render(<NightCard profile={referenceProfile} />)
    const late = screen.getByTestId("night-late-hour")
    expect(late).toHaveTextContent("22:00")
    expect(late).not.toHaveTextContent("23:00")
  })

  it("counts hourly rows as activity rather than as checkpoints", () => {
    render(<NightCard profile={referenceProfile} />)
    expect(screen.getByTestId("night-proof")).toHaveTextContent(/not checkpoints/i)
  })

  it("does not describe the window row count as a calendar span", () => {
    render(<YearCard profile={referenceProfile} />)
    expect(screen.getByTestId("year-sub")).toHaveTextContent(/row/i)
  })

  it("says plainly that the words card has no source yet", () => {
    render(<WordsCard profile={referenceProfile} />)
    expect(screen.getByTestId("words-proof")).toHaveTextContent(/no source|not available/i)
  })

  it("ranks the skills with their counts", () => {
    render(<SkillsCard profile={referenceProfile} />)
    const list = screen.getByTestId("skills-list")
    expect(list).toHaveTextContent("brainstorming")
    expect(list).toHaveTextContent("219")
    expect(list).toHaveTextContent("cloudflare")
  })

  // The seam this card left is now filled: the composer, not the card, owns the exports.
  it("mounts the share composer and its exports in its slot", () => {
    render(<ShareCard profile={referenceProfile} />)
    const slot = screen.getByTestId("share-composer-slot")
    expect(slot).toContainElement(screen.getByRole("button", { name: /download square/i }))
    expect(slot).toContainElement(screen.getByRole("button", { name: /download vertical/i }))
  })

  it("keeps trail titles out of the share card", () => {
    render(<ShareCard profile={referenceProfile} />)
    expect(screen.queryByText(/make background red/i)).not.toBeInTheDocument()
  })

  it("maps every card to its source on the colophon", () => {
    render(<ColophonCard profile={referenceProfile} />)
    const ledger = screen.getByTestId("colophon-ledger")
    expect(ledger).toHaveTextContent("/me/recap")
    expect(ledger).toHaveTextContent("/me/activity")
  })

  // One line per card is what the card promises, and there are eleven cards.
  it("gives the colophon one row per card in the deck", () => {
    render(<ColophonCard profile={referenceProfile} />)
    expect(screen.getByTestId("colophon-ledger").querySelectorAll("dt")).toHaveLength(11)
    expect(screen.getByTestId("colophon-ledger")).toHaveTextContent("10 Colophon")
  })

  // The card whose job is naming each card's source must not name one account's source for
  // everybody: a NIGHT SHIFT title comes from the hour rows, not from skills and trail phases.
  it("names the source this account's persona actually came from", () => {
    expect(nightShiftProfile.persona.title).toBe("THE NIGHT SHIFT")
    render(<ColophonCard profile={nightShiftProfile} />)
    const ledger = screen.getByTestId("colophon-ledger")
    expect(ledger).not.toHaveTextContent(/skill counts and trail phases/i)
    expect(ledger).toHaveTextContent(/\/me\/activity/)
  })

  it("keeps the colophon persona row in step with the persona card's own receipt", () => {
    for (const profile of [referenceProfile, nightShiftProfile]) {
      const ledger = render(<ColophonCard profile={profile} />).container.textContent ?? ""
      const receipt = render(<PersonaCard profile={profile} />).container.textContent ?? ""
      for (const basis of profile.persona.basis) {
        expect(BASIS_SOURCES[basis]).toBeDefined()
        expect(ledger).toContain(BASIS_SOURCES[basis]!)
        expect(receipt).toContain(BASIS_SOURCES[basis]!)
      }
    }
  })

  // The share card's figures are not "the same as card 01" once the peak hour toggle is on:
  // that row is the only one in the deck that comes from /me/activity.
  it("does not claim the share card reuses card 01 and nothing else", () => {
    render(<ColophonCard profile={referenceProfile} />)
    expect(screen.getByTestId("colophon-ledger")).not.toHaveTextContent(
      /the same figures as card 01/i,
    )
  })

  it.each(ALL_CARDS)("%s is one labelled region with a proof line", (_name, Card) => {
    render(<Card profile={referenceProfile} />)
    expect(screen.getAllByRole("region")).toHaveLength(1)
    expect(screen.getByTestId("card-proof")).toBeInTheDocument()
  })

  it.each(ALL_CARDS)("%s renders an empty profile without NaN or Infinity", (_name, Card) => {
    const { container } = render(<Card profile={emptyProfile} />)
    expect(container.textContent).not.toMatch(/NaN|Infinity|undefined|null/)
  })
})

// ─── Reads that did not come back ────────────────────────────────────────────
// Every one of these is a shape a real account produces: a trail list the session may not see,
// a time zone /me/activity rejects, a month that timed out. The deck renders either way, and
// the cards that lost a source say so instead of printing a zero nobody measured.

const noTrailsProfile = profileOf({ trails: [], trailsUnavailable: true })
const noHoursProfile = profileOf({ hourly: [], hourStats: undefined, hoursUnavailable: true })
const missingMonthsProfile = profileOf({
  months: monthsOf(REFERENCE_MONTH_COUNTS).map((m, i) => (i < 3 ? { ...m, recap: null } : m)),
})

describe("a source that did not come back", () => {
  const allReadsFailedProfile = profileOf({
    trails: [],
    trailsUnavailable: true,
    hourly: [],
    hourStats: undefined,
    hoursUnavailable: true,
    months: monthsOf(REFERENCE_MONTH_COUNTS).map((m) => ({ ...m, recap: null })),
  })

  it.each(ALL_CARDS)("renders %s when all three optional reads fail", (_name, Card) => {
    render(<Card profile={allReadsFailedProfile} />)
    expect(screen.getByRole("region")).toBeInTheDocument()
  })

  it("says the trail list did not load rather than claiming no trails", () => {
    render(<TrailsCard profile={noTrailsProfile} />)
    expect(screen.getByText(/didn't load/i)).toBeInTheDocument()
    expect(screen.queryByText(/No trails yet/i)).not.toBeInTheDocument()
    expect(screen.getByTestId("trails-proof")).toHaveTextContent(/did not come back/i)
  })

  it("says the hours did not load rather than claiming no hours were worked", () => {
    render(<NightCard profile={noHoursProfile} />)
    expect(screen.getByText(/didn't load/i)).toBeInTheDocument()
    expect(screen.queryByText(/No hours to read yet/i)).not.toBeInTheDocument()
    expect(screen.getByTestId("night-proof")).toHaveTextContent(/failed/i)
  })

  it("keeps the two empty-hour cases apart on the night card", () => {
    render(<NightCard profile={noHourRowsProfile} />)
    expect(screen.getByText(/No hours to read yet/i)).toBeInTheDocument()
    expect(screen.queryByText(/didn't load/i)).not.toBeInTheDocument()
  })

  it("blames the missing months, not a month boundary, for the gap in the bars", () => {
    render(<AgentsCard profile={missingMonthsProfile} />)
    const proof = screen.getByTestId("agents-proof")
    expect(proof).toHaveTextContent(/3 of the twelve month reads did not come back/i)
    expect(proof).not.toHaveTextContent(/sit on a month boundary/i)
  })

  it("warns on the persona receipt that a title decided without trails may be the wrong one", () => {
    render(<PersonaCard profile={noTrailsProfile} />)
    expect(screen.getByTestId("persona-receipt")).toHaveTextContent(/trail list did not load/i)
  })

  it("names the failed sources in the colophon rather than citing an endpoint that gave nothing", () => {
    render(<ColophonCard profile={noTrailsProfile} />)
    expect(screen.getByTestId("colophon-ledger")).toHaveTextContent(
      /your trail list: did not load on this visit/i,
    )
  })

  it("leaves the colophon's source lines alone when every read came back", () => {
    render(<ColophonCard profile={referenceProfile} />)
    expect(screen.getByTestId("colophon-ledger")).not.toHaveTextContent(/did not load/i)
  })
})

describe("the colophon's share row", () => {
  it("names every source the share card can draw on, the trail list included", () => {
    // The default export carries a trails row read from the trail list. A provenance card that
    // names only two of its three sources is wrong about the one thing it exists to state.
    render(<ColophonCard profile={referenceProfile} />)
    const ledger = screen.getByTestId("colophon-ledger")
    expect(ledger).toHaveTextContent(/09 Share/i)
    expect(ledger).toHaveTextContent(/your trail list for the trails row/i)
  })
})

describe("PublicityCard", () => {
  const sessions = [
    {
      repo_full_name: "acme/open",
      is_private: false,
      isPublic: false,
      checkpointCount: 15,
      kind: null,
      provider: "github" as const,
    },
    {
      repo_full_name: "acme/closed",
      is_private: true,
      isPublic: false,
      checkpointCount: 85,
      kind: null,
      provider: "github" as const,
    },
  ]

  it("says what share of the year a stranger would reach, and how to widen it", () => {
    render(<PublicityCard profile={profileOf({ publicitySessions: sessions })} />)
    expect(screen.getByText(/a stranger would see 15% of this/i)).toBeInTheDocument()
    expect(screen.getByTestId("publicity-sub")).toHaveTextContent(
      /1 of your 2 repositories are public/i,
    )
    expect(screen.getByTestId("publicity-sub")).toHaveTextContent(/make a repository public/i)
  })

  it("shows both sides of the split as counted figures", () => {
    render(<PublicityCard profile={profileOf({ publicitySessions: sessions })} />)
    expect(screen.getByText("1 of 2")).toBeInTheDocument()
    expect(screen.getByText("15 of 100")).toBeInTheDocument()
  })

  it("calls a capped read a sample instead of a total", () => {
    render(
      <PublicityCard
        profile={profileOf({ publicitySessions: sessions, publicityPartial: true })}
      />,
    )
    expect(screen.getByText(/a stranger would see about 15% of this/i)).toBeInTheDocument()
    expect(screen.getByTestId("publicity-sub")).toHaveTextContent(/a sample of the window/i)
    expect(screen.getByText("1000 sessions")).toBeInTheDocument()
  })

  it("names its own window, which is not the deck's", () => {
    render(<PublicityCard profile={profileOf({ publicitySessions: sessions })} />)
    expect(screen.getByTestId("card-proof")).toHaveTextContent(/last six months/i)
    expect(screen.getByTestId("card-proof")).toHaveTextContent(/not the window on the rest/i)
  })

  it("says the read failed rather than showing a zero", () => {
    render(<PublicityCard profile={profileOf({ publicityUnavailable: true })} />)
    expect(screen.getByText(/couldn’t read your repositories/i)).toBeInTheDocument()
    expect(screen.getByText("not read")).toBeInTheDocument()
    expect(screen.getByTestId("publicity-sub")).toHaveTextContent(/not showing you a zero/i)
  })

  it("distinguishes an empty window from a failed read", () => {
    render(<PublicityCard profile={profileOf({ publicitySessions: [] })} />)
    expect(screen.getByText(/no sessions in this window/i)).toBeInTheDocument()
    expect(screen.getByTestId("publicity-sub")).toHaveTextContent(/nothing here to make public/i)
  })
})
