import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TokenConsole } from "./TokenConsole"

/** Long enough to be a plausible credential, so the component is not the thing rejecting it. */
const TOKEN = "ent_" + "x".repeat(40)

function renderConsole() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <TokenConsole compact={false} />
    </QueryClientProvider>,
  )
}

let posted: RequestInit | undefined

beforeEach(() => {
  posted = undefined
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      posted = init
      return new Response(JSON.stringify({ handle: "ada" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

describe("the token console", () => {
  it("shows the command to run rather than making anybody guess it", () => {
    renderConsole()
    expect(screen.getByText(/entire auth token/)).toBeInTheDocument()
  })

  it("sends the pasted token to the Worker, not anywhere else", async () => {
    const user = userEvent.setup()
    renderConsole()
    await user.type(screen.getByLabelText(/paste/i), TOKEN)
    await user.click(screen.getByRole("button", { name: /enter/i }))

    await waitFor(() => expect(posted).toBeDefined())
    expect(posted!.method).toBe("POST")
    expect(JSON.parse(String(posted!.body))).toEqual({ token: TOKEN })
  })

  it("never writes the token into the page, only its shape", async () => {
    const user = userEvent.setup()
    const { container } = renderConsole()
    await user.type(screen.getByLabelText(/paste/i), TOKEN)
    await user.click(screen.getByRole("button", { name: /enter/i }))

    await waitFor(() => expect(screen.getByText(/Signed in as @ada/)).toBeInTheDocument())
    expect(container.innerHTML).not.toContain(TOKEN)
    // What it says instead: the length and the last few characters.
    expect(screen.getByText(/44 characters, ending xxxx/)).toBeInTheDocument()
  })

  it("clears the field once the Worker has answered", async () => {
    const user = userEvent.setup()
    renderConsole()
    const field = screen.getByLabelText(/paste/i)
    await user.type(field, TOKEN)
    await user.click(screen.getByRole("button", { name: /enter/i }))
    await waitFor(() => expect(field).toHaveValue(""))
  })

  it("masks the field, so a credential is not sitting on screen", () => {
    renderConsole()
    expect(screen.getByLabelText(/paste/i)).toHaveAttribute("type", "password")
  })

  it("reads back the Worker's reason when a token is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "token_rejected", detail: "Entire said no." }), {
            status: 401,
            headers: { "content-type": "application/json" },
          }),
      ),
    )
    const user = userEvent.setup()
    renderConsole()
    await user.type(screen.getByLabelText(/paste/i), TOKEN)
    await user.click(screen.getByRole("button", { name: /enter/i }))
    await waitFor(() => expect(screen.getByText(/Entire said no\./)).toBeInTheDocument())
  })

  it("will not submit an empty line", async () => {
    renderConsole()
    expect(screen.getByRole("button", { name: /enter/i })).toBeDisabled()
  })
})
