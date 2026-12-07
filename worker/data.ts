import type { Session } from "./auth"

export class SessionExpired extends Error {}

const reply = (body: unknown, status: number) =>
  Response.json(body, { status, headers: { "cache-control": "private, no-store" } })

export function calendarWindow(params: URLSearchParams) {
  if (params.size !== 2 || !params.has("since") || !params.has("until")) return false
  const since = new Date(params.get("since")!)
  const until = new Date(params.get("until")!)
  if (!Number.isFinite(+since) || !Number.isFinite(+until)) return false
  const start = since.toISOString()
  if (start === "2026-01-01T00:00:00.000Z" && until.toISOString() === "2027-01-01T00:00:00.000Z")
    return true
  return (
    since.getUTCFullYear() === 2026 &&
    since.getUTCDate() === 1 &&
    start.endsWith("T00:00:00.000Z") &&
    +until === Date.UTC(2026, since.getUTCMonth() + 1, 1)
  )
}

const TIMEFRAMES = ["last-month", "last-3-months", "last-6-months"]

export function activityQuery(params: URLSearchParams) {
  const keys = [...params.keys()]
  if (
    new Set(keys).size !== keys.length ||
    !keys.every((key) => ["timeframe", "timezone", "limit"].includes(key)) ||
    !TIMEFRAMES.includes(params.get("timeframe") ?? "")
  )
    return false
  const timezone = params.get("timezone")
  if (!timezone) return false
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone })
  } catch {
    return false
  }
  const limit = params.get("limit")
  return limit === null || (/^\d{1,4}$/.test(limit) && +limit >= 1 && +limit <= 2000)
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid object")
  return value as Record<string, unknown>
}
function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("Invalid string")
  return value
}
function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
    throw new Error("Invalid count")
  return value
}
function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid list")
  return value
}
function instant(value: unknown): number {
  const raw = text(value)
  const ms = Date.parse(raw)
  if (
    !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z)?$/.test(raw) ||
    !Number.isFinite(ms) ||
    new Date(ms).toISOString().slice(0, 10) !== raw.slice(0, 10)
  )
    throw new Error("Invalid date")
  return ms
}

function projectRecap(value: unknown, since: string, until: string) {
  const data = record(value)
  const start = instant(data.since),
    end = instant(data.until)
  if (start !== Date.parse(since) || end !== Date.parse(until)) throw new Error("Wrong window")
  instant(data.updated_at)
  const summary = record(data.summary),
    me = record(summary.me)
  return {
    since: text(data.since),
    until: text(data.until),
    updated_at: text(data.updated_at),
    summary: {
      me: {
        sessions: count(me.sessions),
        checkpoints: count(me.checkpoints),
        tokens: count(me.tokens),
      },
      repoCount: count(summary.repoCount),
      activeDays: count(summary.activeDays),
    },
    agents:
      data.agents === null
        ? null
        : Object.fromEntries(
            Object.entries(record(data.agents)).map(([key, value]) => {
              if (value === null) return [key, null]
              const agent = record(value),
                me = agent.me === null ? null : record(agent.me)
              return [
                key,
                {
                  agentId: text(agent.agentId),
                  agentLabel: text(agent.agentLabel),
                  me: me && {
                    checkpoints: count(me.checkpoints),
                    ...(me.sessions === undefined ? {} : { sessions: count(me.sessions) }),
                    ...(me.skills === undefined
                      ? {}
                      : {
                          skills: list(me.skills).map((value) => {
                            const skill = record(value)
                            return { skill: text(skill.skill), count: count(skill.count) }
                          }),
                        }),
                  },
                },
              ]
            }),
          ),
    daily: list(data.daily).map((value) => {
      const day = record(value),
        date = text(day.date),
        ms = instant(date)
      if (date.length !== 10 || ms < start || ms >= end) throw new Error("Invalid day")
      return { date, count: count(day.count) }
    }),
  }
}

function projectActivity(value: unknown) {
  const data = record(value)
  const continuity = count(record(data.stats).continuity_hours)
  return {
    stats: { continuity_hours: continuity },
    hourly_contributions: list(data.hourly_contributions).map((value) => {
      const row = record(value),
        date = text(row.date),
        hour = row.hour,
        amount = count(row.value)
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        new Date(instant(date)).toISOString().slice(0, 10) !== date ||
        typeof hour !== "number" ||
        !Number.isInteger(hour) ||
        hour < 0 ||
        hour > 23 ||
        !Number.isInteger(amount)
      )
        throw new Error("Invalid hourly row")
      return { date, hour, agent: text(row.agent), value: amount }
    }),
  }
}

function recapRoute(params: URLSearchParams) {
  const since = new Date(params.get("since")!).toISOString()
  const until = new Date(params.get("until")!).toISOString()
  return {
    name: "recap",
    query: new URLSearchParams({ since, until }),
    project: (body: unknown) => projectRecap(body, since, until),
  }
}

function activityRoute(params: URLSearchParams) {
  const limit = params.get("limit")
  return {
    name: "activity",
    query: new URLSearchParams({
      timeframe: params.get("timeframe")!,
      timezone: params.get("timezone")!,
      ...(limit === null ? {} : { limit: String(Number(limit)) }),
    }),
    project: projectActivity,
  }
}

export async function readData(
  path: "/api/recap" | "/api/activity",
  params: URLSearchParams,
  session: Session,
): Promise<Response> {
  const { name, query, project } =
    path === "/api/recap" ? recapRoute(params) : activityRoute(params)
  return readUpstream(session, name, query, project)
}

export async function readUpstream(
  session: Session,
  name: string,
  query: URLSearchParams,
  project: (body: unknown) => unknown | Promise<unknown>,
): Promise<Response> {
  if (Date.now() >= session.expiresAt) throw new SessionExpired()
  const upstream = await fetch(`${session.apiBase}/api/v1/me/${name}?${query}`, {
    redirect: "manual",
    signal: AbortSignal.timeout(4000),
    headers: { authorization: `Bearer ${session.accessToken}`, accept: "application/json" },
  })
  if (Date.now() >= session.expiresAt) throw new SessionExpired()
  if (upstream.status >= 300 && upstream.status < 400) return reply({ error: "unavailable" }, 502)
  if (!upstream.ok)
    return reply(
      {
        error: "upstream_error",
        status: upstream.status,
        detail:
          upstream.status === 401 || upstream.status === 403
            ? "Entire refused that read. Try signing in again."
            : "Upstream read failed.",
      },
      upstream.status,
    )
  const body = await upstream.json()
  return reply(await project(body), 200)
}
