import { test } from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer } from "node:http"
import { WebSocket } from "ws"
import { allowed, contract, publicIP, pinned } from "../relay/contract.ts"

test("TCP 80/443, no special-use IPs or mixed DNS answers", () => {
  assert.equal(allowed(1, "deb.debian.org", 443), true)
  assert.equal(allowed(1, "example.org", 80), true)
  assert.equal(allowed(1, "example.org", 22), false)
  assert.equal(allowed(2, "example.org", 443), false)
  assert.equal(allowed(1, "localhost", 443), false)
  for (const blocked of [
    "127.0.0.1",
    "169.254.169.254",
    "168.63.129.16",
    "10.0.0.1",
    "172.26.0.1",
    "192.168.0.1",
    "0.0.0.0",
    "100.64.1.2",
    "::",
    "::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "fc00::2",
    "2001:db8::1",
    "224.1.2.3",
  ]) {
    assert.equal(publicIP(blocked), false, blocked)
    assert.equal(allowed(1, blocked, 443), false, blocked)
    assert.throws(() => pinned(["1.1.1.1", blocked]))
  }
  assert.equal(pinned(["1.1.1.1"]), "1.1.1.1")
  assert.throws(() => pinned([]))
})
test("owner sessions, Wisp v1, origin checks, CSRF, revocation and expiration", async (t) => {
  const origin = "https://ipad.example"
  let principal = "other"
  const impl = contract({ origin, owner: "owner", ttlMs: 800, identify: async () => principal })
  const srv = createServer(impl.handle)
  srv.on("upgrade", impl.upgrade)
  srv.listen(0, "127.0.0.1")
  await once(srv, "listening")
  t.after(() => {
    impl.close()
    srv.closeAllConnections()
    srv.close()
  })
  const addr = srv.address()
  if (!addr || typeof addr === "string") throw Error()
  const base = "http://127.0.0.1:" + addr.port
  let cookie = ""
  function http(route: string, csrf?: string) {
    return fetch(base + "/auth/" + route, {
      method: csrf ? "POST" : "GET",
      redirect: "manual",
      headers: { Cookie: cookie, Origin: origin, ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    })
  }
  function connect(from?: string) {
    return new WebSocket(base.replace("http", "ws") + "/wisp/", {
      headers: { Cookie: cookie, ...(from ? { Origin: from } : {}) },
    })
  }
  async function deny(from: string | undefined, code: number) {
    const ws = connect(from)
    const [, response] = await once(ws, "unexpected-response")
    assert.equal(response.statusCode, code)
    response.resume()
    ws.on("error", () => {})
    ws.terminate()
  }
  await deny(undefined, 403)
  await deny("https://other.example", 403)
  await deny(origin, 401)
  assert.equal((await http("session")).status, 401)
  assert.equal((await http("login")).status, 403)
  principal = "owner"
  async function login() {
    const res = await http("login")
    assert.equal(res.status, 303)
    const header = res.headers.get("set-cookie")!
    assert.match(header, /^__Host-padux=.+; Secure; HttpOnly; SameSite=Lax; Path=\/$/)
    cookie = header.split(";")[0]
    const session = await http("session")
    assert.equal(session.headers.get("cache-control"), "no-store")
    const data = await session.json()
    assert.deepEqual(Object.keys(data).sort(), ["csrf", "expiresAt"])
    return data.csrf
  }
  const csrf = await login()
  await deny("https://wrong.example", 403)
  const ws = connect(origin)
  const [first] = await once(ws, "message")
  assert.equal(first[0], 3)
  assert.equal(first.readUInt32LE(1), 0)
  const blocked = once(ws, "message")
  ws.send(Buffer.concat([Buffer.from([1, 1, 0, 0, 0, 1, 80, 0]), Buffer.from("127.0.0.1")]))
  assert.deepEqual([...(await blocked)[0]], [4, 1, 0, 0, 0, 72])
  assert.equal((await http("logout", "wrong")).status, 403)
  const closed = once(ws, "close")
  assert.equal((await http("logout", csrf)).status, 204)
  await closed
  await deny(origin, 401)
  await login()
  const expiring = connect(origin)
  await once(expiring, "message")
  await once(expiring, "close")
  assert.equal((await http("session")).status, 401)
})
