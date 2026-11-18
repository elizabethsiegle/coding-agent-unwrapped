const compactNumberFormatter = new Intl.NumberFormat("en", {
  notation: "compact",
  compactDisplay: "short",
  maximumFractionDigits: 1,
})

/**
 * Compact display number.
 * @example formatNumber(1234) // "1.2K"
 * @example formatNumber(98103846) // "98.1M"
 */
export function formatNumber(num: number): string {
  return compactNumberFormatter.format(num)
}
