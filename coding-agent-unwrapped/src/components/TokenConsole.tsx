import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { request } from "@/lib/api/client"

/**
 * The terminal route in.
 *
 * Registering an OAuth client is somebody else's step, and until it happens a visitor has no
 * way at all to see their own year. They do already have a working credential though: the
 * Entire CLI hands them one. So this pane is a real terminal transcript, with one line they
 * run on their own machine and one line they paste back.
 *
 * It is a pane rather than a plain input because what is being asked for is unusual enough to
 * deserve saying out loud. A bare text box next to the word "token" teaches people to paste
 * credentials into text boxes. A transcript shows them the exact command, what it returns and
 * where the result goes, which is the difference between following a habit and making a
 * decision.
 *
 * The pasted value is never put in the URL, never stored by this component past the request,
 * and never written to the DOM: the field is a password field and is cleared the moment the
 * Worker answers.
 */

const COMMAND = "entire auth token"

interface Line {
  id: number
  kind: "command" | "output" | "ok" | "error"
  text: string
}

const OPENING: Line[] = [
  { id: 0, kind: "output", text: "Entire Unwrapped: bring your own credential." },
  { id: 1, kind: "output", text: "Step 1. Run this where the Entire CLI is signed in." },
  // Said before they run it, because the output is a JWT of several hundred characters and
  // the first instinct on seeing that wall of text is that something went wrong. It did not.
  { id: 2, kind: "output", text: "It prints one long line. Copy all of it." },
]

export function TokenConsole({ compact }: { compact: boolean }) {
  const queryClient = useQueryClient()
  const [lines, setLines] = useState<Line[]>(OPENING)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const tailRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(OPENING.length)

  function say(kind: Line["kind"], text: string) {
    setLines((prev) => [...prev, { id: nextId.current++, kind, text }])
  }

  // Keep the newest line in view without yanking the whole page around. Guarded because
  // scrolling an element into view is not something every environment implements, and a
  // transcript that cannot scroll itself is still a perfectly readable transcript.
  useEffect(() => {
    try {
      tailRef.current?.scrollIntoView?.({ block: "nearest" })
    } catch {
      // Not worth a word to the visitor.
    }
  }, [lines])

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(COMMAND)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // Clipboard access can be refused. The command is on screen either way, so this is
      // a convenience failing, not the route failing, and it says nothing.
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const value = token.trim()
    if (!value || busy) return

    setBusy(true)
    // The transcript shows the shape of what was pasted, never the thing itself.
    say("command", `paste ${mask(value)}`)
    say("output", "Asking Entire who that is...")

    try {
      const { handle } = await request<{ handle: string }>("/auth/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: value }),
      })
      setToken("")
      say("ok", `Signed in as @${handle}. Reading your year...`)
      // The viewer read is what decides between this page and the deck, so refetching it is
      // the whole transition: no reload, and the pasted value never touches a URL.
      await queryClient.invalidateQueries({ queryKey: [{ _id: "viewer" }] })
    } catch (error) {
      setToken("")
      say("error", error instanceof Error ? error.message : "That did not work.")
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label="Sign in with a token from the Entire CLI"
      className="border border-console bg-console font-mono text-[0.78rem] leading-6 text-console"
    >
      <header className="flex items-center justify-between border-b border-console px-3 py-2">
        <span className="tracking-[0.18em] text-console-dim uppercase">unwrapped @ entire</span>
        <button
          type="button"
          onClick={copyCommand}
          className="text-[0.7rem] tracking-[0.12em] text-console-dim uppercase underline-offset-4 hover:text-console hover:underline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[var(--console-accent)]"
        >
          {copied ? "copied" : "copy command"}
        </button>
      </header>

      <div
        className={`overflow-y-auto px-3 py-3 ${compact ? "max-h-44" : "max-h-64"}`}
        // Announced politely: a screen reader should hear the result without the transcript
        // being read back from the top on every keystroke.
        aria-live="polite"
      >
        {lines.map((line) => (
          <p key={line.id} className={toneOf(line.kind)}>
            {line.kind === "command" ? <span className="text-console-accent">$ </span> : null}
            {line.text}
          </p>
        ))}

        <p className="pt-1">
          <span className="text-console-accent">$ </span>
          {COMMAND}
        </p>

        <form onSubmit={submit} className="flex items-baseline gap-2 pt-1">
          <label htmlFor="uw-token" className="flex shrink-0 items-baseline text-console-accent">
            paste &rsaquo;
            {token || busy ? null : (
              <span
                aria-hidden
                className="caret-blink ml-1 inline-block w-[0.55em] self-center bg-[var(--console-accent)] text-transparent"
              >
                &nbsp;
              </span>
            )}
          </label>
          <input
            id="uw-token"
            ref={inputRef}
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            disabled={busy}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="eyJ..."
            className="min-w-0 flex-1 border-0 bg-transparent p-0 text-console caret-[var(--console-accent)] placeholder:text-console-dim focus:ring-0 focus:outline-none"
          />
          {/* A real submit, so Enter works and the button is not the only way through. */}
          <button
            type="submit"
            disabled={busy || !token.trim()}
            className="shrink-0 border border-console px-2 py-0.5 text-[0.7rem] tracking-[0.12em] text-console-dim uppercase enabled:hover:border-[var(--console-accent)] enabled:hover:text-console disabled:opacity-40 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[var(--console-accent)]"
          >
            {busy ? "checking" : "enter"}
          </button>
        </form>

        <div ref={tailRef} />
      </div>
    </section>
  )
}

function toneOf(kind: Line["kind"]): string {
  if (kind === "ok") return "text-console-ok"
  if (kind === "error") return "text-[var(--console-accent)]"
  if (kind === "command") return "text-console"
  return "text-console-dim"
}

/**
 * What goes in the transcript instead of the credential: its length and its last few
 * characters, which is enough for somebody to tell a half-paste from a whole one and not
 * enough to be worth anything to a shoulder.
 */
function mask(token: string): string {
  const tail = token.slice(-4)
  return `${token.length} characters, ending ${tail}`
}
