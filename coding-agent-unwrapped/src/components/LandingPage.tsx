import { TokenConsole } from "@/components/TokenConsole"
import { UNWRAPPED_LABEL } from "@/data/unwrappedYear"

/**
 * The front door, as a trailhead board: the routes up, graded.
 *
 * There is no username box here, and that is the honest shape of the thing. `/me/recap`
 * reports on whoever holds the credential and takes no user parameter, so the only way to show
 * somebody their year is to be holding their credential. A box asking for a name could not
 * have worked for anybody but one hard-coded account.
 *
 * Two routes lead to the same deck. Signing in with Entire is the green circle and is there
 * whenever an OAuth client has been registered. Pasting a token from the CLI is the blue
 * square: more work, no registration needed, and the only way in until that client exists.
 */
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
  return (
    <main className="mx-auto max-h-dvh w-full max-w-3xl overflow-y-auto px-5 py-10 sm:px-8">
      <div className="flex flex-col gap-9">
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
            you actually keep, which agents showed up and when. Your own year, from your own
            account.
          </p>
        </header>

        {error ? <SignInError error={error} /> : null}

        <div className="flex flex-col gap-7">
          {signInAvailable ? (
            <Route
              mark="circle"
              grade="Easiest"
              title="Sign in with Entire"
              note="You are sent to Entire, and this deck is granted read access to your own activity only. Your Entire credentials are never typed into this site."
            >
              {/* A real link, not a fetch: the login server answers with a redirect, which the
                  browser has to follow top-level for the session cookie to come back. */}
              <a
                href="/auth/login"
                className="inline-flex w-full items-center justify-center bg-[var(--text-default)] px-6 py-4 font-mono text-sm tracking-wide text-[var(--surface-raised)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text-default)] sm:w-auto sm:self-start"
              >
                Sign in with Entire
              </a>
            </Route>
          ) : null}

          <Route
            mark="square"
            grade={signInAvailable ? "More work" : "The way in"}
            title="Bring a token from the CLI"
            lead={
              signInAvailable
                ? "No redirect and no browser round trip. Useful if you would rather not grant anything, or you are already living in a terminal."
                : "No OAuth client is registered for this deck yet, so this is the route that works. It needs nothing registered: the CLI already holds a credential for you."
            }
            note="What you paste is a live credential. It is checked against Entire, kept on this deck's server, and never sent back to your browser, written into the address bar, or stored in this page. Your browser holds a meaningless session id and nothing else. Signing out drops it."
          >
            <TokenConsole compact={signInAvailable} />
          </Route>
        </div>

        {signInProblem ? <SignInProblem detail={signInProblem} /> : null}

        <p className="border-t border-subtle pt-5 font-mono text-[0.7rem] leading-5 text-muted">
          The cards are built from aggregate counts: checkpoints, sessions, repository totals and
          the hours of the day you worked. You see your own year and nobody else&rsquo;s.
        </p>
      </div>
    </main>
  )
}

/** One route on the trailhead board: a graded mark, a name, the thing itself, then the detail. */
function Route({
  mark,
  grade,
  title,
  lead,
  note,
  children,
}: {
  mark: "circle" | "square"
  grade: string
  title: string
  /** One line before the control, for a route that needs explaining before it is offered. */
  lead?: string
  note: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className={`size-2.5 ${
            mark === "circle"
              ? "rounded-full bg-green-700 dark:bg-green-500"
              : "rounded-[1px] bg-blue-700 dark:bg-blue-400"
          }`}
        />
        <h2 className="font-mono text-[0.7rem] tracking-[0.18em] text-default uppercase">
          {title}
        </h2>
        <span className="font-mono text-[0.65rem] tracking-[0.14em] text-muted uppercase">
          {grade}
        </span>
      </div>
      {lead ? (
        <p className="max-w-prose font-mono text-[0.72rem] leading-5 text-muted">{lead}</p>
      ) : null}
      {children}
      <p className="max-w-prose font-mono text-[0.72rem] leading-5 text-muted">{note}</p>
    </section>
  )
}

/**
 * An operator's note, not a visitor's. Somebody who just wants their year is already being
 * shown the route that works, so this stays quiet at the foot of the page and says exactly
 * what the login server said, which is the only thing that shortens the fix.
 */
function SignInProblem({ detail }: { detail: string }) {
  return (
    <div className="max-w-prose border border-dashed border-subtle px-4 py-3 font-mono text-[0.7rem] leading-6 text-muted">
      <p className="tracking-[0.14em] uppercase">Sign in with Entire is not on offer</p>
      <p className="pt-2">
        The login server was asked about this deck&rsquo;s <code>ENTIRE_CLIENT_ID</code> and
        answered: &ldquo;{detail}&rdquo; Until an OAuth client is registered for this origin, the
        terminal above is the way in.
      </p>
    </div>
  )
}

const MESSAGES: Record<string, string> = {
  client_unknown:
    "The login server does not recognise this deck's client id, so it did not send you on. " +
    "The terminal below works without one.",
  access_denied: "You declined at the Entire sign-in page, so nothing was shared.",
  expired: "That sign-in took too long and the link expired. Starting again should work.",
  exchange_failed: "Entire would not complete the sign-in. Trying again is worth a shot.",
  no_username:
    "Entire signed you in but did not return a username for the account, so the deck has " +
    "nothing to put on the cards.",
  bad_callback: "The sign-in came back malformed, so it was refused.",
}

function SignInError({ error }: { error: string }) {
  return (
    <p
      role="alert"
      className="max-w-prose border-l-2 border-orange-600 py-1 pl-4 font-mono text-sm leading-6 text-default dark:border-orange-400"
    >
      {MESSAGES[error] ?? "That sign-in did not complete."}
    </p>
  )
}
