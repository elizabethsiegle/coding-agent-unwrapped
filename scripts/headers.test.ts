import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

const source = readFileSync("public/_headers", "utf8")
const csp = source.match(/^\s*Content-Security-Policy:\s*(.*)$/im)?.[1] ?? ""
const directive = (name: string) =>
  csp
    .split(";")
    .find((p) => p.trim().split(/\s+/)[0] === name)
    ?.trim()
    .split(/\s+/)
    .slice(1)

describe("public/_headers", () => {
  it("has a single /* rule", () => {
    expect(source.match(/^\S.*$/gm)).toEqual(["/*"])
  })
  it.each(["default-src", "frame-ancestors", "object-src", "base-uri"])("%s is 'none'", (name) => {
    expect(directive(name)).toEqual(["'none'"])
  })
  it.each(["script-src", "connect-src", "form-action"])("%s is 'self'", (name) => {
    expect(directive(name)).toEqual(["'self'"])
  })
  it("has no wildcard, unsafe- or bare scheme sources", () => {
    expect(csp).not.toMatch(/\*|unsafe-/)
    const schemes = csp.match(/\b[a-z]+:(?!\/\/)/g) ?? []
    expect(schemes.filter((s) => s !== "data:" && s !== "blob:")).toEqual([])
  })
  it.each([
    "X-Content-Type-Options:\\s*nosniff",
    "Referrer-Policy:\\s*\\S",
    "Permissions-Policy:\\s*\\S",
  ])("sends %s", (header) => expect(source).toMatch(new RegExp(header, "i")))
})
