import type { AuthUser } from "@/data/apiTypes"

/**
 * Whose year this is.
 *
 * On entire.com the deck read this off the signed-in session. Here the Worker's token already
 * decides whose figures come back, and no response names the account, so the handle is
 * configuration. Set `VITE_UNWRAPPED_HANDLE` at build time to point the deck at a different
 * account; it only ever changes the name printed on the cards, never which data is read.
 */
export const UNWRAPPED_USER: AuthUser = {
  username: import.meta.env.VITE_UNWRAPPED_HANDLE || "elizabethsiegle",
  provider: "github",
}
