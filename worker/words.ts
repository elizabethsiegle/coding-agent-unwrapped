import type { WordAnalysis } from "../src/data/wordAnalysis"
import { UNWRAPPED_YEAR } from "../src/data/unwrappedYear"
import type { Session } from "./auth"
import { readUpstream, SessionExpired } from "./data"
import { fingerprint } from "./fingerprint"
import { analyzeWords, sessionExcerpts, workersAiInfer } from "./wordAnalysis"

const reply = (body: unknown) =>
  Response.json(body, { status: 200, headers: { "cache-control": "private, no-store" } })

const ANALYSIS_TTL_SECONDS = 86400
const FALLBACK_TTL_SECONDS = 300

export async function readWords(
  session: Session,
  sessions: KVNamespace,
  ai?: Ai,
): Promise<Response> {
  const expire = () => {
    if (Date.now() >= session.expiresAt) throw new SessionExpired()
  }
  expire()
  const key =
    session.wordsIdentity &&
    `words:v1:${UNWRAPPED_YEAR}:${await fingerprint(session.wordsIdentity)}`
  const cached = key ? await sessions.get<WordAnalysis>(key, "json") : null
  expire()
  if (cached) return reply(cached)
  const query = new URLSearchParams({
    timeframe: "last-6-months",
    limit: "1000",
    since: `${UNWRAPPED_YEAR}-01-01T00:00:00Z`,
    until: `${UNWRAPPED_YEAR}-12-31T23:59:59Z`,
  })
  return readUpstream(session, "sessions", query, async (body) => {
    const rows = (body as { sessions?: unknown } | null)?.sessions
    const result = await analyzeWords(sessionExcerpts(rows, UNWRAPPED_YEAR), workersAiInfer(ai))
    expire()
    if (key) {
      const fallback = !result.model && result.words.length > 0
      const expirationTtl = fallback ? FALLBACK_TTL_SECONDS : ANALYSIS_TTL_SECONDS
      await sessions.put(key, JSON.stringify(result), { expirationTtl })
    }
    return result
  })
}
