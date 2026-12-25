import type { Program } from "../guest/programs.ts"
import type { GitHubInfo } from "./version.ts"
import { imageFor, type Release } from "./release.ts"
import { defaultResources, validateResources, type Distro, type Resources } from "./resources.ts"
export type Checks = Partial<Record<Program, { ok: boolean; at: number }>>
export interface DiskRef {
  disk: string
  ready: boolean
  distro?: Distro
  capacity?: number
}
export interface Slot extends DiskRef {
  release: Release
  other?: DiskRef
}
export interface State {
  active?: Slot
  previous?: Slot
  pending?: Release
  staged?: Release
  highest: number
  checked?: number
  github?: GitHubInfo | null
  last?: { at: number; stage: string; number: number; ok: boolean }
  online?: boolean
  low?: boolean
  allocations?: Partial<Record<Distro, Resources>>
  checks?: Record<string, Checks>
}
// Old installations had a single Debian disk and a low-resource switch.
export const distroOf = (disk?: DiskRef): Distro => disk?.distro ?? "debian"
export const installed = (slot: Slot): Distro[] =>
  slot.other ? [distroOf(slot), distroOf(slot.other)] : [distroOf(slot)]
export function diskRef({ disk, ready, distro, capacity }: DiskRef): DiskRef {
  return { disk, ready, distro: distro ?? "debian", capacity }
}
export function slotFor(slot: Slot | undefined, distro: Distro): Slot | undefined {
  if (!slot) return
  if (distroOf(slot) === distro) return slot
  if (slot.other && distroOf(slot.other) === distro)
    return { ...slot.other, release: slot.release, other: diskRef(slot) }
}
export function allocation(state: State, distro: Distro): Resources {
  const selected =
    state.allocations?.[distro] ??
    (state.low && distro === "debian" ? { cpus: 1, memoryMiB: 1024, diskGiB: 4 } : defaultResources)
  return validateResources({
    ...selected,
    diskGiB: Math.max(selected.diskGiB, slotFor(state.active, distro)?.capacity ?? 4),
  })
}
export function chooseDisk(expected: Slot, distro: Distro, install = false) {
  return change((s) => {
    ensureCurrent(s, expected)
    const active = s.active!
    const slot = slotFor(active, distro)
    if (slot) {
      s.active = slot
      return
    }
    if (!install) throw Error("배포판 설치 필요")
    imageFor(active.release, distro)
    s.active = {
      release: active.release,
      disk: "padux-" + crypto.randomUUID(),
      ready: false,
      distro,
      other: diskRef(active),
    }
    if (s.staged) {
      s.pending ??= s.staged
      s.staged = undefined
    }
  })
}
// The original service worker may still control this tab after the first upgrade.
// It reads only the files array in IndexedDB. Include the signed Alpine image there
// while installed, keeping the manifest's original layout for application code.
function workerIndex(r: Release) {
  return r.alpine ? { ...r, files: [...r.files, r.alpine] } : r
}
function stored(s: State): State {
  if (!s.active || !installed(s.active).includes("alpine")) return s
  return {
    ...s,
    active: { ...s.active, release: workerIndex(s.active.release) },
    staged: s.staged && workerIndex(s.staged),
  }
}
function decoded(s: State): State {
  for (const r of [s.active?.release, s.previous?.release, s.staged]) {
    if (r?.alpine && r.files.at(-1)?.url === r.alpine.url) r.files = r.files.slice(0, -1)
  }
  return s
}
let db: Promise<IDBDatabase> | undefined
function database() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("padux", 1)
    open.onupgradeneeded = () => open.result.createObjectStore("settings")
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      open.result.onversionchange = () => {
        open.result.close()
        db = undefined
      }
      resolve(open.result)
    }
  }))
}
// The active release and disk are always one record in one transaction.
async function transact(edit?: (s: State) => void) {
  const conn = await database()
  return new Promise<State>((resolve, reject) => {
    const tx = conn.transaction("settings", edit ? "readwrite" : "readonly")
    const store = tx.objectStore("settings")
    const request = store.get("state")
    let next: State, failure: unknown
    request.onsuccess = () => {
      next = decoded(request.result ?? { highest: 0 })
      if (edit)
        try {
          edit(next)
          store.put(stored(next), "state")
        } catch (e) {
          failure = e
          tx.abort()
        }
    }
    tx.oncomplete = () => resolve(next)
    tx.onabort = () => reject(failure ?? tx.error ?? Error("설정 저장 실패"))
  })
}
export const readState = () => transact()
export const change = (edit: (state: State) => void) => transact(edit)
export function sameSlot(a: Slot | undefined, b: Slot | undefined) {
  return (
    a?.release.number === b?.release.number &&
    a?.disk === b?.disk &&
    a?.ready === b?.ready &&
    a?.other?.disk === b?.other?.disk &&
    distroOf(a) === distroOf(b)
  )
}
export function ensureCurrent(s: State, expected: Slot | undefined) {
  if (!sameSlot(s.active, expected))
    throw Error("다른 창에서 디스크나 버전을 전환했습니다. 다시 열어 주세요.")
}
export function switchSlot(expected: Slot | undefined, next: Slot, stage: string) {
  return change((s) => {
    ensureCurrent(s, expected)
    if ((stage === "업데이트" || stage === "설치") && next.release.number < s.highest)
      throw Error("최신 목록으로 다시 확인하세요.")
    s.previous = s.active
    s.active = next
    s.staged = undefined
    s.pending = undefined
    s.highest = Math.max(s.highest, next.release.number)
    s.last = { at: Date.now(), stage, number: next.release.number, ok: true }
  })
}

export async function locked<T>(name: string, work: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw Error("Web Locks 미지원")
  return navigator.locks.request("padux-" + name, { ifAvailable: true }, (lock) => {
    if (!lock) throw Error("다른 창에서 사용 중입니다. 먼저 해당 창에서 종료하세요.")
    return work()
  })
}
export function diskLease() {
  const granted = Promise.withResolvers<() => void>()
  const finished = Promise.withResolvers<void>()
  const task = locked("disk", async () => {
    granted.resolve(() => finished.resolve())
    await finished.promise
  })
  void task.catch(granted.reject)
  return granted.promise.then((release) => async () => {
    release()
    await task
  })
}
