import { TokenConsole } from "@/components/TokenConsole"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

/** A CLI token also works on deployments without a registered OAuth client. */
export function LandingPage({
  signInAvailable,
  signInProblem,
  error,
}: {
  signInAvailable: boolean
  /** Why signing in is not on offer, when a client id is set but the server will not take it. */
  signInProblem?: string
  /** An `?error=` the login server or the callback handed back, if any. */
  error: string | null
}) {
  const tokenForm = <TokenConsole compact={signInAvailable} />

  return (
    <main className="mx-auto max-h-dvh w-full max-w-[38rem] overflow-y-auto px-6 py-10 sm:px-8">
      <header>
        <div className="flex items-center justify-between border-b border-default pb-3">
          <span className="flex items-center gap-2.5 font-semibold">
            <span aria-hidden className="size-2.5 rotate-45 bg-blaze" />
            Entire
          </span>
          <span className="font-mono text-sm text-muted">{UNWRAPPED_YEAR}</span>
        </div>
        <h1 className="mt-7 font-sign text-[clamp(2.5rem,6vw,3rem)] leading-none font-semibold text-balance">
          Coding Agent Unwrapped
        </h1>
        <p className="mt-3 max-w-[48ch] text-body text-muted">
          Find your busiest days and most-used coding agents.
        </p>
      </header>

      {error ? <SignInError error={error} /> : null}

      <div className="mt-7">
        {signInAvailable ? (
          <>
            {/* The login server redirects the top-level browser to set the session cookie. */}
            <a
              href="/auth/login"
              className="inline-flex min-h-11 items-center bg-default px-5 text-body font-medium text-[var(--surface-raised)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Sign in with Entire
            </a>
            <details className="mt-6 border-t border-subtle pt-4">
              <summary className="w-fit cursor-pointer py-1 text-body text-default underline-offset-4 hover:underline">
                Use a CLI token instead
              </summary>
              <div className="mt-3">{tokenForm}</div>
            </details>
          </>
        ) : (
          <section aria-labelledby="cli-heading" className="border-t border-default pt-5">
            <h2 id="cli-heading" className="mb-2 text-lg font-semibold">
              Sign in with the Entire CLI
            </h2>
            {tokenForm}
          </section>
        )}
      </div>

      {signInProblem ? (
        <details className="mt-5 border-t border-subtle pt-3 text-sm text-muted">
          <summary className="w-fit cursor-pointer py-1">
            Why is browser sign-in unavailable?
          </summary>
          <p className="pt-1 break-words">{signInProblem}</p>
        </details>
      ) : null}
    </main>
  )
}

const MESSAGES: Record<string, string> = {
  client_unknown: "Entire could not verify this app. Use a CLI token to sign in.",
  access_denied: "You cancelled sign-in. Your account is still signed out.",
  expired: "Your sign-in link expired. Sign in again to get a new link.",
  exchange_failed: "Entire could not finish signing you in. Please try again.",
  no_username: "Entire did not return a username for this account.",
  bad_callback: "The sign-in response was incomplete. Please sign in again.",
}

function SignInError({ error }: { error: string }) {
  return (
    <p role="alert" className="mt-5 border-l-2 border-blaze pl-3 text-body text-default">
      {MESSAGES[error] ?? "That sign-in did not complete."}
    </p>
  )
}
