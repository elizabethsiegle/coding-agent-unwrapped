import { exportPKCS8, generateKeyPair } from "jose"
import type { AssertionAlg } from "./tickets"

export async function rsaKey(modulusLength = 3072) {
  const { privateKey, publicKey } = await generateKeyPair("RS256", {
    extractable: true,
    modulusLength,
  })
  return { pem: await exportPKCS8(privateKey), publicKey }
}
export async function ed25519Key() {
  const { privateKey, publicKey } = await generateKeyPair("EdDSA", {
    crv: "Ed25519",
    extractable: true,
  })
  return { pem: await exportPKCS8(privateKey), publicKey }
}
let primary: ReturnType<typeof rsaKey> | undefined
export const assertionKeys = () => (primary ??= rsaKey())
let edwards: ReturnType<typeof ed25519Key> | undefined
export const assertionKeysFor = (alg: AssertionAlg) =>
  alg === "EdDSA" ? (edwards ??= ed25519Key()) : assertionKeys()
