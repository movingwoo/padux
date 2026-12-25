import type { ServerResponse } from "node:http"
import { isolation } from "../src/core/http.ts"

// The first network visit must be able to register a worker before Safari enters isolation.
// The worker adds isolation to the actual app, including its first pre-install navigation.
export function setHeaders(response: ServerResponse, path: string) {
  const first = ["/", "/index.html", "/prepare.html", "/sw.js"].includes(path)
  for (const [name, value] of Object.entries(isolation)) {
    if (first && (name === "Cross-Origin-Opener-Policy" || name === "Cross-Origin-Embedder-Policy")) continue
    response.setHeader(name, value)
  }
  response.setHeader("Referrer-Policy", "no-referrer")
  response.setHeader("Cache-Control", path.startsWith("/updates/") ? "no-store" : "no-cache")
}
