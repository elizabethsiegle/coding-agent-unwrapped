/**
 * A fingerprint of a secret or identity, so a cache key cannot carry the value itself and a
 * swapped credential never reads back the previous owner's entry.
 */
export async function fingerprint(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}
