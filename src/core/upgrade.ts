import { defaultResources, names, GiB, type Resources } from "./resources.ts"
import { allocation, diskRef, distroOf, installed, slotFor } from "./state.ts"
import { needsCopy, required, validate, type Release } from "./release.ts"
import { locked, readState, ensureCurrent, switchSlot, type Slot } from "./state.ts"
import { diskJob, inspect } from "./disk.ts"
import { intact, space, type Progress } from "./install.ts"
import { boot, deadline, guiReady, halt, sync } from "../guest/linux.ts"
import { checkGui, desktop } from "../guest/gui.ts"
import { WTerm } from "@wterm/dom"

export async function runTrial(slot: Slot, resources: Resources) {
  if (slot.release.number !== __RELEASE__) throw Error("다른 버전의 시험 환경입니다.")
  let failure = ""
  const guest = await boot({
    slot,
    resources,
    error: (m) => {
      failure = m
    },
  })
  const vm = guest.vm
  const container = document.createElement("div")
  Object.assign(container.style, { position: "relative", width: "800px", height: "600px" })
  document.body.append(container)
  try {
    if (guest.distro === "debian" && !guiReady(guest)) throw Error("GUI 호환성 검사 실패")
    const term = new WTerm(container, { scrollbackLines: 200 })
    try {
      await term.init()
      const tty = await vm.spawn("printf", ["padux-ready"])
      const output = await deadline(new Response(tty.output).text(), 15000, "PTY")
      term.write(output)
      if (output !== "padux-ready") throw Error("PTY 응답 오류")
    } finally {
      term.destroy()
    }
    if (guiReady(guest)) {
      const gui = await desktop(
        vm,
        container,
        () => {},
        (m) => {
          failure = m
        },
      )
      try {
        await checkGui(vm, gui)
      } finally {
        gui.dispose()
      }
    }
    await sync(vm)
    if (failure) throw Error(failure)
    await halt(vm)
  } finally {
    await vm.stop()
    container.remove()
  }
}

// The parent retains the disk lock while the candidate runs its own SDK and UI bundle.
async function inCandidate(slot: Slot, resources: Resources) {
  const frame = document.createElement("iframe")
  frame.style.cssText = "position:fixed;left:-2000px;width:900px;height:700px;border:0"
  frame.setAttribute("inert", "")
  frame.src = required(slot.release, "entry").url + "#trial"
  const result = Promise.withResolvers<void>()
  function receive(e: MessageEvent) {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return
    if (e.data?.type === "padux-ready")
      frame.contentWindow?.postMessage({ type: "padux-run", slot, resources }, location.origin)
    if (e.data?.type === "padux-done") {
      if (e.data.error) result.reject(Error(e.data.error))
      else result.resolve()
    }
  }
  window.addEventListener("message", receive)
  document.body.append(frame)
  try {
    await deadline(result.promise, 180000, "시험 부팅")
  } finally {
    window.removeEventListener("message", receive)
    frame.remove()
  }
}
export function trialFrame() {
  function receive(e: MessageEvent) {
    if (e.origin !== location.origin || e.source !== parent || e.data?.type !== "padux-run") return
    window.removeEventListener("message", receive)
    // Avoid a tail call. WebKit otherwise attributes the message to the parent,
    // which correctly rejects a completion that did not come from the trial frame.
    const done = (error?: string) => {
      parent.postMessage({ type: "padux-done", error }, location.origin)
    }
    // A version 1 parent sends its low-resource setting on the first upgrade.
    runTrial(
      e.data.slot,
      e.data.resources ?? (e.data.low ? { cpus: 1, memoryMiB: 1024, diskGiB: 4 } : defaultResources),
    )
      .then(() => done())
      .catch((err) => done(String(err)))
  }
  window.addEventListener("message", receive)
  parent.postMessage({ type: "padux-ready" }, location.origin)
}

export async function prepareSwitch(active: Slot, r: Release, progress: Progress, restore?: File) {
  return locked("disk", async () => {
    const s = await readState()
    ensureCurrent(s, active)
    if (!restore) {
      if (s.staged?.number !== r.number) throw Error("업데이트 준비 필요")
      validate(r, s.highest)
    } else if (r.number !== active.release.number) throw Error("이미지 버전 오류")
    const targets = restore ? [distroOf(active)] : installed(active)
    await intact(r, targets, true)
    const disposable = new Set<string>()
    const keep = new Set<string>()
    try {
      // Validate every installed distribution before committing either disk.
      const next: Slot = { ...active, release: r }
      for (const distro of targets) {
        const prior = slotFor(active, distro)!
        const source = restore ? undefined : await inspect(prior)
        const clone = source?.complete && needsCopy(prior.release, r, distro)
        const retain = !!restore || !!clone
        const disk = "padux-" + crypto.randomUUID()
        disposable.add(disk)
        const candidate: Slot = { disk, release: r, ready: retain, distro }
        if (restore) {
          progress("백업에서 새 디스크 생성")
          await space(restore.size)
          await diskJob({ kind: "restore", name: disk, file: restore })
        } else if (clone) {
          progress(names[distro] + " 디스크 복사")
          await space(source.bytes ?? 0)
          await diskJob({
            kind: "clone",
            name: disk,
            source: prior.disk,
            kernel: required(prior.release, "kernel").url,
          })
        }
        progress(names[distro] + (distro === "debian" ? " · 터미널 · Wayland" : " · 터미널") + " 시험 부팅")
        const options = allocation(s, distro)
        // A pending expansion on a live disk requires explicit confirmation at boot.
        if (retain) options.diskGiB = 4
        if (restore) await runTrial(candidate, options)
        else await inCandidate(candidate, options)
        const selected = retain ? candidate : prior
        const info = await inspect(selected)
        const ref = diskRef(selected)
        if (info.size) ref.capacity = info.size / GiB
        if (distro === distroOf(active)) Object.assign(next, ref)
        else next.other = ref
        if (retain) keep.add(disk)
      }
      progress("부팅 파일과 디스크 확인")
      await intact(r, targets, true)
      for (const d of targets) await inspect(slotFor(next, d)!)
      if (
        restore &&
        !window.confirm("시험 부팅 성공. 복원한 디스크를 사용하시겠습니까? 기존 디스크는 보존됩니다.")
      )
        return s
      const state = await switchSlot(active, next, restore ? "전체 복원" : "업데이트")
      for (const disk of keep) disposable.delete(disk)
      return state
    } finally {
      for (const name of disposable) await diskJob({ kind: "drop", name }).catch(() => {})
    }
  })
}
export async function rollback(active: Slot) {
  return locked("disk", async () => {
    const s = await readState()
    ensureCurrent(s, active)
    if (!s.previous) throw Error("이전 버전 없음")
    let previous = s.previous
    // A second installation made after an update can use its existing disk
    // on rollback when the two releases use the exact same environment.
    if (!previous.other && active.other) {
      const added = distroOf(previous) === "debian" ? "alpine" : "debian"
      const extra = slotFor(active, added)
      if (
        extra &&
        previous.release.components[added] &&
        !needsCopy(active.release, previous.release, added)
      ) {
        previous = { ...previous, other: diskRef(extra) }
      }
    }
    previous = slotFor(previous, distroOf(active)) ?? previous
    await intact(previous.release, installed(previous), true)
    for (const d of installed(previous)) await inspect(slotFor(previous, d)!)
    return switchSlot(active, previous, "되돌리기")
  })
}
