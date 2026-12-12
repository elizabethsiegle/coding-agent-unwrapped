import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const source = readFileSync(resolve("public/_headers"), "utf8")
const csp = source.match(/^\s*Content-Security-Policy:\s*(.*)$/im)?.[1] ?? ""

function directive(name: string) {
  const part = csp.split(";").find((p) => p.trim().split(/\s+/)[0] === name)
  return part?.trim().split(/\s+/).slice(1)
}

describe("public/_headers", () => {
  it("has a single /* rule", () => {
    expect(source.match(/^\S.*$/gm)).toEqual(["/*"])
  })

  it.each(["default-src", "frame-ancestors", "object-src", "base-uri"])("%s is 'none'", (name) => {
    expect(directive(name)).toEqual(["'none'"])
  })

  it.each([
    ["script-src", ["'self'"]],
    ["connect-src", ["'self'"]],
    ["form-action", ["'self'"]],
    ["style-src", ["'self'", "https://fonts.googleapis.com"]],
    ["font-src", ["https://fonts.gstatic.com"]],
    ["img-src", ["'self'", "data:", "blob:"]],
  ])("%s is pinned", (name, sources) => {
    expect(directive(name)).toEqual(sources)
  })

  it("has no wildcard, unsafe- or bare scheme sources", () => {
    expect(csp).not.toMatch(/\*|unsafe-/)
    const schemes = csp.match(/\b[a-z]+:(?!\/\/)/g) ?? []
    expect(schemes.filter((s) => s !== "data:" && s !== "blob:")).toEqual([])
  })

  it("disables content type sniffing", () => {
    expect(source).toMatch(/^\s+X-Content-Type-Options:\s*nosniff$/im)
  })
})
