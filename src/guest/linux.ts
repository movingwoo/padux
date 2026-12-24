import { GiB, names, kernelResources, type Resources } from "../core/resources.ts"
import { checkSupport, createKernel, opfsAvailable, gzipBlob, type WorkerKernel } from "unkernel/web"
import { connection, type Session } from "../core/auth.ts"
import { imageFor, required } from "../core/release.ts"
import { distroOf, type Slot } from "../core/state.ts"
import { inspect } from "../core/disk.ts"
import { command } from "./files.ts"
import { persistent } from "./programs.ts"

export interface Config {
  slot: Slot
  resources: Resources
  auth?: Session
  error: (message: string) => void
  network?: (connected: boolean) => void
  progress?: (stage: string) => void
}
export async function support() {
  const report = await checkSupport()
  const problems = [...report.problems]
  if (!report.jspi) problems.push("JSPI 미지원")
  if (!globalThis.Worker) problems.push("Worker 미지원")
  if (!navigator.locks) problems.push("Web Locks 미지원")
  if (!(await opfsAvailable()))
    problems.push("OPFS를 열 수 없습니다. 일반 브라우징 창에서 저장 공간을 확인하세요.")
  if (!navigator.serviceWorker || !globalThis.caches || !globalThis.indexedDB)
    problems.push("HTTPS와 브라우저 저장소 필요")
  if (!globalThis.crossOriginIsolated) problems.push("COOP/COEP 헤더 필요")
  return problems
}

export function deadline<T>(p: Promise<T>, ms: number, label: string) {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(Error(label + " 시간 초과")), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
const failures = new WeakMap<WorkerKernel, (message: string) => void>()
export async function sync(vm: WorkerKernel) {
  const message = "디스크 동기화 실패 · 저장 공간과 디스크 상태를 확인하세요."
  try {
    if (!(await vm.sync({ timeout: 30000 }))) throw Error(message)
  } catch (e) {
    failures.get(vm)?.(message)
    throw e
  }
}
export async function halt(vm: WorkerKernel) {
  await sync(vm)
  if (vm.vsock) {
    void vm.exec("poweroff", [], { user: "root" }).catch(() => {})
  } else vm.write("\x03\nsudo poweroff || poweroff\n")
  const exit = await deadline(vm.exited, 45000, "정상 종료")
  if (exit.kind !== "halt" || exit.code !== 0) throw Error("정상 종료 실패 · " + exit.reason)
}
export async function backup(vm: WorkerKernel, slot: Slot) {
  await command(
    vm,
    "sh",
    ["-ec", "if pgrep -x dockerd >/dev/null; then sudo service docker stop; fi; sync"],
    120000,
  )
  await sync(vm)
  const blob = await gzipBlob((await vm.exportDisk(0)).parts)
  return new File(
    [blob],
    "padux-" + slot.release.components[distroOf(slot)] + "-" + Date.now() + ".kwsparse.gz",
    {
      type: "application/gzip",
    },
  )
}
export async function boot(o: Config) {
  const { slot, resources } = o
  const distro = distroOf(slot)
  const image = imageFor(slot.release, distro)
  const r = slot.release
  if (r.components.sdk !== __SDK__ || r.components.wland !== __WLAND__)
    throw Error("실행 환경과 릴리스 버전 불일치")
  await inspect(slot)
  const writes = new AbortController()
  function fail(message: string) {
    if (writes.signal.aborted) return
    writes.abort(Error(message))
    o.error(message)
  }
  const vm = await createKernel({
    worker: true,
    kernel: new URL(required(r, "kernel").url, location.origin).href,
    distro: {
      kind: "http",
      url: new URL(image.url, location.origin).href,
      readOnly: true,
      cacheTurns: false,
      sha256: image.sha256,
    },
    disks: [
      { kind: "data", template: "bundled", backend: "opfs", name: slot.disk, size: resources.diskGiB * GiB },
    ],
    shm: true,
    ...kernelResources(resources),
    ...connection(o.auth, location.host),
    onDiskError: () => {
      fail("디스크 쓰기 실패 · 프로젝트를 내보내고 저장 공간을 확인하세요.")
    },
    onProgress: (p) => o.progress?.(p.stage),
    log: (msg) => {
      if (msg.includes("[net] wisp connected:")) o.network?.(true)
      if (msg.includes("guest network offline") || msg.includes("[net] wisp connection closed"))
        o.network?.(false)
    },
  })
  failures.set(vm, fail)
  const writeSignal = writes.signal
  try {
    if (!vm.disks[0]?.persistent || vm.disks[0].readOnly || writeSignal.aborted)
      throw Error("OPFS 연결 실패 · 임시 디스크 사용을 차단했습니다.")
    if (!vm.vsock) return { vm, distro, relay: "", df: "", recovery: true, writeSignal }
    if (vm.distro?.distro !== distro || vm.distro.image !== r.components[distro])
      throw Error(names[distro] + " 이미지 정보 불일치 · 설치 파일을 복구하세요.")
    o.progress?.(names[distro] + " 확인")
    const df = await command(vm, "sh", [
      "-ec",
      persistent +
        `
      mkdir -p "$HOME/Projects"
      test "$(realpath "$HOME/Projects")" = "$HOME/Projects"
      probe=$(mktemp "$HOME/Projects/.padux-XXXXXX")
      printf ok > "$probe"
      grep -qx ok "$probe"
      rm -- "$probe"
      df -h /data | tail -1
    `,
    ])
    const relay =
      distro === "alpine"
        ? ""
        : (await vm.exec("/usr/lib/kw/wlandr", ["--version"])).stdout.split("\n")[0].trim()
    await sync(vm)
    writeSignal.throwIfAborted()
    return { vm, distro, df, relay, recovery: false, writeSignal }
  } catch (e) {
    await halt(vm).catch(() => vm.stop())
    throw e
  }
}
export type Guest = Awaited<ReturnType<typeof boot>>
export const guiReady = (guest: Guest) =>
  Boolean(guest.vm.shm && guest.vm.vsock && guest.relay === "wlandr " + __WLAND__)
