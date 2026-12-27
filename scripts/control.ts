import { once } from "node:events"
import { chmodSync, lstatSync, mkdirSync, unlinkSync } from "node:fs"
import { connect, createServer } from "node:net"

// Relative to the original install directory, even after an update. Keep the
// socket name short enough for macOS, including installs under long paths.
const socket = ".local/host.sock"
type State = { pid: number; url?: string }

export async function contact(stop = false): Promise<State | undefined> {
  const client = connect(socket)
  client.setTimeout(2000, () => client.destroy(Error("Padux 응답 시간 초과")))
  try {
    await once(client, "connect")
    client.write(stop ? "X" : "?")
    let reply = ""
    for await (const data of client) reply += data
    // A failed bind or a concurrent stop can close the socket mid-request.
    if (reply) return JSON.parse(reply)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (!["ENOENT", "ECONNREFUSED", "ECONNRESET", "EPIPE"].includes(code ?? "")) throw error
  } finally {
    client.destroy()
  }
}

// An exclusive bind covers both the password commit and the lifetime of a host.
async function claim(busy: string) {
  mkdirSync(".local", { recursive: true, mode: 0o700 })
  const previous = lstatSync(socket, { throwIfNoEntry: false })
  if (previous) {
    if (!previous.isSocket()) throw Error("제어 소켓 경로를 확인하세요 · " + socket)
    const probe = connect(socket)
    try {
      await once(probe, "connect")
      throw Error(busy)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== "ECONNREFUSED" && code !== "ENOENT") throw error
    } finally {
      probe.destroy()
    }
    // Only remove the stale socket we checked, never a new listener.
    if (lstatSync(socket, { throwIfNoEntry: false })?.ino === previous.ino) unlinkSync(socket)
  }
  const server = createServer()
  try {
    server.listen(socket)
    await once(server, "listening")
    chmodSync(socket, 0o600)
    return server
  } catch (error) {
    server.close()
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") throw Error(busy)
    throw error
  }
}

export async function whileStopped(action: () => void) {
  const server = await claim("비밀번호 변경 전 ./stop.sh로 서버를 중지하세요.")
  try {
    action()
  } finally {
    server.close()
  }
}

// Only this host accepts stop requests. Never signal a PID from a stale file.
export async function control() {
  const server = await claim("Padux가 이미 실행 중입니다. ./status.sh로 확인하세요.")
  const shutdown = new AbortController()
  const stop = () => shutdown.abort()
  const state: State = { pid: process.pid }
  server.on("connection", (client) => {
    client.setTimeout(2000, () => client.destroy())
    client.on("error", () => client.destroy())
    client.once("data", (command) => {
      client.end(JSON.stringify(state), () => {
        if (command.toString() === "X") stop()
      })
    })
  })
  server.unref()
  process.once("exit", () => server.close())
  process.on("SIGTERM", stop)
  process.on("SIGINT", stop)
  return {
    signal: shutdown.signal,
    ready(url: string) {
      state.url = url
    },
  }
}
