import { createHash } from "node:crypto"
import { describe, expect, it } from "vitest"

import { fingerprint } from "./fingerprint"
import { workersAiInfer } from "./wordAnalysis"

describe("fingerprint", () => {
  it("is the first eight bytes of the SHA-256 as hex", async () => {
    const expected = createHash("sha256").update("x").digest("hex").slice(0, 16)
    expect(await fingerprint("x")).toBe(expected)
    expect(await fingerprint("x")).toHaveLength(16)
  })

  it("differs for different inputs", async () => {
    expect(await fingerprint("a")).not.toBe(await fingerprint("b"))
  })
})

describe("workersAiInfer", () => {
  const input = {} as Parameters<ReturnType<typeof workersAiInfer>>[0]

  it("rejects without an AI binding", async () => {
    await expect(workersAiInfer(undefined)(input)).rejects.toThrow("Missing AI binding")
  })

  it("unwraps the response field of an object output", async () => {
    const infer = workersAiInfer({ run: async () => ({ response: "r" }) })
    expect(await infer(input)).toBe("r")
  })

  it("passes through an output without a response field", async () => {
    const infer = workersAiInfer({ run: async () => "plain" })
    expect(await infer(input)).toBe("plain")
  })

  it("runs the word model with the given input", async () => {
    const calls: unknown[][] = []
    const infer = workersAiInfer({
      run: async (...args) => {
        calls.push(args)
        return {}
      },
    })
    await infer(input)
    expect(calls).toEqual([["@cf/meta/llama-3.3-70b-instruct-fp8-fast", input]])
  })
})
