import { readFile, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { build } from "vite"

const root = fileURLToPath(new URL("../", import.meta.url))
const page = new URL("../../sessions-unwrapped/entire-unwrapped.html", import.meta.url)
const entry = fileURLToPath(new URL("./demo-entry.ts", import.meta.url))
const result = await build({
  configFile: false,
  root,
  logLevel: "silent",
  build: {
    write: false,
    lib: { entry, name: "RecapArtwork", formats: ["iife"] },
    target: "es2022",
    minify: "esbuild",
  },
})
const bundle = (Array.isArray(result) ? result[0] : result).output.find(
  (item) => item.type === "chunk",
).code
const styles = await Promise.all(
  ["rhythmPlot", "shareCurrentCard", "buildFooter"].map((name) =>
    readFile(new URL("../src/components/" + name + ".css", import.meta.url), "utf8"),
  ),
)
const license = await readFile(
  new URL("../node_modules/modern-screenshot/LICENSE", import.meta.url),
  "utf8",
)
const html = await readFile(page, "utf8")
const footerTag = /<footer class="build-footer">[\s\S]*?<\/footer>/
const appHtml = await readFile(new URL("../index.html", import.meta.url), "utf8")
const footer = appHtml.match(footerTag)?.[0]
if (!footer || !footerTag.test(html)) throw new Error("Missing build sessions footer")

const updated = html
  .replace(footerTag, () => footer)
  .replace(
    /(<style id="card-tools-styles">)[\s\S]*?(<\/style>)/,
    (_, a, b) => a + "\n" + styles.join("\n") + b,
  )
  .replace(
    /(<script id="poster-renderer">)[\s\S]*?(<\/script>)/,
    (_, a, b) =>
      a +
      "\n/*! modern-screenshot\n" +
      license +
      " */\n" +
      bundle.replace(/<\/script/gi, "<\\/script") +
      b,
  )
await writeFile(page, updated)
