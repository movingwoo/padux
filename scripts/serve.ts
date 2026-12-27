import { createReadStream, readdirSync, statSync } from "node:fs"
import { createServer } from "node:http"
import { extname, join, relative, resolve, sep } from "node:path"
import { pipeline } from "node:stream"
import { pathToFileURL } from "node:url"
import { passwordRelay } from "../relay/password.ts"
import { relayPassword, type Credential } from "../relay/credentials.ts"
import { serverPort } from "./config.ts"
import { control } from "./control.ts"
import { setHeaders } from "./headers.ts"
import { releaseStatus } from "./github.ts"
import { activeSource } from "./host.ts"

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
  ".erofs": "application/octet-stream",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
}

export function paduxServer(root: string, password: Credential, status = releaseStatus()) {
  // Only match known files. Never turn a request path into a filesystem path.
  const files = new Map<string, { file: string; type: string; size: number }>()
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    const type = types[extname(entry.name)]
    if (!entry.isFile() || !type) continue
    const file = join(entry.parentPath, entry.name)
    const url = "/" + relative(root, file).split(sep).join("/")
    if (!/^\/(?:(?:assets|images|releases\/\d+|updates)\/)?[\w-][\w.-]*$/.test(url)) continue
    files.set(url, { file, type, size: statSync(file).size })
  }
  const relay = passwordRelay(password)
  const server = createServer((req, res) => {
    const path = req.url!.split("?")[0]
    if (path.startsWith("/auth/")) {
      void relay.handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      })
      return
    }
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405, { Allow: "GET, HEAD" }).end()
    if (path === "/updates/github.json") {
      setHeaders(res, path)
      res.setHeader("Content-Type", "application/json")
      void status().then(
        ({ version, ready }) => res.end(JSON.stringify({ version, ready })),
        () => res.writeHead(503).end(),
      )
      return
    }
    const item = files.get(path === "/" ? "/index.html" : path)
    if (!item) return res.writeHead(404).end()
    setHeaders(res, path)
    res.setHeader("Content-Type", item.type)
    res.setHeader("Content-Length", item.size)
    if (req.method === "HEAD") return res.end()
    pipeline(createReadStream(item.file), res, (error) => {
      if (error) res.destroy()
    })
  })
  server.on("upgrade", relay.upgrade)
  server.on("close", relay.close)
  return server
}

export async function serve(root: string, source: string, owner?: Awaited<ReturnType<typeof control>>) {
  process.chdir(root)
  const { signal, ready } = owner ?? (await control())
  if (signal.aborted) return
  // Updates and their cleanup have finished. A stop can now close all HTTP and Wisp connections.
  signal.addEventListener("abort", () => process.exit(0), { once: true })
  const host = process.env.HOST || "127.0.0.1"
  const port = serverPort(root)
  paduxServer(join(source, "bundle"), relayPassword(join(root, ".local"))).listen(port, host, () => {
    const local = `http://${host.includes(":") ? "[" + host + "]" : host}:${port}`
    ready(local + "/")
    console.log(`Padux · ${local}/ · Wisp /wisp/ · 종료 Ctrl+C`)
    console.log("중계 비밀번호 변경 · 서버 중지 후 ./install.sh --password")
    console.log("iPad에서는 이 서버에 연결된 HTTPS 주소를 여세요.")
  })
}

if (import.meta.main) {
  if (process.argv.length !== 2) throw Error("사용법 · node scripts/serve.ts")
  const root = resolve(import.meta.dirname, "..")
  const source = activeSource(root)
  if (source === root) await serve(root, source)
  else await (await import(pathToFileURL(join(source, "scripts/serve.ts")).href)).serve(root, source)
}
