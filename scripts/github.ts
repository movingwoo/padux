import { createHash } from "node:crypto"
import { productName, versionParts } from "../src/core/version.ts"

const api = "https://api.github.com/repos/movingwoo/padux/releases"
const names = ["padux-macos.zip", "padux-linux.tar.gz"]
const maxArchive = 128 * 1024 * 1024

export type Asset = { name: string; id: number; size: number; digest: string }
export type Published = { version: string; assets: Asset[]; ready: boolean }

export function releaseVersion(name: unknown, tag: unknown) {
  const version = typeof tag === "string" ? tag.replace(/^v/, "") : ""
  if (!versionParts(version) || name !== productName(version))
    throw Error("GitHub 릴리스 제목과 태그 확인 필요")
  return version
}

export function published(value: unknown): Published {
  const r = value as Record<string, unknown>
  if (r?.draft !== false || r.prerelease !== false || !Array.isArray(r.assets))
    throw Error("정식 릴리스 정보가 없습니다.")
  const version = releaseVersion(r.name, r.tag_name)
  const assets: Asset[] = []
  for (const name of names) {
    const matching = r.assets.filter((a) => a?.name === name)
    if (!matching.length) continue // The packaging checks can still be running.
    const [a] = matching
    if (
      matching.length !== 1 ||
      a.state !== "uploaded" ||
      !Number.isSafeInteger(a.id) ||
      a.id < 1 ||
      !Number.isSafeInteger(a.size) ||
      a.size < 1 ||
      a.size > maxArchive ||
      typeof a.digest !== "string" ||
      !/^sha256:[a-f0-9]{64}$/.test(a.digest)
    )
      throw Error("GitHub 설치 파일 정보 오류 · " + name)
    assets.push({ name, id: a.id, digest: a.digest, size: a.size })
  }
  return { version, assets, ready: assets.length === names.length }
}

function headers(accept: string) {
  const token = process.env.PADUX_GITHUB_TOKEN
  const headers = new Headers({ Accept: accept, "User-Agent": "Padux-host" })
  if (token) headers.set("Authorization", "Bearer " + token)
  return headers
}

function timeout(ms: number, stop?: AbortSignal) {
  const limit = AbortSignal.timeout(ms)
  return stop ? AbortSignal.any([stop, limit]) : limit
}

export async function latest(request = fetch, stop?: AbortSignal) {
  const response = await request(api + "/latest", {
    headers: headers("application/vnd.github+json"),
    redirect: "error",
    signal: timeout(8000, stop),
  })
  if (response.status === 404)
    throw Error("정식 릴리스가 없거나 접근할 수 없습니다. 비공개 저장소는 PADUX_GITHUB_TOKEN을 확인하세요.")
  if (response.status !== 200) throw Error("GitHub 릴리스 조회 실패 · HTTP " + response.status)
  return published(await response.json())
}

export async function downloadArchive(asset: Asset, request = fetch, stop?: AbortSignal) {
  const signal = timeout(120000, stop)
  let response = await request(api + "/assets/" + asset.id, {
    headers: headers("application/octet-stream"),
    redirect: "manual",
    signal,
  })
  if (response.status === 302) {
    const url = URL.parse(response.headers.get("location") ?? "")
    if (
      !url ||
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".githubusercontent.com") ||
      url.port ||
      url.username ||
      url.password
    )
      throw Error("GitHub 다운로드 주소 오류")
    // Never forward the repository token to the asset store.
    response = await request(url, { redirect: "error", signal })
  }
  if (response.status !== 200 || !response.body)
    throw Error("설치 파일 다운로드 실패 · HTTP " + response.status)
  const chunks: Uint8Array[] = []
  let size = 0
  const hash = createHash("sha256")
  for await (const chunk of response.body) {
    size += chunk.length
    if (size > asset.size || size > maxArchive) throw Error("설치 파일 크기 초과")
    hash.update(chunk)
    chunks.push(chunk)
  }
  if (size !== asset.size || "sha256:" + hash.digest("hex") !== asset.digest)
    throw Error("설치 파일 크기 또는 SHA-256 불일치")
  return Buffer.concat(chunks, size)
}

export function installer(release: Published, platform = process.platform) {
  if (!release.ready) throw Error("GitHub에서 두 설치 파일을 준비 중입니다.")
  if (platform !== "darwin" && platform !== "linux") throw Error("macOS 또는 Linux 호스트가 필요합니다.")
  return release.assets.find((a) => a.name === names[platform === "darwin" ? 0 : 1])!
}

// Only the public version and readiness reach the browser. Coalesce simultaneous checks.
export function releaseStatus(check = latest) {
  let until = 0
  let cached: Promise<{ version: string; ready: boolean }> | undefined
  return () => {
    if (!cached || Date.now() >= until) {
      until = Date.now() + 5 * 60_000
      cached = check()
        .then(({ version, ready }) => ({ version, ready }))
        .catch((e) => {
          until = Date.now() + 30_000
          throw e
        })
    }
    return cached
  }
}
