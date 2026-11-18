import { describe, expect, it } from "vitest"

import { handleFromPath, isHandleShaped, normalizeHandle, pathForHandle } from "./handle"

describe("normalizeHandle", () => {
  it("strips the @, the case and the whitespace people actually type", () => {
    expect(normalizeHandle("  @ElizabethSiegle ")).toBe("elizabethsiegle")
    expect(normalizeHandle("@@doubled")).toBe("doubled")
    expect(normalizeHandle(null)).toBe("")
  })
})

describe("isHandleShaped", () => {
  it("accepts the shapes a forge handle takes", () => {
    for (const h of ["elizabethsiegle", "a", "with-dash", "with_underscore", "with.dot", "a1"]) {
      expect(isHandleShaped(h), h).toBe(true)
    }
  })

  it("rejects what was never a handle", () => {
    // A leading dash or dot, an empty segment, something with a slash or a space in it, and
    // anything past the length cap. These are scanner paths and stray asset requests, not
    // people: letting them through would send junk upstream wearing a credential.
    for (const h of ["", "-leading", ".leading", "has space", "has/slash", "a".repeat(65)]) {
      expect(isHandleShaped(h), h).toBe(false)
    }
  })
})

describe("handleFromPath", () => {
  it("reads the first path segment", () => {
    expect(handleFromPath("/elizabethsiegle")).toBe("elizabethsiegle")
    expect(handleFromPath("/ElizabethSiegle/")).toBe("elizabethsiegle")
    expect(handleFromPath("/someone/else/deep")).toBe("someone")
  })

  it("returns null for the landing page and for junk", () => {
    expect(handleFromPath("/")).toBeNull()
    expect(handleFromPath("")).toBeNull()
    expect(handleFromPath("/-nope")).toBeNull()
  })

  it("round-trips through pathForHandle", () => {
    expect(handleFromPath(pathForHandle("@ElizabethSiegle"))).toBe("elizabethsiegle")
  })
})
