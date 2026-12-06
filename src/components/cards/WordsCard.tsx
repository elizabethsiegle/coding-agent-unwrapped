import { useState } from "react"

import recorded from "@/data/recordedWords.json"
import type { WordAnalysis } from "@/data/wordAnalysis"
import { request } from "@/lib/api/client"

import { wordsHeadline } from "../recapHighlights"
import { CardFrame, Headline, Sub, type UnwrappedCardProps } from "./CardFrame"

export function WordsCard({ profile, personal = false }: UnwrappedCardProps) {
  const snapshot =
    !personal && profile.handle.replace(/^@/, "").toLowerCase() === "elizabethsiegle"
      ? recorded
      : null
  const [live, setLive] = useState<WordAnalysis | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const data = live ?? snapshot
  async function analyze() {
    setLoading(true)
    setError("")
    try {
      setLive(await request<WordAnalysis>("/api/words", { method: "POST" }))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The analysis could not load.")
    } finally {
      setLoading(false)
    }
  }
  const coverage = data?.sessions
    ? [
        data.turns ? `${data.turns} user messages` : "",
        data.excerpts ? `${data.excerpts} prompt excerpts` : "",
      ]
        .filter(Boolean)
        .join(" and ") + ` across ${data.sessions} sessions · ${data.since} to ${data.until}.`
    : ""
  return (
    <CardFrame
      label="Words"
      index={5}
      mark="circle"
      colour="blue"
      proof={
        <span data-testid="words-proof">
          {data?.model
            ? "Llama selected these expressions and described a pattern in how you use them."
            : "Counts use the words in your session prompts."}
        </span>
      }
    >
      <Headline>
        {data?.words.length ? wordsHeadline(data.words) : "Your session vocabulary."}
      </Headline>
      {data?.words.length ? (
        <ol className="word-ranks">
          {data.words.map((w) => (
            <li key={w.term}>
              <strong>{w.term}</strong>
              <span>
                {w.count} uses · {w.sessions} {w.sessions === 1 ? "session" : "sessions"}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <Sub>
          {data
            ? "No repeated terms were found in the available prompts."
            : personal
              ? "Find the expressions you repeat in your coding sessions."
              : "Sign in with your own Entire account to analyze your session prompts."}
        </Sub>
      )}
      {data?.observation && <Sub>{data.observation}</Sub>}
      {coverage && (
        <p className="text-note text-muted">
          {live ? "Your recent prompts" : "Recorded analysis"} · {coverage}
        </p>
      )}
      {data && data.words.length > 0 && !data.model ? (
        <p className="text-note text-muted">
          Measured frequencies. The model analysis is unavailable.
        </p>
      ) : null}
      {personal && (
        <div data-export-omit="" className="word-action">
          <button className="pass-button" type="button" disabled={loading} onClick={analyze}>
            {loading ? "Analyzing…" : data ? "Analyze my recent prompts" : "Analyze my words"}
          </button>
          <p className="text-note text-muted">
            Workers AI receives repeated terms and counts. Session text stays with the recap
            service.
          </p>
        </div>
      )}
      {error && (
        <p data-export-omit="" role="alert">
          {error}
        </p>
      )}
    </CardFrame>
  )
}
