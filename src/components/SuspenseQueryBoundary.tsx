import { QueryErrorResetBoundary } from "@tanstack/react-query"
import { Component, Suspense, type ErrorInfo, type ReactNode } from "react"

interface BoundaryProps {
  children: ReactNode
  onReset: () => void
  renderError: (error: Error, retry: () => void) => ReactNode
  shouldLog: (error: Error) => boolean
}

class ErrorBoundary extends Component<BoundaryProps, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Left in on purpose: a deck that fails for a visitor is something to be able to diagnose
    // from their console, and there is no telemetry sink on this origin to send it to. An
    // answer the deck expected is not one of those, so the caller gets to say which is which.
    if (!this.props.shouldLog(error)) return
    console.error("Unwrapped failed to render", error, info.componentStack)
  }

  retry = () => {
    this.props.onReset()
    this.setState({ error: null })
  }

  render() {
    if (this.state.error) return this.props.renderError(this.state.error, this.retry)
    return this.props.children
  }
}

/**
 * Suspense plus an error boundary wired to React Query's reset, so "Try again" actually
 * refetches instead of re-throwing the cached rejection.
 */
export function SuspenseQueryBoundary({
  children,
  pendingFallback,
  renderError,
  shouldLog = () => true,
}: {
  children: ReactNode
  pendingFallback: ReactNode
  renderError: (error: Error, retry: () => void) => ReactNode
  /** False for an error the page renders on purpose, so it is not logged as a crash. */
  shouldLog?: (error: Error) => boolean
}) {
  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <ErrorBoundary onReset={reset} renderError={renderError} shouldLog={shouldLog}>
          <Suspense fallback={pendingFallback}>{children}</Suspense>
        </ErrorBoundary>
      )}
    </QueryErrorResetBoundary>
  )
}
