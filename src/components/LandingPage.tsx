import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

export function LandingPage({
  signInAvailable,
  error,
}: {
  signInAvailable: boolean
  /** An `?error=` the login server or the callback handed back, if any. */
  error: string | null
}) {
  return (
    <main className="pass-page">
      <div className="entry-pass">
        <header className="pass-front">
          <div className="pass-imprint">
            <span className="pass-maker">
              <i aria-hidden="true" />
              Entire
            </span>
          </div>
          <h1 className="pass-title">
            Coding Agent <em>Unwrapped</em>
          </h1>
          <div className="pass-cover-art">
            <span className="pass-year">{UNWRAPPED_YEAR}</span>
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
            </>
          ) : (
            <h2 className="pass-heading">Browser sign-in is unavailable.</h2>
          )}
        </div>
      </div>
    </main>
  )
}

const MESSAGES: Record<string, string> = {
  client_unknown: "Entire could not verify this app. Please try again later.",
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
