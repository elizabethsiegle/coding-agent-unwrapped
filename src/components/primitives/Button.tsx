import type { ButtonHTMLAttributes } from "react"

type Variant = "primary" | "outline"
type Size = "small" | "medium"

const VARIANTS: Record<Variant, string> = {
  primary: "bg-[var(--text-default)] text-[var(--surface-raised)] hover:opacity-90",
  outline:
    "border border-default bg-transparent text-default hover:bg-[var(--surface-muted)] " +
    "hover:border-[var(--border-strong)]",
}

const SIZES: Record<Size, string> = {
  small: "h-8 px-3 text-note",
  medium: "h-9 px-4 text-body",
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
}

/**
 * The deck's only button. Square by design: the signage aesthetic has no rounded corners
 * anywhere, so this does not get one either.
 */
export function Button({
  variant = "primary",
  size = "medium",
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={
        `inline-flex shrink-0 items-center justify-center gap-2 font-text font-medium ` +
        `whitespace-nowrap transition-[opacity,background-color,border-color] ` +
        `focus-visible:outline-2 focus-visible:outline-offset-2 ` +
        `focus-visible:outline-[var(--text-default)] ` +
        `disabled:pointer-events-none disabled:opacity-40 ` +
        `${VARIANTS[variant]} ${SIZES[size]} ${className}`
      }
      {...props}
    />
  )
}
