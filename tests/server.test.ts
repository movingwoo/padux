import test from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { WebSocket } from "ws"
import { paduxServer } from "../scripts/serve.ts"
import { relayPassword } from "../relay/password.ts"

test("HTTP server keeps Safari bootstrap separate from isolated assets and serves only the bundle", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "padux-http-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const bootstrap = ["index.html", "prepare.html", "sw.js"]
  const assets = ["assets/linux.wasm", "releases/4/index.html"]
  for (const path of [...bootstrap, ...assets, "updates/stable.json", ".local/dev.pem"]) {
    await mkdir(join(root, dirname(path)), { recursive: true })
    await writeFile(join(root, path), path)
  }
  const server = paduxServer(root, relayPassword(join(root, ".local"))).listen(0, "127.0.0.1")
  t.after(() => server.close())
  await once(server, "listening")
  const addr = server.address()
  assert.ok(addr && typeof addr !== "string")
  const base = "http://127.0.0.1:" + addr.port + "/"
  for (const path of ["", ...bootstrap, ...assets]) {
    const response = await fetch(base + path + "?source=shortcut")
    assert.equal(response.status, 200)
    assert.equal(await response.text(), path || "index.html")
    const isolated = assets.includes(path)
    assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), isolated ? "same-origin" : null)
    assert.equal(response.headers.get("Cross-Origin-Embedder-Policy"), isolated ? "require-corp" : null)
  }
  const wasm = await fetch(base + assets[0], { method: "HEAD" })
  assert.equal(wasm.headers.get("Content-Type"), "application/wasm")
  assert.equal(wasm.headers.get("Content-Length"), String(assets[0].length))
  assert.equal(await wasm.text(), "")
  const manifest = await fetch(base + "updates/stable.json")
  assert.equal(manifest.headers.get("Cache-Control"), "no-store")
  for (const path of [
    ".local/dev.pem",
    ".local/wisp.password",
    "auth/missing",
    "wisp/",
    "updates/missing.json",
    "assets/",
  ]) {
    assert.equal((await fetch(base + path)).status, 404)
  }
  assert.equal((await fetch(base, { method: "POST" })).status, 405)
})

test("Wisp password stays private, survives a restart and fails closed on damage", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "padux-secret-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const password = relayPassword(root)
  const path = join(root, "wisp.password")
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  assert.match(password, /^[A-Za-z0-9_-]{22}$/)
  assert.equal(relayPassword(root), password)
  await writeFile(path, "")
  assert.throws(() => relayPassword(root))
})

test("a private relay can use an eight-digit PIN with a numeric keyboard and a cooldown", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "padux-pin-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const directory = join(root, ".local")
  const path = join(directory, "wisp.password")
  const old = relayPassword(directory)
  for (const invalid of ["0123456", "012345678", "0123456a"]) {
    await writeFile(path, invalid)
    assert.throws(() => relayPassword(directory))
  }
  const pin = "01234567"
  await writeFile(path, pin + "\n")
  const server = paduxServer(root, relayPassword(directory)).listen(0, "127.0.0.1")
  t.after(() => server.close())
  await once(server, "listening")
  const addr = server.address()
  assert.ok(addr && typeof addr !== "string")
  const host = "127.0.0.1:" + addr.port
  const url = "http://" + host + "/auth/login"
  const html = await (await fetch(url)).text()
  assert.ok(html.includes('inputmode="numeric"') && !html.includes(pin))
  const login = (password: string) =>
    fetch(url, {
      method: "POST",
      headers: { Origin: "https://" + host },
      body: new URLSearchParams({ password }),
      redirect: "manual",
    })
  let now = Date.now()
  t.mock.method(Date, "now", () => now)
  assert.equal((await login(old)).status, 401)
  assert.equal((await login(pin)).status, 303)
  for (let i = 0; i < 4; ++i) assert.equal((await login("11111111")).status, 401)
  const limited = await login("11111111")
  assert.equal(limited.status, 429)
  assert.equal(limited.headers.get("retry-after"), "60")
  now += 59_000
  assert.equal((await login(pin)).status, 429)
  now += 1000
  assert.equal((await login(pin)).status, 303)
})

test("one server handles password login, origin-bound Wisp, and logout without external identity headers", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "padux-wisp-"))
  t.after(() => rm(root, { recursive: true, force: true }))
  const password = relayPassword(join(root, ".local"))
  const server = paduxServer(root, password).listen(0, "127.0.0.1")
  t.after(() => server.close())
  await once(server, "listening")
  const addr = server.address()
  assert.ok(addr && typeof addr !== "string")
  const host = "127.0.0.1:" + addr.port
  const base = "http://" + host
  const origin = "https://" + host
  const form = await fetch(base + "/auth/login")
  assert.equal(form.status, 200)
  assert.equal(form.headers.get("cache-control"), "no-store")
  const html = await form.text()
  assert.ok(html.includes('type="password"') && !html.includes(password))
  assert.equal((await fetch(base + "/auth/session")).status, 401)
  const login = (value: string, from = origin, extra = {}) =>
    fetch(base + "/auth/login", {
      method: "POST",
      headers: { Origin: from, ...extra },
      body: new URLSearchParams({ password: value }),
      redirect: "manual",
    })
  assert.equal((await login(password, base)).status, 403)
  assert.equal((await login(password, "https://other.test")).status, 403)
  assert.equal((await login("bad")).status, 401)
  assert.equal((await login("a".repeat(550))).status, 413)
  const response = await login(password)
  assert.equal(response.status, 303)
  const cookie = response.headers.get("set-cookie")!.split(";")[0]
  const session = await fetch(base + "/auth/session", { headers: { cookie } })
  assert.equal(session.status, 200)
  const { csrf } = await session.json()
  const other = { "X-Forwarded-Host": "ipad.example.com" }
  const site = "https://ipad.example.com"
  assert.equal((await login(password, site, other)).status, 303)
  assert.equal((await fetch(base + "/auth/session", { headers: { cookie, ...other } })).status, 401)
  const url = "ws://" + host + "/wisp/"
  const denied = new WebSocket(url, { headers: { cookie, Origin: site, ...other } })
  const [, rejected] = await once(denied, "unexpected-response")
  assert.equal(rejected.statusCode, 401)
  rejected.resume()
  denied.on("error", () => {})
  denied.terminate()
  const ws = new WebSocket(url, { headers: { cookie, Origin: origin } })
  t.after(() => ws.terminate())
  const [first] = await once(ws, "message")
  assert.equal(first[0], 3)
  const closed = once(ws, "close")
  const logout = await fetch(base + "/auth/logout", {
    method: "POST",
    headers: { cookie, Origin: origin, "X-CSRF-Token": csrf },
  })
  assert.equal(logout.status, 204)
  await closed
  assert.equal((await fetch(base + "/auth/session", { headers: { cookie } })).status, 401)
})
