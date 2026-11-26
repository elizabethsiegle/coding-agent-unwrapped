import { queryOptions } from "@tanstack/react-query"

import { request } from "@/lib/api/client"

/** Who is signed in, and whether signing in is even possible on this deployment. */
export interface Viewer {
  /** The signed-in account's Entire username, or null when nobody is signed in. */
  handle: string | null
  /**
   * False until the login server confirms it knows this deck's client id and this origin's
   * callback. The landing page says so rather than offering a button that dead-ends on a
   * plain-text error page somewhere else.
   */
  signInAvailable: boolean
  /** The login server's own reason, when a client id is set but it will not accept it. */
  signInProblem?: string
  /**
   * How the deck got a credential. "visitor" is this person's own year. "owner" is the
   * ENTIRE_TOKEN holder's year, shown to everyone who opens the site, so the header has to
   * say whose it is rather than quietly implying it belongs to whoever is reading.
   */
  mode: "visitor" | "owner" | null
  /**
   * How the visitor's credential arrived, when one did. A pasted token has no refresh token,
   * so its expiry is terminal and `entire auth status` has to say so differently from an
   * OAuth session that renews itself. Absent in owner mode: nobody signed in.
   */
  source?: "oauth" | "paste"
  /**
   * Epoch ms the access token runs out, when the deck is holding one of the visitor's own.
   * Metadata about their own session, never any part of the credential itself.
   */
  expiresAt?: number
}

/**
 * The first read the page makes, and the one that decides what it renders.
 *
 * Never cached beyond the session: signing out has to be visible immediately, and a stale
 * "signed in" here would send the deck off making reads that answer 401.
 */
export function viewerQueryOptions() {
  return queryOptions({
    queryKey: [{ _id: "viewer" }] as const,
    queryFn: ({ signal }) => request<Viewer>("/api/me", { signal }),
    staleTime: 0,
    gcTime: 0,
  })
}
