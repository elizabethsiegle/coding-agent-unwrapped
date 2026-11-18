/**
 * The handle is the address of a deck.
 *
 * It lives in the path (`/elizabethsiegle`) rather than in component state, so a deck can be
 * linked, bookmarked and reloaded, and the back button does what a reader expects. Everything
 * here is pure string work; the one place it becomes navigation is `useHandleRoute`.
 */

/** Lower-cased, trimmed, no leading "@". Compared in this form, never shown in it. */
export function normalizeHandle(raw: string | null | undefined): string {
  return (raw ?? "").trim().replace(/^@+/, "").toLowerCase()
}

/**
 * What a forge handle can look like, kept deliberately loose: letters, digits, dash, underscore
 * and dot, up to 64. This only stops a path that was never a handle (a stray asset request, a
 * scanner probing `/wp-admin/`) from being sent upstream as one. Whether the account exists is
 * not a question this bundle can answer, and it should not pretend to.
 */
const HANDLE_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/

export function isHandleShaped(handle: string): boolean {
  return HANDLE_PATTERN.test(handle)
}

/** The handle in a URL path, or null for the landing page. */
export function handleFromPath(pathname: string): string | null {
  const segment = decodeURIComponent(pathname.replace(/^\/+/, "").split("/")[0] ?? "")
  const handle = normalizeHandle(segment)
  return handle && isHandleShaped(handle) ? handle : null
}

export function pathForHandle(handle: string): string {
  return `/${encodeURIComponent(normalizeHandle(handle))}`
}
