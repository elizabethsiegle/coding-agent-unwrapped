import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { CommandConsole } from "./CommandConsole"

import type { Reader } from "@/data/consoleCommands"
import type { Viewer } from "@/data/session"

const VIEWER: Viewer = {
  handle: "ada",
  signInAvailable: true,
  mode: "visitor",
  source: "oauth",
  expiresAt: Date.now() + 3_600_000,
}

const RECAP = {
  summary: {
    me: { sessions: 12, checkpoints: 814, tokens: 99_739_610 },
    repoCount: 4,
    activeDays: 9,
  },
  agents: {},
  daily: [],
}

function open(reader: Reader = vi.fn(async () => RECAP) as Reader, onClose = vi.fn()) {
  const result = render(
    <CommandConsole
      viewer={VIEWER}
      timezone="America/Los_Angeles"
      open
      onClose={onClose}
      reader={reader}
    />,
  )
  return { ...result, onClose }
}

async function type(command: string) {
  const user = userEvent.setup()
  await user.type(screen.getByLabelText("Command"), `${command}{Enter}`)
  return user
}

describe("the command console", () => {
  it("draws nothing at all while it is closed", () => {
    render(
      <CommandConsole
        viewer={VIEWER}
        timezone="UTC"
        open={false}
        onClose={vi.fn()}
        reader={vi.fn()}
      />,
    )
    expect(screen.queryByTestId("command-console")).not.toBeInTheDocument()
  })

  it("opens focused, so a terminal does not have to be clicked before it can be typed in", () => {
    open()
    expect(screen.getByLabelText("Command")).toHaveFocus()
  })

  it("prompts with the handle whose year is being read", () => {
    open()
    expect(screen.getByText(/ada ~/)).toBeInTheDocument()
  })

  it("echoes what was run and prints what came back", async () => {
    open()
    await type("entire recap")
    await waitFor(() => expect(screen.getByText("entire recap")).toBeInTheDocument())
    expect(screen.getByTestId("console-transcript").textContent).toContain("99,739,610")
  })

  it("asks the Worker, not Entire: every read is a same-origin path", async () => {
    const reader = vi.fn(async () => RECAP) as Reader
    open(reader)
    await type("entire recap")
    await waitFor(() => expect(reader).toHaveBeenCalled())
    expect(vi.mocked(reader).mock.calls[0]![0]).toMatch(/^\/api\//)
  })

  it("completes a command from a unique prefix on Tab", async () => {
    const user = userEvent.setup()
    open()
    const field = screen.getByLabelText("Command")
    await user.type(field, "entire rec")
    await user.tab()
    expect(field).toHaveValue("entire recap")
  })

  it("prints the candidates instead of guessing when a prefix matches several", async () => {
    const user = userEvent.setup()
    open()
    await user.type(screen.getByLabelText("Command"), "entire auth")
    await user.tab()
    expect(screen.getByText(/entire auth status/)).toBeInTheDocument()
    expect(screen.getByText(/entire auth logout/)).toBeInTheDocument()
    // Nothing was chosen for them.
    expect(screen.getByLabelText("Command")).toHaveValue("entire auth")
  })

  it("walks back through what was run, the way a shell does", async () => {
    open()
    const user = await type("help")
    const field = screen.getByLabelText("Command")
    await waitFor(() => expect(field).toHaveValue(""))
    await user.keyboard("{ArrowUp}")
    expect(field).toHaveValue("help")
    await user.keyboard("{ArrowDown}")
    expect(field).toHaveValue("")
  })

  it("empties the transcript on clear, including the banner it opened with", async () => {
    open()
    await type("help")
    await waitFor(() => expect(screen.getByText(/entire recap/)).toBeInTheDocument())
    await type("clear")
    await waitFor(() =>
      expect(screen.getByTestId("console-transcript").textContent).not.toMatch(/entire recap/),
    )
  })

  /**
   * Regression, and it is asserted mid-read rather than after, on purpose.
   *
   * The field used to carry `disabled={busy}`. A real browser blurs a field the moment it is
   * disabled and does not hand the focus back when it re-enables, so the pane took one command
   * and silently ignored everything typed after it. jsdom does not blur on disable, so a test
   * that waits for the read to finish and then types passes against the bug. What can be
   * checked here is the property the browser reacts to: while a read is in flight the field
   * must still be enabled and still hold the focus.
   */
  it("stays enabled and focused while a read is in flight", async () => {
    let release: (value: unknown) => void = () => {}
    const held = new Promise((resolve) => {
      release = resolve
    })
    const reader = vi.fn(async () => {
      await held
      return RECAP
    }) as Reader

    open(reader)
    await type("entire recap")
    await waitFor(() => expect(reader).toHaveBeenCalled())

    const field = screen.getByLabelText("Command")
    expect(field).toBeEnabled()
    expect(field).toHaveFocus()
    expect(screen.getByText("reading...")).toBeInTheDocument()

    release(RECAP)
    await waitFor(() =>
      expect(screen.getByTestId("console-transcript").textContent).toContain("99,739,610"),
    )
  })

  it("closes on Escape", async () => {
    const user = userEvent.setup()
    const { onClose } = open()
    await user.type(screen.getByLabelText("Command"), "{Escape}")
    expect(onClose).toHaveBeenCalled()
  })

  it("prints a refusal rather than failing when a read does not come back", async () => {
    const reader = vi.fn(async () => {
      throw new TypeError("fetch failed")
    }) as Reader
    open(reader)
    await type("entire recap")
    await waitFor(() =>
      expect(screen.getByText("That read did not come back.")).toBeInTheDocument(),
    )
  })
})
