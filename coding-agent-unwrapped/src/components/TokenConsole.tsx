import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { request } from "@/lib/api/client"

/** The CLI supplies the token. Only the server keeps it after sign-in. */
const COMMAND = "entire auth token"

interface Line {
  id: number
  kind: "command" | "output" | "ok" | "error"
  text: string
}

export function TokenConsole({ compact }: { compact: boolean }) {
  const queryClient = useQueryClient()
  const [lines, setLines] = useState<Line[]>([])
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const logRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function say(kind: Line["kind"], text: string) {
    setLines((prev) => [...prev, { id: nextId.current++, kind, text }])
  }

  // Scroll only the log. Scrolling its last line into view also moved the landing page on mount.
  useEffect(() => {
    const log = logRef.current
    if (log) log.scrollTop = log.scrollHeight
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
    say("output", "Checking token…")

    try {
      const { handle } = await request<{ handle: string }>("/auth/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: value }),
      })
      setToken("")
      say("ok", `Signed in as @${handle}. Opening your recap…`)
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
    <section aria-label="Sign in with a token from the Entire CLI">
      <p className="text-body text-muted">
        Run this where you’re signed in to the Entire CLI. Copy the full token it prints on one long
        line.
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 bg-console px-3.5 py-1 text-console">
        <code className="py-2 font-mono text-sm">{COMMAND}</code>
        <button
          type="button"
          onClick={copyCommand}
          className="min-h-10 text-sm text-console-dim underline underline-offset-4 hover:text-console focus-visible:outline-2"
        >
          {copied ? "Copied" : "Copy command"}
        </button>
      </div>

      <form onSubmit={submit} className="mt-5">
        <label htmlFor="uw-token" className="block text-body font-medium">
          Paste token
        </label>
        <div className="mt-1.5 flex flex-wrap gap-2">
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
            aria-describedby="token-storage"
            placeholder="eyJ..."
            className="min-h-11 min-w-0 flex-[1_1_10rem] border border-default bg-raised px-3 font-mono text-base focus-visible:outline-2 focus-visible:outline-offset-1"
          />
          <button
            type="submit"
            disabled={busy || !token.trim()}
            className="min-h-11 bg-default px-5 text-body font-medium text-[var(--surface-raised)] enabled:hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </div>
        <p id="token-storage" className="mt-2 text-sm text-muted">
          This server keeps your token until you sign out or your session expires.
        </p>
      </form>

      <div
        ref={logRef}
        role="log"
        aria-label="Sign-in status"
        className={`overflow-y-auto font-mono text-sm empty:hidden ${compact ? "max-h-32" : "max-h-48"}`}
      >
        {lines.map((line) => (
          <p
            key={line.id}
            className={`mt-2 ${line.kind === "error" || line.kind === "ok" ? "font-semibold text-default" : "text-muted"}`}
          >
            {line.text}
          </p>
        ))}
      </div>
    </section>
  )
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
