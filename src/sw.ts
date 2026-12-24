import { readState } from "./core/state.ts"
import { CACHE, key, diskResponse, imageFile, intercept, isolation } from "./core/http.ts"
import { download } from "./core/install.ts"
import { allFiles, type Release } from "./core/release.ts"

const scope = self as unknown as ServiceWorkerGlobalScope
scope.addEventListener("activate", (e) => e.waitUntil(scope.clients.claim()))
scope.addEventListener("fetch", (e) => {
  const req = e.request
  const origin = scope.location.origin
  if (
    req.method === "POST" &&
    req.mode === "same-origin" &&
    req.url === origin + "/__padux/repair" &&
    req.headers.get("X-Padux-Repair") === "1"
  )
    e.respondWith(repair())
  else if (intercept(req, origin)) e.respondWith(serve(req))
})

// This document must still work after the whole application cache is evicted.
function recoveryPage(failed = false) {
  const nonce = crypto.randomUUID()
  const message = failed
    ? "복구 실패. 인터넷 연결과 저장 공간을 확인한 뒤 다시 시도하세요."
    : "앱 실행에 필요한 파일이 없습니다."
  return new Response(
    `<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Padux 복구</title>
    <style>body{background:#0c1119;color:#edf2f8;margin:15vh auto;padding:24px;max-width:26rem;font:17px/1.6 system-ui}button{border:0;border-radius:12px;background:#dc2336;padding:14px 22px;font:inherit;color:#fff}</style>
    <h1>Padux 복구</h1><p role="status">${message}</p><p>설치한 버전에서 누락된 파일만 다시 받습니다. 작업 디스크는 그대로 유지됩니다.</p>
    <button>온라인으로 앱 복구</button>
    <script nonce="${nonce}">
    const button = document.querySelector("button")
    const label = document.querySelector("p")
    button.onclick = async () => {
      button.disabled = true
      label.textContent = "앱 파일 확인 및 다운로드 중"
      try {
        const response = await fetch("/__padux/repair", {
          method: "POST", mode: "same-origin", credentials: "omit", redirect: "error",
          headers: { "X-Padux-Repair": "1" }
        })
        if (response.status !== 204) throw Error()
        location.replace("/")
      } catch {
        label.textContent = "복구 실패. 인터넷 연결과 저장 공간을 확인한 뒤 다시 시도하세요."
        button.disabled = false
      }
    }
    </script></html>`,
    {
      status: 503,
      headers: {
        ...isolation,
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "same-origin",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; connect-src 'self'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`,
      },
    },
  )
}
async function missingFiles(release: Release) {
  const cache = await caches.open(CACHE)
  const saved = new Set((await cache.keys()).map((request) => new URL(request.url).pathname))
  return release.files.filter((f) => f.kind !== "image" && !saved.has(key(f.sha256)))
}
async function repair() {
  try {
    const { active } = await readState()
    if (active) {
      for (const f of await missingFiles(active.release)) await download(f, () => {})
    }
    return new Response(null, { status: 204 })
  } catch {
    return new Response(null, { status: 503 })
  }
}
function isolated(response: Response, url: string) {
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(isolation)) headers.set(k, v)
  if (url.endsWith(".wasm")) headers.set("Content-Type", "application/wasm")
  return headers
}
async function serve(req: Request): Promise<Response> {
  const path = new URL(req.url).pathname
  const { active, staged, previous } = await readState()
  const page = path === "/" || path === "/index.html"
  if (!active) {
    const response = await fetch(req)
    if (!page || req.mode !== "navigate" || response.status !== 200) return response
    return new Response(response.body, { headers: isolated(response, path) })
  }
  const alias = "/releases/" + active.release.number + (page ? "/index.html" : path)
  const files = [active.release, staged, previous?.release].flatMap((r) => (r ? allFiles(r) : []))
  const f = files.find((a) => a.url === path || a.url === alias)
  if (!f) return fetch(req)
  try {
    if (page && req.mode === "navigate" && (await missingFiles(active.release)).length) return recoveryPage()
    if (f.kind === "image") {
      const dir = await navigator.storage.getDirectory()
      const file = await (await dir.getFileHandle(imageFile(f.sha256))).getFile()
      if (file.size !== f.size) throw Error()
      return diskResponse(req, file, f.sha256)
    }
    const response = await (await caches.open(CACHE)).match(key(f.sha256))
    if (response) {
      return new Response(req.method === "HEAD" ? null : response.body, {
        headers: isolated(response, f.url),
      })
    }
  } catch {
    /* A known asset must never silently resolve to another release. */
  }
  if (page && req.mode === "navigate") return recoveryPage(true)
  return new Response("Padux 저장 자산을 찾을 수 없습니다. 온라인에서 복구하세요.", {
    status: 503,
    headers: isolation,
  })
}
