import type { AuthUser } from "@/data/apiTypes"

/**
 * The fields a handle can be read from. Narrow on purpose: this takes the signed-in user, and
 * nothing here should tempt a caller into putting an email address on a share card.
 */
export type HandleUser = Pick<AuthUser, "display_name" | "github_login" | "provider"> &
  Partial<Pick<AuthUser, "username">>

/** Second person, so the deck reads as addressed to whoever is holding it. */
export const FALLBACK_HANDLE = "you"

/**
 * The name this deck puts on somebody's year.
 *
 * Username first, display name last, which is the opposite of `resolveDisplayName`. That names
 * a person inside the app, where a full name is the friendly answer. This names them on a card
 * they may post in public, where a full name is both more identifying than a handle and not
 * what anyone calls them.
 *
 * The `@` is part of the value, so every consumer (cover, share row, painted canvas) prints it
 * the same way, and it is added only for a real handle: a display-name fallback is a name, not
 * an address, and an `@` in front of one would be a handle nobody has.
 */
export function resolveUnwrappedHandle(user: HandleUser | null | undefined): string {
  if (!user) return FALLBACK_HANDLE
  const username = user.username?.trim()
  if (username) return `@${username}`
  const githubLogin = user.provider === "github" ? user.github_login?.trim() : undefined
  if (githubLogin) return `@${githubLogin}`
  const displayName = user.display_name?.trim()
  if (displayName) return displayName
  return FALLBACK_HANDLE
}
