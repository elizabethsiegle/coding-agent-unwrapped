import { useEffect, useId, useMemo, useState } from "react"

import { Button } from "@/components/primitives/Button"
import { Toggle } from "@/components/primitives/Toggle"
import type { UnwrappedProfile } from "@/data/unwrappedProfile"
import { UNWRAPPED_YEAR } from "@/data/unwrappedYear"

import { EXPORT_SIZES, type ExportSizeId } from "./recapArtwork"
import { RecapPoster, usePosterShape, type PosterExport } from "./RecapPoster"
import {
  buildSharePayload,
  SHARE_FIELDS,
  composeCard,
  defaultFields,
  type ShareFieldId,
} from "./shareFields"

/**
 * The composed share image, its per-field privacy toggles and image exports.
 *
 * Rendering approach: a canvas drawn in the page. Nothing about this profile is sent anywhere to
 * produce the image, which is the same reason the toggles exist, and the repo has no image
 * rendering service to call. The preview canvas is also the source of the exported PNG.
 *
 * Everything drawn comes from `buildSharePayload`. This component never reads the profile for a
 * value of its own, so the export boundary stays in one tested place.
 */

const UNAVAILABLE =
  "This browser cannot write the image file, so the download is off. The figures above are the whole card."

// ─── Canvas export ───────────────────────────────────────────────────────────

/**
 * The downloaded file's name. Pulled out of the handler so the year it carries is testable:
 * the file outlives the page it came from, and a PNG named for one year holding another year's
 * figures is the version of this mistake nobody can correct after the fact.
 */
export function exportFilename(sizeLabel: string): string {
  return `unwrapped-${UNWRAPPED_YEAR}-${sizeLabel}.png`
}

/**
 * Whether this browser can hand a PNG to the share sheet.
 *
 * Probed with an empty file rather than assumed from `navigator.share` existing: a browser can
 * have `share` for links and refuse files, and a share button that throws on the one gesture
 * somebody came here to make is worse than no button. Phones answer true, most desktops false,
 * which is the right way round: the sheet is what makes this one tap on the device people
 * actually post from.
 */
export function canShareFiles(): boolean {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    return false
  }
  try {
    return navigator.canShare({ files: [new File([], "unwrapped.png", { type: "image/png" })] })
  } catch {
    return false
  }
}

/** Whether the image can go straight to the clipboard, which is how a desktop posts it. */
export function canCopyImages(): boolean {
  return typeof navigator.clipboard?.write === "function" && typeof ClipboardItem === "function"
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  // Revoking in the same tick as the click aborts the download in Safari and Firefox, which
  // would leave the status line claiming a file that was never written.
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

/**
 * What the status line says before anything has been clicked. It names the way out that is
 * actually best here, so the resting state teaches the quickest route rather than describing
 * pixel dimensions nobody asked about.
 */
export function defaultNote(
  able: { share: boolean; copy: boolean },
  size: { width: number; height: number },
): string {
  const shape = `${size.width} by ${size.height}.`
  if (able.share) return `Share hands it straight to a message or a post. ${shape}`
  if (able.copy) return `Copy, then paste it into a post or a message. ${shape}`
  return `Saved as a PNG you can attach anywhere. ${shape}`
}

// ─── Component ───────────────────────────────────────────────────────────────

export function ShareComposer({ profile }: { profile: UnwrappedProfile }) {
  const [enabled, setEnabled] = useState<Set<ShareFieldId>>(defaultFields)
  const [note, setNote] = useState("")
  const defaultShape = usePosterShape()
  const [selectedSize, setSizeId] = useState<ExportSizeId | null>(null)
  const sizeId = selectedSize ?? defaultShape
  // Composing is a repaint of a 1080px canvas plus a blob encode. Short, but long enough that
  // a second click during it would compose the card twice and hand two files to the sheet.
  const [busy, setBusy] = useState(false)
  // Probed once per mount rather than per render: these never change under a live page, and
  // `canShareFiles` builds a throwaway File to ask.
  const [able] = useState(() => ({ share: canShareFiles(), copy: canCopyImages() }))
  // The faces are waited for here rather than inside the export. Awaiting mid-export would let a
  // toggle flipped during the wait miss the file that was already composed, so the wait happens
  // while the controls are still disabled and the drawing is always the card on screen.
  const [facesReady, setFacesReady] = useState(() => document.fonts?.ready === undefined)
  const headingId = useId()
  const [png, setPng] = useState<PosterExport>("encoding")

  useEffect(() => {
    const ready = document.fonts?.ready
    if (ready === undefined) return
    let live = true
    const wait = async () => {
      // A face that fails to load must not leave a dead button, so a failure counts as ready.
      await ready.catch(() => undefined)
      if (live) setFacesReady(true)
    }
    void wait()
    return () => {
      live = false
    }
  }, [])

  const card = useMemo(() => composeCard(buildSharePayload(profile, enabled)), [profile, enabled])
  const canExport = !profile.isEmpty && facesReady && png !== "encoding"

  function toggle(id: ShareFieldId, on: boolean) {
    setNote("")
    setEnabled((current) => {
      const next = new Set(current)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  /**
   * One composition, three ways out of it. Each action says what happened in the status line,
   * because a share sheet that opens behind the page and a clipboard write that silently fails
   * look identical from here otherwise.
   */
  async function withImage(run: (blob: Blob, file: File) => Promise<string>) {
    if (busy) return
    const size = EXPORT_SIZES[sizeId]
    if (typeof png === "string") {
      setNote(UNAVAILABLE)
      return
    }
    setBusy(true)
    try {
      const file = new File([png], exportFilename(size.label), { type: "image/png" })
      setNote(await run(png, file))
    } catch (error) {
      // Dismissing the share sheet rejects with AbortError. Somebody changing their mind is
      // not a failure and must not be reported as one.
      if (error instanceof DOMException && error.name === "AbortError") setNote("")
      else setNote("That did not go through. The download still will.")
    } finally {
      setBusy(false)
    }
  }

  const shareImage = () =>
    withImage(async (_blob, file) => {
      await navigator.share({
        files: [file],
        title: `Coding Agent Unwrapped ${UNWRAPPED_YEAR}`,
      })
      return "Handed to the share sheet."
    })

  const copyImage = () =>
    withImage(async (blob) => {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
      return "Copied. Paste it straight into a post or a message."
    })

  const downloadImage = () =>
    withImage(async (blob) => {
      const size = EXPORT_SIZES[sizeId]
      saveBlob(blob, exportFilename(size.label))
      return `Saved the ${size.label} image at ${size.width} by ${size.height}.`
    })

  return (
    <div className="poster-composer" data-testid="share-composer">
      <RecapPoster
        card={card}
        size={EXPORT_SIZES[sizeId]}
        onExport={setPng}
        isEmpty={profile.isEmpty}
      />

      {/*
          Folded away by default, and this is a layout decision as much as a visual one. Seven
          toggles were the tallest thing on the card, which pushed the three buttons that
          actually send the image below the fold of an inner scroller. The defaults are already
          the careful ones: every row is a bare count and switched on, the peak hour carries a
          time zone and is switched off. So the common path is to send it, and the uncommon one
          is one click away rather than in the way.
        */}
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-3">
          {/* The shape is chosen once, then every way out of here uses it. Two downloads side by
            side made the size the decision and sharing an afterthought, which is backwards. */}
          <div
            role="group"
            aria-label="Image shape"
            className="flex w-fit border border-subtle font-mono text-note"
          >
            {(Object.keys(EXPORT_SIZES) as ExportSizeId[]).map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={sizeId === id}
                onClick={() => {
                  setSizeId(id)
                  setNote("")
                }}
                className={`px-3 py-1.5 ${
                  sizeId === id
                    ? "bg-[var(--text-default)] text-[var(--surface-raised)]"
                    : "text-muted hover:text-default"
                }`}
              >
                {EXPORT_SIZES[id].label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Offered first where it exists, because on a phone it is the whole job in one tap:
              no file to find, no app to switch to. Absent on desktops that cannot take a file,
              rather than present and throwing. */}
            {able.share ? (
              <Button
                size="small"
                variant="primary"
                disabled={!canExport || busy}
                onClick={shareImage}
              >
                Share
              </Button>
            ) : null}
            {able.copy ? (
              <Button
                size="small"
                variant={able.share ? "outline" : "primary"}
                disabled={!canExport || busy}
                onClick={copyImage}
              >
                Copy image
              </Button>
            ) : null}
            <Button
              size="small"
              variant="outline"
              disabled={!canExport || busy}
              onClick={downloadImage}
            >
              Download
            </Button>
            <p data-testid="share-note" role="status" className="font-text text-note text-muted">
              {note === "" ? defaultNote(able, EXPORT_SIZES[sizeId]) : note}
            </p>
          </div>
        </div>
        <details className="group flex min-w-0 flex-1 flex-col gap-3" aria-labelledby={headingId}>
          <summary
            id={headingId}
            className="cursor-pointer list-none font-text text-legend text-muted hover:text-default"
          >
            What goes in the image
            <span aria-hidden className="pl-2 opacity-60 group-open:hidden">
              +
            </span>
            <span aria-hidden className="hidden pl-2 opacity-60 group-open:inline">
              &minus;
            </span>
          </summary>
          <ul className="mt-3 divide-y divide-subtle border-y border-subtle">
            {SHARE_FIELDS.map((field) => (
              <li key={field.id} className="flex items-center justify-between gap-4 py-1.5">
                <span className="font-mono text-note text-default">{field.label}</span>
                <Toggle
                  checked={enabled.has(field.id)}
                  onChange={(on) => toggle(field.id, on)}
                  disabled={profile.isEmpty}
                  aria-label={`Include ${field.label} in the share image`}
                />
              </li>
            ))}
          </ul>
          <p className="pt-3 font-mono text-note leading-5 text-muted">
            The date range always appears on the card.
          </p>
        </details>
      </div>
    </div>
  )
}
