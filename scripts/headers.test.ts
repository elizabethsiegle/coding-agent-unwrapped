import { readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

const source = readFileSync(resolve("public/_headers"), "utf8")

function parseRules(text: string) {
  const rules = new Map<string, Map<string, string>>()
  let current: Map<string, string> | undefined
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line || line.startsWith("#")) continue
    if (!/^\s/.test(raw)) {
      current = new Map()
      rules.set(line, current)
      continue
    }
    const colon = line.indexOf(":")
    current?.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim())
  }
  return rules
}

function directives(csp: string) {
  return new Map(
    csp.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/)
      return [name, sources] as const
    }),
  )
}

describe("public/_headers", () => {
  const rules = parseRules(source)
  const all = rules.get("/*")
  const csp = directives(all?.get("content-security-policy") ?? "")

  it("applies a single rule to every path", () => {
    expect([...rules.keys()]).toEqual(["/*"])
  })

  it("denies everything by default and blocks framing, plugins and base rewrites", () => {
    expect(csp.get("default-src")).toEqual(["'none'"])
    expect(csp.get("frame-ancestors")).toEqual(["'none'"])
    expect(csp.get("object-src")).toEqual(["'none'"])
    expect(csp.get("base-uri")).toEqual(["'none'"])
  })

  it("only runs same-origin scripts", () => {
    expect(csp.get("script-src")).toEqual(["'self'"])
  })

  it("allows Google Fonts styles and font files only from their hosts", () => {
    expect(csp.get("style-src")).toContain("https://fonts.googleapis.com")
    expect(csp.get("font-src")).toEqual(["https://fonts.gstatic.com"])
  })

  it("allows data and blob images for the share card", () => {
    expect(csp.get("img-src")).toEqual(expect.arrayContaining(["data:", "blob:"]))
  })

  it("has no wildcard sources, unsafe-eval, or script unsafe-inline", () => {
    const sources = [...csp.values()].flat()
    expect(sources).not.toContain("*")
    expect(sources).not.toContain("'unsafe-eval'")
    expect(csp.get("script-src")).not.toContain("'unsafe-inline'")
  })

  it("disables content type sniffing", () => {
    expect(all?.get("x-content-type-options")).toBe("nosniff")
  })
})
