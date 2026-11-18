/**
 * The deck's one HTTP helper.
 *
 * Same-origin only, by construction: every path it is given is relative, and it is the Worker
 * on the other end, not entire.com. The token lives there and is never in this bundle.
 */

export class ApiError extends Error {
  status: number
  detail?: string

  constructor(message: string, status: number, detail?: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.detail = detail
  }
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { accept: "application/json", ...(init.headers ?? {}) },
  })

  if (!response.ok) {
    // The Worker answers errors as JSON with a `detail` written for a reader. Anything else
    // (an edge error page, say) should not be shown raw, so it falls back to the status.
    let detail: string | undefined
    try {
      const body = (await response.json()) as { detail?: unknown }
      if (typeof body.detail === "string") detail = body.detail
    } catch {
      // Keep the status-only message.
    }
    throw new ApiError(detail ?? `Request failed with ${response.status}`, response.status, detail)
  }

  return (await response.json()) as T
}
