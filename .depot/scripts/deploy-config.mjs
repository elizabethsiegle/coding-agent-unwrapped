import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { experimental_readRawConfig } from "wrangler"

const OVERLAY_KEYS = ["vars", "ai", "kv_namespaces"]

function mergeKvNamespaces(envName, existing = [], overlayEntries) {
  const merged = existing.map((entry) => ({ ...entry }))
  for (const { binding, id } of overlayEntries) {
    if (!binding || !id) {
      throw new Error(
        `overlay kv_namespaces entry for "${binding}" in "${envName}" needs both binding and id`,
      )
    }
    const current = merged.find((entry) => entry.binding === binding)
    if (!current) {
      merged.push({ binding, id })
    } else if (current.id && current.id !== id) {
      throw new Error(
        `kv binding ${binding} in "${envName}" already has id ${current.id}; overlay says ${id}`,
      )
    } else {
      current.id = id
    }
  }
  return merged
}

export function applyOverlay(rawConfig, envName, overlay) {
  const config = structuredClone(rawConfig)
  if (!Object.hasOwn(config.env ?? {}, envName))
    throw new Error(`unknown env "${envName}": no env.${envName} block in the config`)
  const target = config.env[envName]

  for (const key of Object.keys(overlay)) {
    if (!OVERLAY_KEYS.includes(key)) {
      throw new Error(`unsupported overlay key "${key}" (allowed: ${OVERLAY_KEYS.join(", ")})`)
    }
  }

  if (overlay.vars) target.vars = { ...target.vars, ...overlay.vars }
  if (overlay.ai) target.ai = { ...target.ai, ...overlay.ai }
  if (overlay.kv_namespaces) {
    target.kv_namespaces = mergeKvNamespaces(envName, target.kv_namespaces, overlay.kv_namespaces)
  }
  return config
}

function main() {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..")
  const [envName, outArg] = process.argv.slice(2)
  const out = outArg ?? join(repoRoot, "wrangler.deploy.json")
  if (envName !== "staging" && envName !== "production") {
    console.error("usage: node .depot/scripts/deploy-config.mjs <staging|production> [out]")
    process.exit(2)
  }

  const { rawConfig } = experimental_readRawConfig({ config: join(repoRoot, "wrangler.jsonc") })
  const overlay = JSON.parse(
    readFileSync(join(repoRoot, ".depot", "deploy", `${envName}.json`), "utf8"),
  )
  writeFileSync(out, `${JSON.stringify(applyOverlay(rawConfig, envName, overlay), null, 2)}\n`)
  console.log(`Wrote ${out} for ${envName}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
