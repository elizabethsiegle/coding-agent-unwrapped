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
    <main className="pass-page">
      <div className="entry-pass">
        <header className="pass-front">
          <div className="pass-imprint">
            <span className="pass-maker">
              <i aria-hidden="true" />
              Entire
            </span>
            <span className="pass-year">{UNWRAPPED_YEAR}</span>
          </div>
          <div className="pass-title-block">
            <h1 className="pass-title">
              Coding Agent <em>Unwrapped</em>
            </h1>
            <img className="pass-marmot" src="/trail-marmot.webp" alt="" width="360" height="270" />
          </div>
          <p className="pass-caption">A yearbook of your sessions, agents, and busiest days.</p>
        </header>
        <div className="pass-stub">
          {error ? <SignInError error={error} /> : null}

          {signInAvailable ? (
            <>
              <h2 className="pass-heading">Open your yearbook</h2>
              {/* The login server redirects the top-level browser to set the session cookie. */}
              <a href="/auth/login" className="pass-button inline-flex items-center">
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
            <section aria-labelledby="cli-heading">
              <h2 id="cli-heading" className="pass-heading">
                Sign in with the CLI
              </h2>
              {tokenForm}
            </section>
          )}

          {signInProblem ? (
            <details className="mt-5 border-t border-subtle pt-3 text-sm text-muted">
              <summary className="w-fit cursor-pointer py-1">
                Why is browser sign-in unavailable?
              </summary>
              <p className="pt-1 break-words">{signInProblem}</p>
            </details>
          ) : null}
        </div>
      </div>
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
    <p role="alert" className="mb-4 border-l-2 border-blaze pl-3 text-body text-default">
      {MESSAGES[error] ?? "That sign-in did not complete."}
    </p>
  )
}
