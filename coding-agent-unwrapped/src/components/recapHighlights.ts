import type { SkillCount } from "../data/unwrappedPersona"
import type { WordCount } from "../data/wordAnalysis"
import type { ShareRow } from "./shareFields"

export function posterHighlight(cells: ShareRow[]) {
  // Read only the visible rows so hiding a count also removes jokes derived from it.
  const count = (label: string) => Number(cells.find((row) => row.label === label)?.value)
  const sessions = count("Sessions")
  const drafts = count("Checkpoints") / sessions
  if (sessions >= 2 && Number.isFinite(drafts) && drafts >= 2) {
    return {
      lead: "Saved as",
      title: `final_final_v${Math.round(drafts)}`,
      caption: `${drafts.toLocaleString("en", { maximumFractionDigits: 1 })} checkpoints per session.`,
    }
  }
  const repos = count("Repos")
  if (repos >= 10) {
    return {
      lead: "Just one",
      title: "more repo.",
      caption: `${repos.toLocaleString("en")} repositories later.`,
    }
  }
  return null
}

export function planningMatchup(skills: SkillCount[]) {
  const calls = (name: string) =>
    skills.reduce(
      (total, entry) => (entry.skill.split(":").at(-1) === name ? total + entry.count : total),
      0,
    )
  const writing = calls("writing-plans")
  const executing = calls("executing-plans")
  if (executing < 1 || writing < 2 * executing) return null
  return {
    headline: "We should plan the rematch.",
    detail: `Writing plans beat executing plans, ${writing.toLocaleString("en")} skill calls to ${executing.toLocaleString("en")}.`,
  }
}

export function wordsHeadline(words: WordCount[]) {
  const first = words[0]
  if (!first || first.sessions < 3) return "In your own words."
  if (first.term === "commit and push") return "Those three little words."
  return first.term.includes(" ") ? "Apparently I have a catchphrase." : "In your own words."
}

export function nightHighlight(hours: number[], period: string, timezone: string) {
  const quiet = hours.indexOf(0)
  if (
    hours.length !== 24 ||
    quiet < 0 ||
    quiet > 5 ||
    hours.filter((value) => value > 0).length !== 23
  )
    return null
  const hour = String(quiet).padStart(2, "0")
  const clock = quiet === 0 ? "midnight" : `${quiet} a.m.`
  return {
    headline: `Even my terminal takes ${clock} off.`,
    detail: `Contributions in 23 of the 24 clock hours. The one quiet hour was ${hour}:00–${hour}:59 (${timezone}, ${period}).`,
  }
}
