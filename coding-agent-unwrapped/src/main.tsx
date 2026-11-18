import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App, isUnsupportedHandle } from "./App"
import { ApiError } from "./lib/api/client"
import "./styles.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The year is finished. Nothing here changes while somebody is reading it, so refetching
      // on every window focus would spend the Worker's upstream budget for no new figures.
      refetchOnWindowFocus: false,
      // Retry a connection that dropped, never an answer the server chose. A 501 for an
      // unsupported handle and a 401 for an expired token are both settled questions: asking
      // again spends another upstream read to be told the same thing.
      retry: (failureCount, error) => {
        if (isUnsupportedHandle(error)) return false
        if (error instanceof ApiError && error.status < 500) return false
        return failureCount < 1
      },
    },
  },
})

const root = document.getElementById("root")
if (!root) throw new Error("No #root element to mount into")

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
