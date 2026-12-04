import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App, needsSignIn } from "./App"
import { ApiError } from "./lib/api/client"
import "./styles.css"
import "./recap-pass.css"
import "./components/buildFooter.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The year is finished. Nothing here changes while somebody is reading it, so refetching
      // on every window focus would spend the Worker's upstream budget for no new figures.
      refetchOnWindowFocus: false,
      // Retry a connection that dropped, never an answer the server chose. A 401 asking for a
      // sign-in is a settled question: asking again spends another round trip to be told the
      // same thing, and the page already offers the way out.
      retry: (failureCount, error) => {
        if (needsSignIn(error)) return false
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
