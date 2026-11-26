/**
 * The command pane's interpreter.
 *
 * The deck reads four endpoints through the Worker, wearing the visitor's own credential. This
 * turns those same four reads into something you type, because a year of agent work is CLI work
 * and reading it back through a terminal is closer to how it was made than ten cards are.
 *
 * It is not a shell and does not pretend to be one. There is no process here, no filesystem and
 * nothing that writes: a command either maps onto one of the Worker's allowlisted GETs or it is
 * refused, in those words. That boundary is deliberate and it is the server's, not this file's.
 * Nothing typed here can reach a path `ROUTES` in worker/index.ts does not already serve to the
 * cards, so the worst a visitor can do with this pane is read their own year twice.
 *
 * Everything below is pure apart from the injected `read`, which is the whole reason it is
 * injected: the formatting is where this can be wrong, and formatting is what the tests check.
 */

import type { ActivityResponse, ProjectTrailsResponse, RecapResponse } from "@/data/apiTypes"
import type { Viewer } from "@/data/session"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"
import { ApiError } from "@/lib/api/client"

export type LineKind = "command" | "output" | "dim" | "ok" | "error"

export interface ConsoleLine {
  kind: LineKind
  text: string
}

/** What a command asks the pane to do besides print. Neither is expressible as a line. */
export interface ConsoleEffect {
  clear?: true
  /** A same-origin path to send the browser to. Only `entire auth logout` uses it. */
  navigate?: string
}

export interface CommandOutcome {
  lines: ConsoleLine[]
  effect?: ConsoleEffect
}

/** A read of one of the Worker's allowlisted paths. Injected so the formatting can be tested. */
export type Reader = <T>(path: string) => Promise<T>

export interface ConsoleContext {
  viewer: Viewer
  /** The resolved IANA zone, the same one the hour cards print, so the two cannot disagree. */
  timezone: string
  read: Reader
}

/* ── Lines ─────────────────────────────────────────────────────────────────── */

const out = (text: string): ConsoleLine => ({ kind: "output", text })
const dim = (text: string): ConsoleLine => ({ kind: "dim", text })
const ok = (text: string): ConsoleLine => ({ kind: "ok", text })
const bad = (text: string): ConsoleLine => ({ kind: "error", text })

/**
 * Columns, padded to the widest cell. The pane is monospaced, so this is the whole of its
 * layout engine: a table that lines up is the difference between output and a paragraph.
 *
 * A left-aligned last column is not padded: trailing spaces on a title put a scrollbar under
 * output that fits. A right-aligned one still is, because padStart puts the spaces in front,
 * and skipping it would quietly left-align every table whose numbers are its final column,
 * which is most of them here.
 */
export function columns(rows: string[][], align: Array<"l" | "r"> = []): string[] {
  if (rows.length === 0) return []
  const width = Math.max(...rows.map((row) => row.length))
  const widths: number[] = []
  for (let c = 0; c < width; c++) {
    widths[c] = Math.max(...rows.map((row) => (row[c] ?? "").length))
  }
  return rows.map((row) =>
    row
      .map((cell, c) => {
        if (align[c] === "r") return cell.padStart(widths[c]!)
        if (c === row.length - 1) return cell
        return cell.padEnd(widths[c]!)
      })
      .join("  ")
      .trimEnd(),
  )
}

/** Grouped, in full. A terminal prints the number; "99.7M" is a card's job, not this pane's. */
function count(value: number): string {
  return value.toLocaleString("en-US")
}

/* ── Parsing ───────────────────────────────────────────────────────────────── */

export interface ParsedArgs {
  /** Everything that was not a flag, after the command name was taken off the front. */
  rest: string[]
  flags: Map<string, string | true>
}

/** `--limit 20`, `--limit=20` and a bare `--json` all land in the same map. */
export function parseArgs(tokens: string[]): ParsedArgs {
  const rest: string[] = []
  const flags = new Map<string, string | true>()
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!
    if (!token.startsWith("--")) {
      rest.push(token)
      continue
    }
    const body = token.slice(2)
    const eq = body.indexOf("=")
    if (eq !== -1) {
      flags.set(body.slice(0, eq), body.slice(eq + 1))
      continue
    }
    const next = tokens[i + 1]
    if (next !== undefined && !next.startsWith("--")) {
      flags.set(body, next)
      i++
    } else {
      flags.set(body, true)
    }
  }
  return { rest, flags }
}

function flagNumber(args: ParsedArgs, name: string, fallback: number, max: number): number {
  const raw = args.flags.get(name)
  if (typeof raw !== "string") return fallback
  const value = Number(raw)
  if (!Number.isFinite(value) || value <= 0) return fallback
  return Math.min(Math.floor(value), max)
}

/* ── The commands ──────────────────────────────────────────────────────────── */

interface Command {
  /** What is typed. Matched longest-first, so `entire session list` beats `entire session`. */
  name: string
  usage: string
  blurb: string
  run: (args: ParsedArgs, ctx: ConsoleContext) => Promise<CommandOutcome>
}

const YEAR_SINCE = `${UNWRAPPED_YEAR}-01-01T00:00:00.000Z`
const YEAR_UNTIL = `${UNWRAPPED_YEAR}-12-31T23:59:59.999Z`

/** The timeframes the API declares. Anything else is a 422 upstream, so it is caught here. */
const TIMEFRAMES = ["last-month", "last-3-months", "last-6-months"]

const COMMANDS: Command[] = [
  {
    name: "entire auth status",
    usage: "entire auth status",
    blurb: "who this deck is reading as, and how it came by the credential",
    run: async (_args, ctx) => authStatus(ctx),
  },
  {
    name: "entire auth logout",
    usage: "entire auth logout",
    blurb: "drop the session and go back to the front door",
    run: async (_args, ctx) => ({
      lines: [
        ctx.viewer.mode === "owner"
          ? dim("Nothing to sign out of: this deck is reading with its own token.")
          : ok("Dropping the session..."),
      ],
      effect: ctx.viewer.mode === "owner" ? undefined : { navigate: "/auth/logout" },
    }),
  },
  {
    name: "entire recap",
    usage: "entire recap [--since <iso>] [--until <iso>]",
    blurb: `the ${UNWRAPPED_YEAR} totals, and the split by agent`,
    run: recap,
  },
  {
    name: "entire activity",
    usage: `entire activity [--timeframe ${TIMEFRAMES.join("|")}]`,
    blurb: "the hours of the day you actually keep",
    run: activity,
  },
  {
    name: "entire session list",
    usage: "entire session list [--limit <n>]",
    blurb: "recent sessions, newest first",
    run: sessionList,
  },
  {
    name: "entire trail list",
    usage: "entire trail list [--limit <n>]",
    blurb: "trails across the projects you can see",
    run: trailList,
  },
  {
    name: "help",
    usage: "help",
    blurb: "this list",
    run: async () => help(),
  },
  {
    name: "clear",
    usage: "clear",
    blurb: "empty the transcript",
    run: async () => ({ lines: [], effect: { clear: true } }),
  },
]

/** Longest name first, so a prefix never swallows the command that extends it. */
const MATCH_ORDER = [...COMMANDS].sort((a, b) => b.name.length - a.name.length)

/** Offered to Tab completion and printed by `help`, in the order written above. */
export const COMMAND_NAMES: string[] = COMMANDS.map((c) => c.name)

function help(): CommandOutcome {
  return {
    lines: [
      out("The same four reads the cards make, with your credential, as commands."),
      ...columns(COMMANDS.map((c) => [`  ${c.usage}`, c.blurb])).map(out),
      dim("Not a shell. Nothing here writes, and nothing reaches a path the deck cannot."),
    ],
  }
}

async function authStatus(ctx: ConsoleContext): Promise<CommandOutcome> {
  const { viewer } = ctx
  if (!viewer.handle) {
    return { lines: [bad("Not signed in.")] }
  }

  const rows: string[][] = [["  handle", `@${viewer.handle}`]]
  if (viewer.mode === "owner") {
    rows.push([
      "  credential",
      `this deck's own ENTIRE_TOKEN, so these are @${viewer.handle}'s figures rather than yours`,
    ])
  } else if (viewer.source === "paste") {
    rows.push(["  credential", "a token pasted from `entire auth token`, held server-side"])
  } else {
    rows.push(["  credential", "signed in with Entire, held server-side"])
  }

  if (typeof viewer.expiresAt === "number") {
    rows.push(["  expires", expiryPhrase(viewer.expiresAt, viewer.source)])
  }
  rows.push(["  reads", "/me/recap  /me/activity  /me/sessions  /me/project-trails"])
  rows.push(["  timezone", ctx.timezone])

  return { lines: columns(rows).map(out) }
}

/** "in 3h 12m", and what happens when it runs out, which differs by how it arrived. */
function expiryPhrase(expiresAt: number, source: Viewer["source"]): string {
  const remaining = expiresAt - Date.now()
  if (remaining <= 0) {
    return source === "paste" ? "expired: run the command again" : "expired: sign in again"
  }
  const minutes = Math.floor(remaining / 60_000)
  const span = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`
  // An OAuth session renews itself from its refresh token; a pasted one simply stops.
  const after = source === "paste" ? ", and there is no refresh token to extend it" : ""
  return `in ${span}${after}`
}

async function recap(args: ParsedArgs, ctx: ConsoleContext): Promise<CommandOutcome> {
  const since = isoOrNull(args.flags.get("since")) ?? YEAR_SINCE
  const until = isoOrNull(args.flags.get("until")) ?? YEAR_UNTIL
  const path = `/api/recap?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`
  const data = await ctx.read<RecapResponse>(path)

  const me = data.summary.me
  const lines: ConsoleLine[] = [
    dim(`  ${since.slice(0, 10)} .. ${until.slice(0, 10)}`),
    ...columns(
      [
        ["  sessions", count(me.sessions)],
        ["  checkpoints", count(me.checkpoints)],
        ["  tokens", count(me.tokens)],
        ["  repositories", count(data.summary.repoCount)],
        ["  active days", count(data.summary.activeDays)],
      ],
      ["l", "r"],
    ).map(out),
  ]

  const agents = Object.values(data.agents ?? {}).filter(
    (agent): agent is NonNullable<typeof agent> => Boolean(agent?.me),
  )
  if (agents.length > 0) {
    agents.sort((a, b) => (b.me?.checkpoints ?? 0) - (a.me?.checkpoints ?? 0))
    lines.push(out(""))
    lines.push(
      ...columns(
        [
          ["  agent", "sessions", "checkpoints"],
          ...agents.map((agent) => [
            `  ${agent.agentLabel}`,
            count(agent.me?.sessions ?? 0),
            count(agent.me?.checkpoints ?? 0),
          ]),
        ],
        ["l", "r", "r"],
      ).map(out),
    )
  }

  // Said out loud because it is the one window rule that costs people real numbers: every
  // `timeframe` preset stops at six months, and only recap honours a year.
  lines.push(dim("  /me/recap is the only read here that honours a window wider than 6 months."))
  return { lines }
}

async function activity(args: ParsedArgs, ctx: ConsoleContext): Promise<CommandOutcome> {
  const asked = args.flags.get("timeframe")
  if (typeof asked === "string" && !TIMEFRAMES.includes(asked)) {
    return {
      lines: [bad(`No such timeframe: ${asked}. The API declares ${TIMEFRAMES.join(", ")}.`)],
    }
  }
  const timeframe = typeof asked === "string" ? asked : "last-6-months"
  const path = `/api/activity?timeframe=${timeframe}&timezone=${encodeURIComponent(ctx.timezone)}`
  const data = await ctx.read<ActivityResponse>(path)

  const rows = data.hourly_contributions ?? []
  if (rows.length === 0) {
    return { lines: [dim("  No hour rows came back for that window.")] }
  }

  const byHour = new Array<number>(24).fill(0)
  for (const row of rows) {
    if (row.hour >= 0 && row.hour < 24) byHour[row.hour]! += row.value
  }
  const peak = Math.max(...byHour)
  const dates = rows.map((row) => row.date).sort()

  const ranked = byHour
    .map((value, hour) => ({ hour, value }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)
    .sort((a, b) => a.hour - b.hour)

  return {
    lines: [
      ...columns([
        [
          "  timeframe",
          `${timeframe}  (${dates[0]!.slice(0, 10)} .. ${dates.at(-1)!.slice(0, 10)})`,
        ],
        ["  timezone", ctx.timezone],
        ["  median stretch", `${data.stats.continuity_hours} h unbroken`],
      ]).map(out),
      out(""),
      ...columns(
        ranked.map((entry) => [
          `  ${String(entry.hour).padStart(2, "0")}:00`,
          // Twenty-four blocks at the peak: wide enough to read a shape, narrow enough that a
          // phone does not wrap the row and turn the chart into prose.
          "█".repeat(Math.max(1, Math.round((entry.value / peak) * 24))),
          count(entry.value),
        ]),
        ["r", "l", "r"],
      ).map(out),
      dim("  Busiest eight hours of the day, counted in your zone."),
    ],
  }
}

interface SessionRow {
  sessionId: string
  displayName: string | null
  customName: string | null
  agent: string | null
  startedAt: string
  checkpointCount: number
}

async function sessionList(args: ParsedArgs, ctx: ConsoleContext): Promise<CommandOutcome> {
  const limit = flagNumber(args, "limit", 10, 50)
  // The Worker caps this itself; asking for what will be printed keeps the response small.
  const data = await ctx.read<{ sessions?: SessionRow[] }>(`/api/sessions?limit=${limit}`)
  const sessions = (data.sessions ?? []).slice(0, limit)
  if (sessions.length === 0) {
    return { lines: [dim("  No sessions in the window this endpoint covers.")] }
  }

  return {
    lines: [
      ...columns(
        [
          ["  started", "agent", "ckpts", "session"],
          ...sessions.map((row) => [
            `  ${row.startedAt.slice(0, 10)}`,
            row.agent ?? "unknown",
            count(row.checkpointCount),
            row.customName ?? row.displayName ?? row.sessionId.slice(0, 8),
          ]),
        ],
        ["l", "l", "r", "l"],
      ).map(out),
      // Worth saying, because the response is richer than the pane: somebody screenshotting
      // this should know what was left out rather than assume the endpoint is this narrow.
      dim("  This response also carries prompt text and repository names. Neither is printed."),
    ],
  }
}

async function trailList(args: ParsedArgs, ctx: ConsoleContext): Promise<CommandOutcome> {
  const limit = flagNumber(args, "limit", 10, 50)
  const data = await ctx.read<ProjectTrailsResponse>(`/api/trails?per_page=${limit}`)
  const items = (data.items ?? []).slice(0, limit)
  if (items.length === 0) {
    return { lines: [dim("  No trails on the projects this account can see.")] }
  }

  const lines = columns(
    [
      ["  phase", "trail", "project", "title"],
      ...items.map((item) => [
        `  ${item.phase}`,
        `#${item.number}`,
        `${item.project.reference.forge}/${item.project.reference.project}`,
        item.title,
      ]),
    ],
    ["l", "r", "l", "l"],
  ).map(out)

  // A non-empty `partial` means a region's page did not answer, so the list is short by an
  // unknown amount. Printing the rows without saying so is the one way this can mislead.
  const partial = data.partial ?? []
  if (partial.length > 0) {
    lines.push(bad(`  Incomplete: ${partial.join(", ")} did not answer, so rows are missing.`))
  }
  return { lines }
}

/* ── The entry point ───────────────────────────────────────────────────────── */

/** The deck's own commands, named here so refusing one can say where it does work. */
const REAL_CLI_HINT =
  "Only the deck's four reads run here. Everything else the CLI does needs a machine."

export async function runCommand(input: string, ctx: ConsoleContext): Promise<CommandOutcome> {
  const line = input.trim().replace(/\s+/g, " ")
  if (!line) return { lines: [] }

  const match = MATCH_ORDER.find(
    (command) => line === command.name || line.startsWith(`${command.name} `),
  )

  if (!match) {
    if (line === "entire" || line.startsWith("entire ")) {
      return {
        lines: [
          bad(`entire: no such command here: ${line.slice("entire ".length) || "(nothing)"}`),
          dim(`  ${REAL_CLI_HINT} Type help for the list.`),
        ],
      }
    }
    return { lines: [bad(`${line.split(" ")[0]}: command not found`)] }
  }

  const args = parseArgs(line.slice(match.name.length).trim().split(" ").filter(Boolean))

  try {
    return await match.run(args, ctx)
  } catch (error) {
    return { lines: [bad(readFailure(error))] }
  }
}

/**
 * What a failed read says. The Worker writes a `detail` for a reader, so that is preferred;
 * a 401 is this deck asking for a sign-in rather than anything being broken.
 */
function readFailure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return error.detail ?? "That sign-in has expired. Sign in again to keep reading."
    }
    return error.detail ?? `Entire answered ${error.status}.`
  }
  return "That read did not come back."
}

function isoOrNull(value: string | true | undefined): string | null {
  if (typeof value !== "string") return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}
