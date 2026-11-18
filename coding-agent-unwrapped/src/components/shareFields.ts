import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { trailTotal } from "@/data/unwrappedTrails"

import { hourLabel } from "./cards/CardFrame"

/**
 * The export boundary.
 *
 * The deck is private to the person reading it, so its cards may name repositories and trails.
 * A share image is posted in public, so whatever reaches it is public forever. Every value this
 * module emits is therefore a count, a date, the handle, or one of the fixed persona titles.
 * Repository names, project names, trail titles, prompt text and session titles have no path
 * into a row here, whatever the toggles say.
 *
 * `persona.why` in particular is off limits: it describes trail contents ("three of them just
 * changing a background colour"), so only `persona.title` and a counts-only line are emitted.
 *
 * Keeping this in a pure function rather than in the component is the point. A guard inside
 * `ShareComposer` only protects `ShareComposer`; a guard here is covered by shareFields.test.ts
 * and protects every future caller.
 */
export type ShareFieldId =
  "handle" | "checkpoints" | "activeDays" | "trails" | "streak" | "repos" | "peakHour" | "persona"

export interface ShareField {
  id: ShareFieldId
  label: string
  defaultOn: boolean
}

export interface ShareRow {
  label: string
  value: string
}

/**
 * Row labels, exported so the composer can place a row without re-deriving it from the profile.
 * `trails` and `trailsPartial` are two labels for one field: the partial one is used when the
 * trail list came back as a bounded first page.
 */
export const SHARE_LABELS = {
  handle: "Handle",
  checkpoints: "Checkpoints",
  activeDays: "Active days",
  trails: "Trails",
  trailsPartial: "Trails so far",
  streak: "Longest streak",
  repos: "Repos",
  peakHour: "Peak hour",
  persona: "Persona",
  personaBasis: "Measured from",
  window: "Covered window",
} as const

/**
 * One toggle per stat, in the order they appear in the composer.
 *
 * Everything here is a bare count, so everything defaults on, with one exception: the peak hour
 * carries the IANA zone the hours were read in, which says roughly where someone is as well as
 * when they work. That one starts off and is switched on deliberately. The handle starts on,
 * because it is the person's own name on their own card, and the toggle is there so they can take
 * it off before posting.
 */
export const SHARE_FIELDS: ShareField[] = [
  { id: "handle", label: "Handle", defaultOn: true },
  { id: "checkpoints", label: "Checkpoints", defaultOn: true },
  { id: "activeDays", label: "Active days", defaultOn: true },
  { id: "streak", label: "Longest streak", defaultOn: true },
  { id: "repos", label: "Repos", defaultOn: true },
  { id: "trails", label: "Trails", defaultOn: true },
  { id: "persona", label: "Persona", defaultOn: true },
  { id: "peakHour", label: "Peak hour and time zone", defaultOn: false },
]

function dayCount(days: number): string {
  return days === 1 ? "1 day" : `${days} days`
}

/**
 * The peak hour's label, qualified with the span its hours were actually measured over.
 *
 * /me/activity covers a shorter window than recap, so on most accounts the hour rows start later
 * than the window printed in the footer. Every card in the deck says so; an export that did not
 * would assert the wrong basis by juxtaposition, which is the whole thing the window row exists
 * to prevent. The qualifier appears only when the two spans genuinely differ.
 */
export function peakHourLabel(profile: UnwrappedProfile): string {
  if (profile.hoursWindowLabel === profile.windowLabel) return SHARE_LABELS.peakHour
  const since = profile.hoursWindowLabel.split(" to ")[0] ?? ""
  return since === "" ? SHARE_LABELS.peakHour : `${SHARE_LABELS.peakHour}, since ${since}`
}

/**
 * Rows for the composed image, in reading order, ending with the covered window.
 *
 * The window is carried whatever the toggles say. The product ships in December over a window
 * that starts in April, so an image that omits its dates implies a full calendar year it cannot
 * support. A row is dropped whenever the figure behind it is absent rather than zero, so an
 * account with no tracked activity states that instead of exporting a card of zeros.
 */
export function buildSharePayload(
  profile: UnwrappedProfile,
  enabled: Set<ShareFieldId>,
): ShareRow[] {
  const { calendar, hours, persona, totals, trails, window } = profile
  const activeDays = window?.activeDays ?? 0
  const rows: ShareRow[] = []

  if (enabled.has("handle") && profile.handle !== "") {
    rows.push({ label: SHARE_LABELS.handle, value: profile.handle })
  }

  if (enabled.has("checkpoints") && totals.checkpoints > 0) {
    rows.push({ label: SHARE_LABELS.checkpoints, value: String(totals.checkpoints) })
  }

  if (enabled.has("activeDays") && activeDays > 0) {
    rows.push({ label: SHARE_LABELS.activeDays, value: String(activeDays) })
  }

  if (enabled.has("streak") && calendar.streak !== null && calendar.streak.days > 0) {
    rows.push({ label: SHARE_LABELS.streak, value: dayCount(calendar.streak.days) })
  }

  if (enabled.has("repos") && totals.repos > 0) {
    rows.push({ label: SHARE_LABELS.repos, value: String(totals.repos) })
  }

  // Phase counts, never titles. When the trail list may be truncated the row is kept and its
  // label says so, because a row that silently disappears reads as a bug and a count presented
  // flat would read as a definitive total. The denominator is every phase, closed included:
  // this one goes on a public image, so a short denominator is a public wrong number.
  const trailsCounted = trailTotal(trails.phases)
  if (enabled.has("trails") && trailsCounted > 0) {
    rows.push({
      label: trails.isPartial ? SHARE_LABELS.trailsPartial : SHARE_LABELS.trails,
      value: `${trails.phases.complete} of ${trailsCounted} complete`,
    })
  }

  // `hours.peakHour` is 0 for an empty hour record, which would print as a confident midnight.
  if (enabled.has("peakHour") && !hours.isEmpty) {
    rows.push({
      label: peakHourLabel(profile),
      value: `${hourLabel(hours.peakHour)} ${profile.timezone}`,
    })
  }

  // The title is from a fixed set. The line under it is counts only: `persona.why` names what
  // the trails were about and must never be exported.
  if (enabled.has("persona") && persona.title !== "" && totals.checkpoints > 0) {
    rows.push({ label: SHARE_LABELS.persona, value: persona.title })
    // That line repeats the checkpoint and active-day figures verbatim, and it is painted into
    // the downloaded PNG. Switching either count off and leaving the persona on therefore
    // exported the exact number the toggle was turned off to withhold. The caption is only
    // drawn when both counts are themselves on the card.
    const countsAreShown = enabled.has("checkpoints") && enabled.has("activeDays")
    if (countsAreShown && activeDays > 0) {
      rows.push({
        label: SHARE_LABELS.personaBasis,
        value: `${totals.checkpoints} checkpoints over ${activeDays} active ${activeDays === 1 ? "day" : "days"}`,
      })
    }
  }

  rows.push({ label: SHARE_LABELS.window, value: profile.windowLabel })
  return rows
}
