import { useCallback, useEffect, useRef, useState } from "react"

import { COMMAND_NAMES, runCommand, type ConsoleLine, type Reader } from "@/data/consoleCommands"
import type { Viewer } from "@/data/session"
import { request } from "@/lib/api/client"

/**
 * The command pane, docked under the deck.
 *
 * The deck reads four endpoints and lays them out as ten cards. This is the same four reads
 * with the cards taken off: a year of agent work was made at a prompt, and reading it back at
 * one is closer to how it happened than any amount of poster is.
 *
 * It docks rather than covering: the card behind stays readable, because the point of typing
 * `entire recap` next to the cover card is seeing the figure the card rounded. Nothing here is
 * modal, nothing traps focus, and Escape puts it away.
 *
 * What it can do is bounded in worker/index.ts, not here. Every command maps onto an
 * allowlisted GET the cards already make, so the pane cannot reach a path the deck cannot.
 */

const BANNER: ConsoleLine[] = [
  { kind: "dim", text: "Entire, through this deck's credential. Four reads, no shell." },
  { kind: "dim", text: "Type help. Tab completes, Up walks back through what you ran." },
]

/** How many commands back the arrow keys reach. Longer than anybody types in one sitting. */
const HISTORY_LIMIT = 50

interface Entry extends ConsoleLine {
  id: number
}

export function CommandConsole({
  viewer,
  timezone,
  open,
  onClose,
  reader,
}: {
  viewer: Viewer
  timezone: string
  open: boolean
  onClose: () => void
  /** Injected in tests. In the app it is the deck's one HTTP helper, same origin, same Worker. */
  reader?: Reader
}) {
  const [entries, setEntries] = useState<Entry[]>(() => BANNER.map((line, id) => ({ ...line, id })))
  const [input, setInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<string[]>([])
  // null is "at the live line", which is why this is not just an index into history.
  const [recalled, setRecalled] = useState<number | null>(null)

  const nextId = useRef(BANNER.length)
  const inputRef = useRef<HTMLInputElement>(null)
  const tailRef = useRef<HTMLDivElement>(null)

  const say = useCallback((lines: ConsoleLine[]) => {
    if (lines.length === 0) return
    setEntries((prev) => [...prev, ...lines.map((line) => ({ ...line, id: nextId.current++ }))])
  }, [])

  // Opening a terminal and then having to click it is the one thing a terminal must not do.
  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    try {
      tailRef.current?.scrollIntoView?.({ block: "nearest" })
    } catch {
      // A transcript that cannot scroll itself is still a readable transcript.
    }
  }, [entries])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const line = input.trim()
    if (!line || busy) return

    setInput("")
    setRecalled(null)
    setHistory((prev) => [line, ...prev.filter((h) => h !== line)].slice(0, HISTORY_LIMIT))
    say([{ kind: "command", text: line }])
    setBusy(true)

    const outcome = await runCommand(line, {
      viewer,
      timezone,
      read: reader ?? ((path) => request(path)),
    })

    if (outcome.effect?.clear) {
      nextId.current = 0
      setEntries([])
    }
    say(outcome.lines)
    setBusy(false)

    // Last, so the transcript has already said what is about to happen.
    if (outcome.effect?.navigate) window.location.assign(outcome.effect.navigate)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault()
      onClose()
      return
    }

    if (event.key === "Tab") {
      // One match completes, several print the field rather than cycling: cycling hides the
      // other candidates, and the whole value of Tab here is learning what exists.
      event.preventDefault()
      const typed = input.trim()
      if (!typed) return
      const matches = COMMAND_NAMES.filter((name) => name.startsWith(typed))
      if (matches.length === 1) setInput(matches[0]!)
      else if (matches.length > 1) say(matches.map((name) => ({ kind: "dim", text: `  ${name}` })))
      return
    }

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      if (history.length === 0) return
      event.preventDefault()
      const step = event.key === "ArrowUp" ? 1 : -1
      const next = (recalled ?? -1) + step
      if (next < 0) {
        setRecalled(null)
        setInput("")
        return
      }
      const clamped = Math.min(next, history.length - 1)
      setRecalled(clamped)
      setInput(history[clamped]!)
    }
  }

  if (!open) return null

  const prompt = viewer.handle ? `${viewer.handle} ~` : "~"

  return (
    <section
      id="uw-console"
      aria-label="Entire command pane"
      data-testid="command-console"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-console bg-console font-mono text-[0.78rem] leading-6 text-console"
    >
      {/* A short bar of the accent on the leading edge rather than a rule across the whole
          top: the pane is docked, not a banner, and the eye should catch the corner it opens
          from. Hand-placed, and deliberately not centred. */}
      <div aria-hidden className="absolute top-0 left-6 h-px w-14 bg-[var(--console-accent)]" />

      <header className="flex items-baseline justify-between gap-4 border-b border-console px-4 py-2">
        <span className="tracking-[0.18em] text-console-dim uppercase">
          console <span className="text-console-accent">/</span> entire
        </span>
        <span className="flex items-baseline gap-4">
          <span className="hidden text-[0.7rem] text-console-dim sm:inline">esc or ` to close</span>
          <button
            type="button"
            onClick={onClose}
            className="text-[0.7rem] tracking-[0.12em] text-console-dim uppercase underline-offset-4 hover:text-console hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[var(--console-accent)]"
          >
            close
          </button>
        </span>
      </header>

      <div
        className="max-h-[46dvh] overflow-y-auto px-4 py-3"
        aria-live="polite"
        data-testid="console-transcript"
      >
        {entries.map((entry) => (
          // Pre-wrap, because every table in here is padded with spaces and collapsing them
          // turns a column into a sentence.
          <p key={entry.id} className={`whitespace-pre-wrap ${toneOf(entry.kind)}`}>
            {entry.kind === "command" ? <span className="text-console-accent">$ </span> : null}
            {/* A spacer line has no content, and an empty paragraph has no height, so the gap
                a command put between two tables would close up. The space is the line. */}
            {entry.text === "" ? " " : entry.text}
          </p>
        ))}

        <form onSubmit={submit} className="flex items-baseline gap-2 pt-1">
          <label htmlFor="uw-command" className="flex shrink-0 items-baseline text-console-dim">
            {prompt}
            <span className="pl-1 text-console-accent">$</span>
          </label>
          <input
            id="uw-command"
            ref={inputRef}
            aria-label="Command"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            // Deliberately never disabled. Disabling it while a read is in flight blurs the
            // field, and the focus does not come back when it re-enables: the pane then takes
            // one command and silently ignores everything typed after it. `submit` already
            // refuses to run a second command on top of the first, which is the real guard.
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={busy ? "" : "help"}
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-console caret-[var(--console-accent)] placeholder:text-console-dim focus:ring-0 focus:outline-none"
          />
          {busy ? <span className="shrink-0 text-console-dim">reading...</span> : null}
        </form>

        <div ref={tailRef} />
      </div>
    </section>
  )
}

function toneOf(kind: ConsoleLine["kind"]): string {
  if (kind === "ok") return "text-console-ok"
  if (kind === "error") return "text-[var(--console-accent)]"
  if (kind === "dim") return "text-console-dim"
  return "text-console"
}
