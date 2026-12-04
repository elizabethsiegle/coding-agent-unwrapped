import { fileURLToPath, URL } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: { outDir: "dist", sourcemap: false },
  server: {
    // `npm run dev` serves the SPA; API calls go to the Worker on 8787 (`npx wrangler dev`).
    proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: true } },
  },
})
