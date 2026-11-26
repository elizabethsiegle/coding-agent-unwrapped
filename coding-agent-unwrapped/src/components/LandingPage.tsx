import { TokenConsole } from "@/components/TokenConsole"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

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
    // The body is already a centring flex column, so a shorter page sits lower on its own.
    // The gaps are what place it; nothing here is pinned to the top of the viewport.
    <main className="mx-auto max-h-dvh w-full max-w-3xl overflow-y-auto px-5 py-10 sm:px-8">
      <div className="flex flex-col gap-10">
        {/*
          The trailhead board. Contours behind the wordmark, the year in blaze beside it, and
          the same two-size discipline the cover uses: the title is very large and everything
          under it is very small, with nothing in the middle.

          The title used to set one of its own words in orange. That is the commonest
          typographic tell there is and it says nothing about the content, so the colour moved
          to the year, which genuinely is a different kind of thing from the title.
        */}
        <header className="relative isolate flex flex-col gap-4">
          <span
            aria-hidden
            className="contours pointer-events-none absolute -inset-x-6 -top-8 bottom-10 -z-10"
          />
          <div className="flex flex-wrap items-baseline gap-x-4">
            <h1 className="font-sign text-peak leading-[0.84] font-bold tracking-[-0.025em] text-default uppercase sm:text-summit">
              Coding agent
              <br />
              Unwrapped
            </h1>
            <span className="font-sign text-sign leading-none font-semibold text-blaze tabular-nums sm:text-peak">
              {UNWRAPPED_YEAR}
            </span>
          </div>
          <p className="max-w-[52ch] font-text text-body text-muted">
            A year of agent work, read back one card at a time. Your own year, from your own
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
                className="inline-flex w-full items-center justify-center bg-[var(--text-default)] px-6 py-4 font-text text-body font-medium text-[var(--surface-raised)] transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text-default)] sm:w-auto sm:self-start"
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
                ? "No redirect, no round trip. Useful if you are already in a terminal."
                : "No OAuth client is registered for this deck, so this is the way in."
            }
            note="A live credential. It is checked against Entire and kept on this deck's server; your browser only ever holds a session id. Signing out drops it."
          >
            <TokenConsole compact={signInAvailable} />
          </Route>
        </div>

        {signInProblem ? <SignInProblem detail={signInProblem} /> : null}

        <p className="border-t border-subtle pt-5 font-text text-note text-muted">
          Aggregate counts only. You see your own year and nobody else&rsquo;s.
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
            mark === "circle" ? "rounded-full bg-pine" : "rounded-[1px] bg-piste"
          }`}
        />
        <h2 className="font-text text-note text-default">{title}</h2>
        <span className="font-text text-legend text-muted">{grade}</span>
      </div>
      {lead ? <p className="max-w-[58ch] font-text text-note text-muted">{lead}</p> : null}
      {children}
      <p className="max-w-[58ch] font-text text-note text-muted">{note}</p>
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
    <div className="max-w-[58ch] border border-dashed border-subtle px-4 py-3 font-text text-note text-muted">
      <p className="font-medium text-default">Sign in with Entire is not on offer</p>
      <p className="pt-2">
        The login server answered: &ldquo;{detail}&rdquo; Until a client is registered for this
        origin, the terminal above is the way in.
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
      className="max-w-[58ch] border-l-2 border-[var(--color-blaze)] py-1 pl-4 font-text text-body text-default"
    >
      {MESSAGES[error] ?? "That sign-in did not complete."}
    </p>
  )
}
