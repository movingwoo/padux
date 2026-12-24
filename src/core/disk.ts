import { dataDiskInfo } from "unkernel/web"
import type { DiskJob } from "./disk.worker.ts"
import type { Slot } from "./state.ts"

export const diskInfo = (s: Slot) => dataDiskInfo({ name: s.disk, backend: "opfs", bytes: true })
export async function inspect(s: Slot) {
  const info = await diskInfo(s)
  if (info.inUse) throw Error("디스크가 이미 열려 있습니다.")
  if (!info.complete && (s.ready || info.exists))
    throw Error("기존 디스크를 열 수 없습니다. 백업에서 새 디스크로 복원하세요.")
  return info
}
export async function diskJob(job: DiskJob) {
  const worker = new Worker(new URL("./disk.worker.ts", import.meta.url), { type: "module" })
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onerror = (e) => reject(Error(e.message || "디스크 Worker 실패"))
      worker.onmessage = (e) => (e.data.ok ? resolve() : reject(Error(e.data.error)))
      worker.postMessage(job)
    })
  } finally {
    worker.terminate()
  }
}
