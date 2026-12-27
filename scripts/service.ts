import { spawn } from "node:child_process"
import { closeSync, constants, mkdirSync, openSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { userService } from "./autostart.ts"
import { contact } from "./control.ts"

const log = ".local/host.log"

function background(root: string) {
  const { O_APPEND, O_CREAT, O_WRONLY, O_NOFOLLOW } = constants
  const fd = openSync(log, O_APPEND | O_CREAT | O_WRONLY | O_NOFOLLOW, 0o600)
  try {
    const child = spawn(process.execPath, [join(root, "scripts/host.ts"), "--foreground"], {
      cwd: root,
      detached: true,
      stdio: ["ignore", fd, fd],
    })
    child.unref()
    return child
  } finally {
    closeSync(fd)
  }
}

export async function manage(root: string, action: string) {
  const service = userService(root)
  const remove = action === "--unregister"
  if (action === "--stop" || remove) {
    if (service.installed) service.stop(remove)
    else if (remove) {
      console.log("Padux 자동 실행이 등록되어 있지 않습니다.")
      return
    }
    let state = await contact(true)
    for (let i = 0; state && i < 300; i++) {
      await delay(100)
      state = await contact()
    }
    if (state) throw Error("Padux 종료 시간 초과")
    console.log(remove ? "Padux 중지 및 자동 실행 등록 해제 완료" : "Padux 중지됨")
    return
  }
  let state = await contact()
  const register = action === "--service" && !service.installed
  if (register && state) throw Error("먼저 ./stop.sh로 실행 중인 서버를 중지하세요.")
  const managed = service.installed || register
  const logs = managed ? service.log : log
  if (action !== "--status" && !state) {
    mkdirSync(".local", { recursive: true, mode: 0o700 })
    if (register) service.register()
    try {
      const child = managed ? service.start() : background(root)
      for (let i = 0; i < 100; i++) {
        await delay(100)
        state = await contact()
        if (state?.url) break
        if (child && (child.exitCode !== null || child.signalCode)) {
          state = undefined
          break
        }
      }
      if (!state) throw Error("Padux 시작 실패 · 로그 확인 · " + logs)
    } catch (error) {
      if (register) service.stop(true)
      throw error
    }
  }
  if (state) {
    console.log("Padux " + (state.url ? "실행 중 · " + state.url : "시작 중") + " · PID " + state.pid)
    if (!state.url) process.exitCode = 2
  } else {
    console.log("Padux 중지됨 · ./start.sh로 시작하세요.")
    process.exitCode = 3
  }
  console.log("자동 실행 · " + (managed ? service.name : "미등록") + " · 로그 · " + logs)
}
