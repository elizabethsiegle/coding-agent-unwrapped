/**
 * Agent identity: the display name and the colour each one is drawn in.
 *
 * Ported from the monorepo's `lib/agents`, minus the logo artwork, which is Entire's and does
 * not travel. The colour classes are defined in styles.css and set `--agent`, which is what
 * the agents card paints its bars with.
 */

export interface AgentConfig {
  id: string
  label: string
  colorClass: string
}

const AGENTS: Record<string, AgentConfig> = {
  claude: { id: "claude", label: "Claude Code", colorClass: "agent-claude" },
  codex: { id: "codex", label: "Codex", colorClass: "agent-codex" },
  gemini: { id: "gemini", label: "Gemini", colorClass: "agent-gemini" },
  amp: { id: "amp", label: "Amp", colorClass: "agent-amp" },
  opencode: { id: "opencode", label: "OpenCode", colorClass: "agent-opencode" },
  copilot: { id: "copilot", label: "Copilot", colorClass: "agent-copilot" },
  cursor: { id: "cursor", label: "Cursor", colorClass: "agent-cursor" },
  pi: { id: "pi", label: "Pi", colorClass: "agent-pi" },
  droid: { id: "droid", label: "Factory", colorClass: "agent-droid" },
  kiro: { id: "kiro", label: "Kiro", colorClass: "agent-kiro" },
  goose: { id: "goose", label: "Goose", colorClass: "agent-goose" },
  antigravity: { id: "antigravity", label: "Antigravity", colorClass: "agent-antigravity" },
  unknown: { id: "unknown", label: "Unknown", colorClass: "agent-unknown" },
}

/** Strip anything that is not a plain identifier character, then lower-case it. */
function cleanAgentName(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .trim()
    .toLowerCase()
}

/**
 * Resolve an agent id to its display config. An id this build has never heard of is shown
 * under its own cleaned name rather than silently relabelled "Unknown", which would merge two
 * different agents into one row on the chart.
 */
export function getAgent(id: string | null | undefined): AgentConfig {
  if (!id) return AGENTS.unknown!
  const known = AGENTS[id]
  if (known) return known

  const name = cleanAgentName(id)
  const normalized = AGENTS[name]
  if (normalized) return normalized
  if (!name) return AGENTS.unknown!

  return { id: name, label: name, colorClass: "agent-unknown" }
}
