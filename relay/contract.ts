// Acceptance harness. The host supplies an authenticated principal, never a client-supplied id.
import { randomBytes } from "node:crypto"
import { lookup } from "node:dns/promises"
import type { IncomingMessage, ServerResponse } from "node:http"
import { isIP } from "node:net"
import type { Duplex } from "node:stream"
import { WebSocketServer } from "ws"
import ipaddr from "ipaddr.js"
import { server, logging } from "@mercuryworkshop/wisp-js/server"

export function publicIP(address: string) {
  if (!isIP(address) || address.includes("%") || address === "168.63.129.16") return false
  const ip = ipaddr.parse(address)
  if (ip.range() !== "unicast") return false
  return ip.kind() === "ipv4" || (ip.toByteArray()[0] & 0xe0) === 0x20
}
export function pinned(addresses: string[]) {
  if (!addresses.length || !addresses.every(publicIP)) throw Error("목적지 거부")
  return addresses.find((x) => isIP(x) === 4) ?? addresses[0]
}
export function allowed(type: number, host: string, port: number) {
  if (type !== 1 || ![443, 80].includes(port)) return false
  if (isIP(host)) return publicIP(host)
  return (
    host.length <= 253 &&
    host.includes(".") &&
    !ipaddr.isValid(host) &&
    host.split(".").every((p) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(p)) &&
    !/\.(?:localhost|local|internal|home|lan|arpa)$/i.test(host)
  )
}

logging.set_level(logging.NONE)
Object.assign(server.options, {
  wisp_version: 1,
  allow_udp_streams: false,
  allow_loopback_ips: false,
  allow_private_ips: false,
  stream_limit_total: 96,
  stream_limit_per_host: 32,
  port_whitelist: [443, 80],
  parse_real_ip: false,
  dns_method: async (host: string) => pinned((await lookup(host, { all: true })).map((e) => e.address)),
})
class RestrictedConnection extends server.ServerConnection {
  override create_stream(id: number, type: number, host: string, port: number) {
    if (!allowed(type, host, port)) {
      void this.send_close_packet(id, 0x48)
      return
    }
    super.create_stream(id, type, host, port)
  }
}

const cookie = "__Host-padux"
const token = () => randomBytes(32).toString("base64url")
type Ticket = { origin: string; csrf: string; expiresAt: number; sockets: Set<Duplex>; timer: NodeJS.Timeout }
type Contract = {
  origin: string | ((req: IncomingMessage) => string)
  owner: string
  ttlMs?: number
  // Bind only after verifying the login flow, including state and issuer.
  identify: (req: IncomingMessage, res: ServerResponse) => Promise<string | undefined>
}
function validOrigin(value: string) {
  return value.startsWith("https://") && URL.canParse(value) && new URL(value).origin === value
}
export function contract({ origin, owner, identify, ttlMs = 3600000 }: Contract) {
  if (!owner || (typeof origin === "string" && !validOrigin(origin)) || ttlMs < 1 || ttlMs > 86400000)
    throw Error("잘못된 중계 설정")
  const sessions = new Map<string, Ticket>()
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 128 * 1024 })
  function revoke(id: string) {
    const s = sessions.get(id)
    if (!s) return
    sessions.delete(id)
    clearTimeout(s.timer)
    for (const socket of s.sockets) socket.destroy()
  }
  function get(req: IncomingMessage) {
    const site = typeof origin === "string" ? origin : origin(req)
    const id =
      req.headers.cookie
        ?.split(/;\s*/)
        .find((c) => c.startsWith(cookie + "="))
        ?.slice(cookie.length + 1) ?? ""
    const ticket = sessions.get(id)
    if (ticket && ticket.expiresAt <= Date.now()) revoke(id)
    const s = sessions.get(id)
    return { id, site, s: s?.origin === site ? s : undefined }
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store")
    const finish = (code: number) => {
      res.writeHead(code)
      res.end()
    }
    const { id, site, s } = get(req)
    const path = req.url?.split("?", 1)[0]
    if (path === "/auth/login" && (req.method === "GET" || req.method === "POST")) {
      if (!validOrigin(site) || (req.method === "POST" && req.headers.origin !== site)) return finish(403)
      const principal = await identify(req, res)
      if (res.writableEnded) return
      if (!principal) return finish(401)
      if (principal !== owner) return finish(403)
      if (s) revoke(id)
      const next = token()
      sessions.set(next, {
        origin: site,
        csrf: token(),
        expiresAt: Date.now() + ttlMs,
        sockets: new Set(),
        timer: setTimeout(() => revoke(next), ttlMs).unref(),
      })
      res.setHeader("Set-Cookie", cookie + "=" + next + "; Secure; HttpOnly; SameSite=Lax; Path=/")
      res.setHeader("Location", "/")
      return finish(303)
    }
    if (path === "/auth/session" && req.method === "GET") {
      if (!s) return finish(401)
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ expiresAt: s.expiresAt, csrf: s.csrf }))
      return
    }
    if (path === "/auth/logout" && req.method === "POST") {
      if (req.headers.origin !== site) return finish(403)
      if (!s) return finish(401)
      if (req.headers["x-csrf-token"] !== s.csrf) return finish(403)
      revoke(id)
      res.setHeader("Set-Cookie", cookie + "=; Max-Age=0; Secure; HttpOnly; SameSite=Lax; Path=/")
      return finish(204)
    }
    finish(404)
  }
  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    function deny(status: string) {
      socket.end(
        "HTTP/1.1 " +
          status +
          "\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      )
    }
    const { site, s } = get(req)
    if (req.url !== "/wisp/" || req.headers.origin !== site || req.headers["sec-websocket-protocol"])
      return deny("403 Forbidden")
    if (!s) return deny("401 Unauthorized")
    if (s.sockets.size >= 4) return deny("429 Too Many Requests")
    wss.handleUpgrade(req, socket, head, (ws) => {
      s.sockets.add(socket)
      ws.binaryType = "arraybuffer"
      ws.once("close", () => s.sockets.delete(socket))
      ws.on("error", () => ws.terminate())
      const c = new RestrictedConnection(ws, "/wisp/", { wisp_version: 1 })
      void c
        .setup()
        .then(() => c.run())
        .catch(async () => {
          ws.terminate()
          await c.cleanup().catch(() => {})
        })
    })
  }
  return {
    handle,
    upgrade,
    close() {
      for (const id of sessions.keys()) revoke(id)
      wss.close()
    },
  }
}
