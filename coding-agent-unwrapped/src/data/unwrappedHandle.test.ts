import { describe, expect, it } from "vitest"

import { FALLBACK_HANDLE, resolveUnwrappedHandle } from "./unwrappedHandle"

const base = {
  display_name: "Lizzie Siegle",
  github_login: "elizabethsiegle",
  provider: "github",
}

describe("resolveUnwrappedHandle", () => {
  it("prefers the account username over the display name", () => {
    expect(resolveUnwrappedHandle({ ...base, username: "elizabethsiegle" })).toBe(
      "@elizabethsiegle",
    )
  })

  it("falls back to the github login when there is no username", () => {
    expect(resolveUnwrappedHandle(base)).toBe("@elizabethsiegle")
  })

  it("does not read a github login from a non-github account", () => {
    expect(resolveUnwrappedHandle({ ...base, provider: "google" })).toBe("Lizzie Siegle")
  })

  it("falls back to the display name without an @, which is not a handle", () => {
    expect(
      resolveUnwrappedHandle({
        display_name: "Lizzie Siegle",
        github_login: null,
        provider: "google",
      }),
    ).toBe("Lizzie Siegle")
  })

  it("treats blank and whitespace values as absent", () => {
    expect(
      resolveUnwrappedHandle({
        ...base,
        username: "   ",
        github_login: "",
        display_name: "  ",
      }),
    ).toBe(FALLBACK_HANDLE)
  })

  it("trims a username rather than painting the padding onto a share card", () => {
    expect(resolveUnwrappedHandle({ ...base, username: " lizzie " })).toBe("@lizzie")
  })

  it("names nobody when there is no user", () => {
    expect(resolveUnwrappedHandle(null)).toBe(FALLBACK_HANDLE)
    expect(resolveUnwrappedHandle(undefined)).toBe(FALLBACK_HANDLE)
  })
})
