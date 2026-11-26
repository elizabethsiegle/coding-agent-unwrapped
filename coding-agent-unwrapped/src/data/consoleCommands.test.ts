import { describe, expect, it, vi } from "vitest"

import { columns, parseArgs, runCommand, type ConsoleContext } from "@/data/consoleCommands"
import type { Viewer } from "@/data/session"
import { ApiError } from "@/lib/api/client"

const VIEWER: Viewer = {
  handle: "ada",
  signInAvailable: true,
  mode: "visitor",
  source: "oauth",
  // The extra half minute is slack: the phrase floors the remainder, and a fixture built to
  // the exact minute flips to "3h 11m" as soon as the test takes any time at all to run.
  expiresAt: Date.now() + 3 * 60 * 60 * 1000 + 12 * 60 * 1000 + 30_000,
}

/** Every call records its path, so a test can assert what was asked as well as what printed. */
function context(
  answer: unknown = {},
  viewer: Viewer = VIEWER,
): ConsoleContext & { paths: string[] } {
  const paths: string[] = []
  return {
    viewer,
    timezone: "America/Los_Angeles",
    paths,
    read: vi.fn(async (path: string) => {
      paths.push(path)
      return answer
    }) as ConsoleContext["read"],
  }
}

/** The transcript as one string. What the reader sees is what these tests assert on. */
function text(lines: { text: string }[]): string {
  return lines.map((line) => line.text).join("\n")
}

const RECAP = {
  since: "2026-01-01T00:00:00.000Z",
  until: "2026-12-31T23:59:59.999Z",
  summary: {
    me: { sessions: 122, checkpoints: 814, tokens: 99_739_610 },
    repoCount: 45,
    activeDays: 93,
  },
  agents: {
    claude: {
      agentId: "claude",
      agentLabel: "Claude Code",
      me: { sessions: 95, checkpoints: 520 },
    },
    codex: { agentId: "codex", agentLabel: "Codex", me: { sessions: 24, checkpoints: 280 } },
    quiet: { agentId: "quiet", agentLabel: "Never showed up", me: null },
  },
  daily: [],
  updated_at: "2026-11-26T00:00:00.000Z",
}

describe("columns", () => {
  it("lines cells up without padding the last one into trailing space", () => {
    const rows = columns([
      ["a", "one"],
      ["bbbb", "two"],
    ])
    expect(rows).toEqual(["a     one", "bbbb  two"])
  })

  it("right-aligns a number column even when it is the last one", () => {
    expect(
      columns(
        [
          ["x", "7"],
          ["x", "1234"],
        ],
        ["l", "r"],
      ),
    ).toEqual(["x     7", "x  1234"])
  })
})

describe("parseArgs", () => {
  it("reads a flag written either way, and a bare flag as present", () => {
    const args = parseArgs(["--limit", "20", "--since=2026-01-01", "--json"])
    expect(args.flags.get("limit")).toBe("20")
    expect(args.flags.get("since")).toBe("2026-01-01")
    expect(args.flags.get("json")).toBe(true)
  })
})

describe("the command pane", () => {
  it("says what it is when asked for help, including that it is not a shell", async () => {
    const outcome = await runCommand("help", context())
    expect(text(outcome.lines)).toContain("entire recap")
    expect(text(outcome.lines)).toContain("entire trail list")
    expect(text(outcome.lines)).toMatch(/not a shell/i)
  })

  it("answers anything that is not a command the way a shell does", async () => {
    const outcome = await runCommand("ls -la", context())
    expect(text(outcome.lines)).toBe("ls: command not found")
  })

  it("refuses an entire command it does not serve, and says where the rest lives", async () => {
    const ctx = context()
    const outcome = await runCommand("entire checkpoint list", ctx)
    expect(text(outcome.lines)).toContain("no such command here: checkpoint list")
    expect(text(outcome.lines)).toMatch(/needs a machine/i)
    // The point of the allowlist: a command that is not served never becomes a request.
    expect(ctx.paths).toEqual([])
  })

  it("runs nothing for an empty line", async () => {
    expect(await runCommand("   ", context())).toEqual({ lines: [] })
  })

  it("matches the longest command name, so `session list` is not read as `session`", async () => {
    const ctx = context({ sessions: [] })
    await runCommand("entire session list --limit 3", ctx)
    expect(ctx.paths).toEqual(["/api/sessions?limit=3"])
  })
})

describe("entire auth status", () => {
  it("names the account and how long the sign-in has left", async () => {
    const printed = text((await runCommand("entire auth status", context())).lines)
    expect(printed).toContain("@ada")
    expect(printed).toContain("signed in with Entire")
    expect(printed).toContain("in 3h 12m")
  })

  it("says a pasted token cannot be extended, because it has no refresh token", async () => {
    const ctx = context({}, { ...VIEWER, source: "paste" })
    const printed = text((await runCommand("entire auth status", ctx)).lines)
    expect(printed).toContain("pasted from `entire auth token`")
    expect(printed).toContain("no refresh token to extend it")
  })

  it("says whose year is on screen when the deck is reading with its own token", async () => {
    const ctx = context({}, { handle: "lizzie", signInAvailable: false, mode: "owner" })
    const printed = text((await runCommand("entire auth status", ctx)).lines)
    expect(printed).toContain("ENTIRE_TOKEN")
    expect(printed).toContain("rather than yours")
  })

  it("has nothing to sign out of in owner mode, so it does not navigate", async () => {
    const ctx = context({}, { handle: "lizzie", signInAvailable: false, mode: "owner" })
    const outcome = await runCommand("entire auth logout", ctx)
    expect(outcome.effect?.navigate).toBeUndefined()
  })

  it("hands the sign-out to the Worker for a visitor who did sign in", async () => {
    const outcome = await runCommand("entire auth logout", context())
    expect(outcome.effect?.navigate).toBe("/auth/logout")
  })
})

describe("entire recap", () => {
  it("reads the covered year when no window is given", async () => {
    const ctx = context(RECAP)
    await runCommand("entire recap", ctx)
    expect(ctx.paths[0]).toContain("since=2026-01-01T00%3A00%3A00.000Z")
    expect(ctx.paths[0]).toContain("until=2026-12-31T23%3A59%3A59.999Z")
  })

  it("prints the figures in full rather than rounded, which is the cards' job", async () => {
    const printed = text((await runCommand("entire recap", context(RECAP))).lines)
    expect(printed).toContain("99,739,610")
    expect(printed).not.toContain("99.7M")
  })

  it("ranks the agents by checkpoints and drops one that recorded nothing", async () => {
    const printed = text((await runCommand("entire recap", context(RECAP))).lines)
    expect(printed.indexOf("Claude Code")).toBeLessThan(printed.indexOf("Codex"))
    expect(printed).not.toContain("Never showed up")
  })

  it("takes a window when it is given one, and canonicalises it", async () => {
    const ctx = context(RECAP)
    await runCommand("entire recap --since 2026-03-01 --until 2026-03-31", ctx)
    expect(ctx.paths[0]).toContain("since=2026-03-01T00%3A00%3A00.000Z")
  })

  it("falls back to the year when the window will not parse", async () => {
    const ctx = context(RECAP)
    await runCommand("entire recap --since yesterday", ctx)
    expect(ctx.paths[0]).toContain("since=2026-01-01")
  })
})

describe("entire activity", () => {
  const ACTIVITY = {
    stats: { continuity_hours: 2.4 },
    hourly_contributions: [
      { date: "2026-06-01", hour: 9, agent: "claude", value: 10 },
      { date: "2026-06-02", hour: 9, agent: "codex", value: 30 },
      { date: "2026-06-03", hour: 22, agent: "claude", value: 20 },
    ],
  }

  it("aggregates the hour rows and prints the busiest hours in clock order", async () => {
    const printed = text((await runCommand("entire activity", context(ACTIVITY))).lines)
    expect(printed).toContain("09:00")
    expect(printed).toContain("22:00")
    expect(printed.indexOf("09:00")).toBeLessThan(printed.indexOf("22:00"))
    // 10 + 30 for the nine o'clock hour, across two agents and two days.
    expect(printed).toMatch(/09:00.*40/s)
  })

  it("reads in the zone the hour cards use", async () => {
    const ctx = context(ACTIVITY)
    await runCommand("entire activity", ctx)
    expect(ctx.paths[0]).toContain("timezone=America%2FLos_Angeles")
    expect(printedTimeframe(ctx.paths[0]!)).toBe("last-6-months")
  })

  it("refuses a timeframe the API would answer 422 for, without asking it", async () => {
    const ctx = context(ACTIVITY)
    const outcome = await runCommand("entire activity --timeframe last-year", ctx)
    expect(text(outcome.lines)).toContain("No such timeframe: last-year")
    expect(ctx.paths).toEqual([])
  })

  it("says so when the window came back with no hours rather than drawing an empty chart", async () => {
    const ctx = context({ stats: { continuity_hours: 0 }, hourly_contributions: [] })
    expect(text((await runCommand("entire activity", ctx)).lines)).toContain("No hour rows")
  })
})

function printedTimeframe(path: string): string {
  return new URL(path, "https://deck.example").searchParams.get("timeframe") ?? ""
}

describe("entire session list", () => {
  const SESSIONS = {
    sessions: [
      {
        sessionId: "01a1efde-c42a-7172",
        displayName: "Hunger Games Brain Demo",
        customName: null,
        agent: "Codex",
        startedAt: "2026-11-18T18:25:48.000Z",
        checkpointCount: 1,
        prompt: "use updated docs at docs.entire.io and begin work on a demo",
        repo_full_name: "elizabethsiegle/demos3idkman",
      },
    ],
  }

  it("prints the session, the agent and the count", async () => {
    const printed = text((await runCommand("entire session list", context(SESSIONS))).lines)
    expect(printed).toContain("2026-11-18")
    expect(printed).toContain("Codex")
    expect(printed).toContain("Hunger Games Brain Demo")
  })

  it("never prints the prompt or the repository, and says that it did not", async () => {
    const printed = text((await runCommand("entire session list", context(SESSIONS))).lines)
    expect(printed).not.toContain("docs.entire.io")
    expect(printed).not.toContain("demos3idkman")
    expect(printed).toMatch(/Neither is printed/)
  })

  it("says so for an account with nothing in the window", async () => {
    const printed = text((await runCommand("entire session list", context({ sessions: [] }))).lines)
    expect(printed).toContain("No sessions")
  })
})

describe("entire trail list", () => {
  const TRAILS = {
    items: [
      {
        id: "01M7SAR642WN6T0Y6T6C0E2Y93",
        number: 24799,
        title: "Review blog: Track Neon sessions",
        phase: "complete",
        project: { reference: { forge: "gh", project: "entirehq" } },
      },
    ],
  }

  it("prints the phase, the number and the project each trail belongs to", async () => {
    const printed = text((await runCommand("entire trail list", context(TRAILS))).lines)
    expect(printed).toContain("complete")
    expect(printed).toContain("#24799")
    expect(printed).toContain("gh/entirehq")
  })

  it("warns when a region did not answer, because the list is then short by an unknown amount", async () => {
    const ctx = context({ ...TRAILS, partial: ["eu"] })
    const printed = text((await runCommand("entire trail list", ctx)).lines)
    expect(printed).toContain("Incomplete: eu")
  })

  it("does not warn when the response carries no partial key at all", async () => {
    const printed = text((await runCommand("entire trail list", context(TRAILS))).lines)
    expect(printed).not.toContain("Incomplete")
  })
})

describe("when a read fails", () => {
  function failing(error: unknown): ConsoleContext {
    return {
      viewer: VIEWER,
      timezone: "UTC",
      read: vi.fn(async () => {
        throw error
      }) as ConsoleContext["read"],
    }
  }

  it("prints the Worker's own words for the reader", async () => {
    const error = new ApiError("x", 401, "That sign-in has expired. Sign in again.")
    const outcome = await runCommand("entire recap", failing(error))
    expect(outcome.lines[0]!.kind).toBe("error")
    expect(outcome.lines[0]!.text).toContain("That sign-in has expired")
  })

  it("does not show a reader a raw network failure", async () => {
    const outcome = await runCommand("entire recap", failing(new TypeError("fetch failed")))
    expect(text(outcome.lines)).toBe("That read did not come back.")
  })
})
