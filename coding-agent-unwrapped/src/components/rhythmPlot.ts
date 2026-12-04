export interface RhythmSeries {
  interval: "hour" | "month"
  title: string
  unit: string
  period: string
  points: { label: string; value: number }[]
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

export function mountRhythmPlot(root: HTMLElement, series: RhythmSeries[]) {
  const available = series.filter((s) => s.points.length)
  root.replaceChildren()
  if (!available.length) return
  const picker = element("div", "rhythm-picker")
  picker.setAttribute("role", "group")
  picker.setAttribute("aria-label", "Chart view")
  picker.dataset.exportOmit = ""
  const figure = element("figure", "rhythm-plot")
  root.append(picker, figure)

  function show(s: RhythmSeries) {
    Array.from(picker.children).forEach((el, i) =>
      el.setAttribute("aria-pressed", String(available[i] === s)),
    )
    const title = element("figcaption", "rhythm-title", s.title)
    const period = element("p", "rhythm-period", s.period)
    const plot = element("div", "rhythm-body")
    const peak = Math.max(...s.points.map((p) => p.value))
    const step = Math.max(1, Math.pow(10, Math.floor(Math.log10(Math.max(peak, 1)))) / 4)
    const ceiling = Math.max(2, 2 * step * Math.ceil(peak / (2 * step)))
    const y = element("div", "rhythm-scale")
    y.setAttribute("aria-hidden", "true")
    for (const n of [ceiling, ceiling / 2, 0]) y.append(element("span", "", n.toLocaleString("en")))
    const bars = element("div", "rhythm-bars")
    const axis = element("div", "rhythm-axis")
    axis.setAttribute("aria-hidden", "true")
    const readout = element("p", "rhythm-readout")
    readout.setAttribute("aria-live", "polite")
    function select(i: number) {
      const point = s.points[i]!
      Array.from(bars.children).forEach((bar, k) => {
        bar.setAttribute("aria-pressed", String(k === i))
        ;(bar as HTMLButtonElement).tabIndex = k === i ? 0 : -1
      })
      const label = point.value === peak && peak > 0 ? " · peak" : ""
      readout.textContent = `${point.label} · ${point.value.toLocaleString("en")} ${s.unit}${label}`
    }
    const hourly = s.interval === "hour"
    s.points.forEach((point, i) => {
      const button = element("button", "rhythm-bar")
      button.type = "button"
      const name = `${point.label} · ${point.value} ${s.unit}`
      button.title = name
      button.setAttribute("aria-label", name)
      const ink = element("span")
      ink.style.height = (100 * point.value) / ceiling + "%"
      button.append(ink)
      button.addEventListener("focus", () => select(i))
      button.addEventListener("click", () => select(i))
      button.addEventListener("pointerenter", (event) => {
        if (event.pointerType === "mouse") select(i)
      })
      button.addEventListener("keydown", (event) => {
        const position = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: s.points.length - 1 }[
          event.key
        ]
        if (position === undefined) return
        event.preventDefault()
        event.stopPropagation()
        const target = Math.min(s.points.length - 1, Math.max(0, position))
        ;(bars.children[target] as HTMLButtonElement).focus()
      })
      bars.append(button)
      const tick = hourly
        ? [0, 6, 12, 18, 23].includes(i)
          ? point.label.slice(0, 2)
          : ""
        : point.label
      axis.append(element("span", "", tick))
    })
    plot.append(y, bars)
    figure.replaceChildren(title, period, plot, axis, readout)
    select(s.points.findIndex((p) => p.value === peak))
  }
  available.forEach((s) => {
    const button = element("button", "", s.interval === "month" ? "By month" : "By hour")
    button.type = "button"
    button.addEventListener("click", () => show(s))
    picker.append(button)
  })
  picker.hidden = available.length < 2
  show(available[0]!)
}
