import { defineConfig, type ViteDevServer, type PreviewServer } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { readFileSync, existsSync } from "node:fs"
import pins from "./scripts/pins.json" with { type: "json" }

const headers = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-cache",
}
// The first network visit must be able to register a worker before Safari enters isolation.
// The worker adds isolation to the actual app, including its first pre-install navigation.
function serveHeaders(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, response, next) => {
    const path = request.url?.split("?")[0]
    for (const [name, value] of Object.entries(headers)) {
      if (
        (path === "/" || path === "/index.html" || path === "/sw.js" || path === "/prepare.html") &&
        (name === "Cross-Origin-Opener-Policy" || name === "Cross-Origin-Embedder-Policy")
      )
        continue
      response.setHeader(name, value)
    }
    if (path?.startsWith("/updates/")) response.setHeader("Cache-Control", "no-store")
    next()
  })
}
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    { name: "padux-headers", configureServer: serveHeaders, configurePreviewServer: serveHeaders },
  ],
  appType: "mpa",
  define: {
    __RELEASE__: Number(process.env.PADUX_RELEASE || pins.release),
    __PUBLIC_KEY__: JSON.stringify(
      existsSync(".cache/public.txt") ? readFileSync(".cache/public.txt", "utf8") : "",
    ),
    __SDK__: JSON.stringify(pins.sdk),
    __WLAND__: JSON.stringify(pins.wland),
  },

  build: {
    target: "es2023",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2600,
    license: { fileName: ".vite/licenses.json" },
  },
  worker: { format: "es" },
})
