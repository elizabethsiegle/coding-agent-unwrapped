import { exportPKCS8, generateKeyPair } from "jose"

export async function rsaKey(modulusLength = 3072) {
  const { privateKey, publicKey } = await generateKeyPair("RS256", {
    extractable: true,
    modulusLength,
  })
  return { pem: await exportPKCS8(privateKey), publicKey }
}
let primary: ReturnType<typeof rsaKey> | undefined
export const assertionKeys = () => (primary ??= rsaKey())
