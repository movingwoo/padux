import { createSHA256 } from "hash-wasm"
import { CACHE, imageFile, key, isolation } from "./http.ts"
import { allFiles, filesFor, validate, verify, type Release, type Asset } from "./release.ts"
import {
  change,
  chooseDisk,
  ensureCurrent,
  installed,
  readState,
  locked,
  switchSlot,
  type Slot,
} from "./state.ts"
import { names, type Distro } from "./resources.ts"
import { versionParts, type GitHubInfo } from "./version.ts"

export type Progress = (label: string, percent?: number) => void
export function bytes(size: number) {
  const unit = Math.max(0, Math.min(3, Math.floor(Math.log2(size || 1) / 10)))
  return (size / 1024 ** unit).toFixed(unit === 0 ? 0 : 1) + " " + ["B", "KiB", "MiB", "GiB"][unit]
}
export async function controlled() {
  const sw = navigator.serviceWorker
  if (!sw) throw Error("서비스 워커 미지원 · HTTPS 또는 localhost가 필요합니다.")
  if (sw.controller) return
  const deferred = Promise.withResolvers<void>()
  const onChange = () => {
    if (sw.controller) deferred.resolve()
  }
  sw.addEventListener("controllerchange", onChange)
  const timer = setTimeout(
    () =>
      deferred.reject(Error("서비스 워커 시작 시간 초과 · 앱을 다시 열고 /sw.js 응답 헤더를 확인하세요.")),
    25000,
  )
  try {
    void sw.register("/sw.js", { scope: "/", updateViaCache: "none" }).then(onChange, deferred.reject)
    await deferred.promise
  } finally {
    clearTimeout(timer)
    sw.removeEventListener("controllerchange", onChange)
  }
}
async function fetchLocal(url: string, timeout = 30000) {
  const res = await fetch(url, {
    headers: { "X-Padux-Download": "1" },
    mode: "same-origin",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(timeout),
  })
  if (res.status !== 200) throw Error("다운로드 실패 · HTTP " + res.status)
  return res
}
// GitHub is advisory. Only a locally signed manifest can stage or boot a build.
async function githubRelease(): Promise<GitHubInfo | null> {
  try {
    const { version, ready } = await (await fetchLocal("/updates/github.json", 10000)).json()
    if (versionParts(version) && typeof ready === "boolean") return { version, ready }
  } catch {
    // Static hosting, a private repository or an unavailable GitHub API.
  }
  return null
}
export async function checkRelease(checkGitHub = false) {
  const state = await readState()
  const [response, github] = await Promise.all([
    fetchLocal("/updates/stable.json", 12000),
    checkGitHub ? githubRelease() : undefined,
  ])
  const r = await verify(await response.json(), __PUBLIC_KEY__, Math.max(state.highest, __RELEASE__))
  return change((s) => {
    validate(r, s.highest)
    for (const prior of [s.active?.release, s.staged, s.previous?.release, s.pending]) {
      if (!prior) continue
      for (const f of allFiles(prior)) {
        if (allFiles(r).some((a) => a.url === f.url && a.sha256 !== f.sha256))
          throw Error("기존 릴리스 URL의 내용이 변경됐습니다.")
      }
    }
    s.checked = Date.now()
    if (github !== undefined) s.github = github
    s.highest = r.number
    s.pending = r.number === (s.active?.release.number ?? 0) ? undefined : r
  })
}

async function local(f: Asset): Promise<Blob | undefined> {
  if (f.kind === "image") {
    try {
      const root = await navigator.storage.getDirectory()
      return await (await root.getFileHandle(imageFile(f.sha256))).getFile()
    } catch (e) {
      if ((e as DOMException).name !== "NotFoundError") throw e
    }
  } else return (await (await caches.open(CACHE)).match(key(f.sha256)))?.blob()
}
export async function verifyFile(file: Blob, f: Asset) {
  if (file.size !== f.size) return false
  const hash = await createSHA256()
  for (let i = 0; i < file.size; i += 2 ** 20)
    hash.update(new Uint8Array(await file.slice(i, i + 2 ** 20).arrayBuffer()))
  return hash.digest("hex") === f.sha256
}
async function present(f: Asset, full = false) {
  const data = await local(f)
  return Boolean(data && data.size === f.size && (!full || (await verifyFile(data, f))))
}
export async function needed(r: Release, distros: Distro[], full = false) {
  const files: Asset[] = []
  for (const f of filesFor(r, distros)) if (!(await present(f, full))) files.push(f)
  return files.reduce((n, f) => n + f.size, 0)
}
export async function space(amount: number) {
  const { quota, usage } = await navigator.storage.estimate()
  if (quota !== undefined && usage !== undefined && quota - usage < amount)
    throw Error("저장 공간 부족 · " + bytes(amount) + " 필요")
}
export async function intact(r: Release, distros: Distro[], full = false) {
  if (await needed(r, distros, full))
    throw Error("설치 파일 누락 또는 손상 · 설정에서 설치 파일을 복구하세요.")
}

export async function download(f: Asset, report: (done: number) => void) {
  const res = await fetchLocal(f.url, 300000)
  if (!res.body) throw Error("빈 응답")
  const reader = res.body.getReader()
  const hash = await createSHA256()
  const chunks: BlobPart[] = []
  let out: FileSystemWritableFileStream | undefined
  let done = 0
  try {
    if (f.kind === "image") {
      const dir = await navigator.storage.getDirectory()
      const handle = await dir.getFileHandle(imageFile(f.sha256), { create: true })
      out = await handle.createWritable()
    }
    for (;;) {
      const { value, done: end } = await reader.read()
      if (end) break
      done += value.byteLength
      if (done > f.size) throw Error("파일 크기 초과")
      hash.update(value)
      if (out) await out.write(value)
      else chunks.push(value)
      report(done)
    }
    if (done !== f.size || hash.digest("hex") !== f.sha256)
      throw Error("파일 크기 또는 SHA-256 불일치 · " + f.url)
    if (out) await out.close()
    else {
      const mime = f.url.endsWith(".wasm")
        ? "application/wasm"
        : res.headers.get("Content-Type") || "application/octet-stream"
      const data = new Blob(chunks, { type: mime })
      await (
        await caches.open(CACHE)
      ).put(
        key(f.sha256),
        new Response(data, {
          headers: { ...isolation, "Content-Type": mime, "Content-Length": String(done) },
        }),
      )
    }
  } catch (e) {
    await reader.cancel().catch(() => {})
    await out?.abort().catch(() => {})
    throw e
  }
}
export async function stage(
  r: Release,
  progress: Progress,
  expected: Slot | undefined,
  action: "update" | "repair" | Distro,
) {
  return locked("install", async () => {
    const current = await readState()
    ensureCurrent(current, expected)
    const adding = action === "debian" || action === "alpine"
    const targets = adding ? [action] : installed(expected!)
    if (!expected || action === "update") validate(r, current.highest)
    else if (current.active?.release.number !== r.number) throw Error("활성 버전 확인 필요")
    progress("오프라인 서비스 워커 준비")
    await controlled()
    const missing: Asset[] = []
    progress("저장된 파일 확인", 0)
    for (const f of filesFor(r, targets)) if (!(await present(f, true))) missing.push(f)
    const total = missing.reduce((sum, f) => sum + f.size, 0)
    await space(total + 8 * 1024 * 1024)
    let done = 0
    for (const f of missing) {
      await download(f, (n) =>
        progress(
          f.kind === "image"
            ? names[f.sha256 === r.alpine?.sha256 ? "alpine" : "debian"] + " 저장 중"
            : "앱 설치 중",
          Math.round(((done + n) * 100) / total),
        ),
      )
      done += f.size
    }
    progress("무결성 확인", 100)
    await intact(r, targets, true)
    if (action === "repair") return readState()
    if (adding)
      return locked("disk", () =>
        expected
          ? chooseDisk(expected, action, true)
          : switchSlot(
              undefined,
              { release: r, disk: "padux-" + crypto.randomUUID(), ready: false, distro: action },
              "설치",
            ),
      )
    return change((s) => {
      ensureCurrent(s, expected)
      validate(r, s.highest)
      s.staged = r
      s.last = { at: Date.now(), number: r.number, stage: "다운로드", ok: true }
    })
  })
}
