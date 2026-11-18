import { useState, type FormEvent } from "react"

import { Button } from "@/components/primitives/Button"
import { UNWRAPPED_LABEL } from "@/data/unwrappedYear"
import { isHandleShaped, normalizeHandle } from "@/handle"

/**
 * The front door. One field, because there is one question: whose year.
 *
 * It does not check whether the handle exists, and it must not try. The only thing on the other
 * side of this box is a recap read, and that read is the thing that knows. A landing page that
 * pre-validated would either need an account-lookup endpoint of its own or would be guessing,
 * and a wrong guess here refuses somebody their own deck.
 */
export function LandingPage({ onSubmit }: { onSubmit: (handle: string) => void }) {
  const [value, setValue] = useState("")
  const handle = normalizeHandle(value)
  const canSubmit = isHandleShaped(handle)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (canSubmit) onSubmit(handle)
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col justify-center px-5 py-10 sm:px-8">
      <div className="flex flex-col gap-10">
        <header className="flex flex-col gap-5">
          <p className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase">
            {UNWRAPPED_LABEL}
          </p>
          <h1 className="font-headline text-5xl leading-[0.92] tracking-tight text-default sm:text-7xl">
            Coding agent
            <br />
            <span className="text-orange-600 dark:text-orange-400">Unwrapped</span>
          </h1>
          <p className="max-w-prose font-mono text-sm leading-6 text-muted">
            A year of agent work, read back one card at a time. Checkpoints, rest days, the hours
            you actually keep, which agents showed up and when.
          </p>
        </header>

        <form onSubmit={submit} className="flex flex-col gap-3">
          <label
            htmlFor="handle"
            className="font-mono text-[0.65rem] tracking-[0.22em] text-muted uppercase"
          >
            Your Entire username
          </label>
          <div className="flex flex-col items-stretch gap-3 sm:flex-row">
            <div className="flex flex-1 items-center border border-default bg-raised focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--text-default)]">
              <span aria-hidden="true" className="pl-3 font-mono text-lg text-muted">
                @
              </span>
              <input
                id="handle"
                name="handle"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                placeholder="yourname"
                className="w-full bg-transparent px-2 py-3 font-mono text-lg text-default outline-none placeholder:text-muted/60"
              />
            </div>
            <Button
              type="submit"
              size="medium"
              disabled={!canSubmit}
              className="h-auto py-3 sm:px-7"
            >
              Unwrap the year
            </Button>
          </div>
        </form>

        <p className="border-t border-subtle pt-5 font-mono text-[0.7rem] leading-5 text-muted">
          Figures come from your Entire checkpoints. Nothing you type here is stored, and the deck
          reads only aggregate counts: no prompt text, no repository names, no trail titles.
        </p>
      </div>
    </main>
  )
}
