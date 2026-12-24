import { dataDiskInfo, importDataDisk, openDataDisk, resetDataDisk, bundledBoot } from "unkernel/web"
export type DiskJob = { name: string } & (
  { kind: "restore"; file: File } | { kind: "clone"; source: string; kernel: string } | { kind: "drop" }
)
async function run(job: DiskJob) {
  const target = { backend: "opfs" as const, name: job.name }
  if (job.kind === "drop") return resetDataDisk(target)
  if ((await dataDiskInfo(target)).exists) throw Error("이미 존재하는 디스크입니다.")
  let bytes: ArrayBuffer
  if (job.kind === "restore") {
    bytes = await job.file.arrayBuffer()
  } else {
    const src = { backend: "opfs" as const, name: job.source }
    if (!(await dataDiskInfo(src)).complete) throw Error("디스크를 복사할 수 없습니다.")
    const mod = await WebAssembly.compileStreaming(fetch(job.kernel))
    const template = bundledBoot(mod).datadisk
    if (!template) throw Error("디스크 템플릿 없음")
    const disk = await openDataDisk({ ...src, template })
    try {
      bytes = await new Blob((await disk.exportParts()).parts).arrayBuffer()
    } finally {
      disk.close()
    }
  }
  await importDataDisk(bytes, target)
  if (!(await dataDiskInfo(target)).complete) throw Error("디스크 가져오기 실패")
}
self.onmessage = (e: MessageEvent<DiskJob>) => {
  run(e.data)
    .then(() => self.postMessage({ ok: true }))
    .catch((e) => self.postMessage({ ok: false, error: String(e) }))
}
