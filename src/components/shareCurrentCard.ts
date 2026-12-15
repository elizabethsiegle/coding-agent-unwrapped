import { domToBlob } from "modern-screenshot"
import { UNWRAPPED_YEAR } from "../data/unwrappedYear"

function makeButton(text: string, action: () => void) {
  const button = document.createElement("button")
  button.type = "button"
  button.textContent = text
  button.addEventListener("click", action)
  return button
}

async function cardImage(slide: HTMLElement, title: string, period: string): Promise<Blob> {
  const poster = slide.querySelector<HTMLCanvasElement>("canvas:not([hidden])")
  if (poster)
    return new Promise((resolve, reject) =>
      poster.toBlob(
        (blob) => (blob ? resolve(blob) : reject(Error("PNG unavailable"))),
        "image/png",
      ),
    )

  const stage = document.createElement("div")
  stage.className = "card-export-stage"
  stage.inert = true
  const paper = document.createElement("div")
  paper.className = "card-export-paper"
  const header = document.createElement("header")
  const imprint = document.createElement("strong")
  imprint.textContent = "Entire"
  const edition = document.createElement("span")
  edition.textContent = "Coding Agent Unwrapped"
  header.append(imprint, edition)
  const content =
    slide.querySelector(".poster-composer .recap-poster") ??
    slide.querySelector(".recap-content, .inner") ??
    slide
  const body = document.createElement("div")
  body.className = "card-export-content"
  for (const child of content.children) body.append(child.cloneNode(true))
  body
    .querySelectorAll(
      "[data-export-omit], .proof, [data-testid='card-proof'], .restart, .rhythm-picker, .eyebrow, .blazemark",
    )
    .forEach((el) => el.remove())
  // A line break set for the phone slide should not dictate the width of a printed headline.
  body.querySelectorAll(".big br, .huge br").forEach((br) => br.replaceWith(" "))
  // The standalone deck animates counts on entry. Its PNG always shows the final figure.
  body.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
    const unit = el.querySelector("small")
    el.textContent = el.dataset.count ?? ""
    if (unit) el.append(unit)
  })
  body.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"))
  const footer = document.createElement("footer")
  const label = document.createElement("span")
  label.textContent = title
  const date = document.createElement("span")
  date.textContent = slide.querySelector(".rhythm-plot, .word-ranks")
    ? UNWRAPPED_YEAR + " recap"
    : period
  footer.append(label, date)
  paper.append(header, body, footer)
  stage.append(paper)
  document.body.append(stage)
  try {
    return await domToBlob(paper, {
      scale: 2,
      font: false,
      timeout: 5000,
    })
  } finally {
    stage.remove()
  }
}

export function shareCurrentCard(slide: HTMLElement, title: string, period: string) {
  if (document.querySelector("dialog.card-share-dialog[open]")) return
  const dialog = document.createElement("dialog")
  dialog.className = "card-share-dialog"
  dialog.setAttribute("aria-label", "Share " + title)
  const heading = document.createElement("h2")
  heading.textContent = "Share " + title
  const preview = document.createElement("img")
  preview.alt = title + " card preview"
  preview.hidden = true
  const status = document.createElement("p")
  status.setAttribute("role", "status")
  status.textContent = "Preparing image…"
  const actions = document.createElement("div")
  actions.className = "card-share-actions"
  const close = makeButton("Close", () => dialog.close())
  const toolbar = document.createElement("header")
  toolbar.append(heading, close)
  dialog.append(toolbar, preview, status, actions)
  document.body.append(dialog)
  let url: string | undefined
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove()
      if (url) URL.revokeObjectURL(url)
    },
    { once: true },
  )
  dialog.showModal()
  void cardImage(slide, title, period)
    .then((blob) => {
      if (!dialog.open) return
      const file = new File(
        [blob],
        "unwrapped-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + ".png",
        { type: "image/png" },
      )
      url = URL.createObjectURL(blob)
      preview.src = url
      preview.hidden = false
      status.textContent = ""
      let canShare = false
      try {
        canShare = navigator.canShare?.({ files: [file] }) ?? false
      } catch {
        canShare = false
      }
      if (canShare) {
        actions.append(
          makeButton("Share image", async () => {
            try {
              await navigator.share({ title, files: [file] })
              status.textContent = "Shared."
            } catch (error) {
              if (!(error instanceof DOMException && error.name === "AbortError"))
                status.textContent = "Sharing failed. You can download the PNG."
            }
          }),
        )
      }
      if (typeof ClipboardItem === "function" && navigator.clipboard?.write) {
        actions.append(
          makeButton("Copy image", async () => {
            try {
              await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })])
              status.textContent = "Image copied."
            } catch {
              status.textContent = "Could not copy the image. You can download the PNG."
            }
          }),
        )
      }
      const download = document.createElement("a")
      download.href = url
      download.download = file.name
      download.textContent = "Download PNG"
      actions.append(download)
    })
    .catch(() => {
      if (dialog.open) status.textContent = "Could not prepare this image. Close and try again."
    })
}
