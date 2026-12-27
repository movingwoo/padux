import { defineConfig, type ViteDevServer, type PreviewServer } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { readFileSync, existsSync } from "node:fs"
import { buildVersion } from "./scripts/build-version.ts"
import { setHeaders } from "./scripts/headers.ts"
import pins from "./scripts/pins.json" with { type: "json" }

function serveHeaders(server: ViteDevServer | PreviewServer) {
  server.middlewares.use((request, response, next) => {
    setHeaders(response, request.url?.split("?")[0] ?? "/")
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
    __PRODUCT_VERSION__: JSON.stringify(buildVersion) ?? "undefined",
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
