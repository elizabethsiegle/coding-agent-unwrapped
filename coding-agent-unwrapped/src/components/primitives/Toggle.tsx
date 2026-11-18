export interface ToggleProps {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  "aria-label"?: string
}

/**
 * A switch, built on a real `role="switch"` button so screen readers and keyboards get it for
 * free. The share composer drives every field through this, and each one is individually
 * labelled, so the control itself carries no visible text.
 */
export function Toggle({ checked, onChange, disabled = false, ...rest }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={rest["aria-label"]}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={
        `relative inline-flex h-5 w-9 shrink-0 items-center border transition-colors ` +
        `focus-visible:outline-2 focus-visible:outline-offset-2 ` +
        `focus-visible:outline-[var(--text-default)] ` +
        `disabled:pointer-events-none disabled:opacity-40 ` +
        (checked
          ? "border-transparent bg-[var(--text-default)]"
          : "border-default bg-[var(--surface-muted)]")
      }
    >
      <span
        aria-hidden="true"
        className={
          `size-3.5 bg-[var(--surface-raised)] transition-transform ` +
          (checked ? "translate-x-[1.125rem]" : "translate-x-0.5")
        }
      />
    </button>
  )
}
