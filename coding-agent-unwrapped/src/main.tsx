import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import { App } from "./App"
import "./styles.css"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // The year is finished. Nothing here changes while somebody is reading it, so refetching
      // on every window focus would spend the Worker's upstream budget for no new figures.
      refetchOnWindowFocus: false,
      retry: 1,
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
