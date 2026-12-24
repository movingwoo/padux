import type { Distro } from "./resources.ts"
export interface Asset {
  kind: "entry" | "asset" | "image" | "kernel"
  url: string
  size: number
  sha256: string
}
export interface Release {
  number: number
  version: string
  expiresAt: string
  summary: string
  components: Record<
    "sdk" | "wland" | "wterm" | "debian" | "react" | "vite" | "tailwind" | "auth" | "wisp",
    string
  > & { alpine?: string }
  alpine?: Asset
  diskFormat: "v1"
  migration: boolean
  files: Asset[]
}
export type Envelope = { payload: string; signature: string }

const decode = (text: string) => Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0))

export function required(r: Release, kind: Asset["kind"]) {
  const matches = r.files.filter((f) => f.kind === kind)
  if (matches.length !== 1) throw Error("필수 자산 오류 · " + kind)
  return matches[0]
}
export function allFiles(r: Release) {
  return r.alpine ? [...r.files, r.alpine] : r.files
}
export function imageFor(r: Release, distro: Distro) {
  if (distro === "debian") return required(r, "image")
  if (!r.alpine || !r.components.alpine) throw Error("Alpine을 지원하는 릴리스가 필요합니다.")
  return r.alpine
}
export function filesFor(r: Release, distros: Distro[]) {
  return [...r.files.filter((f) => f.kind !== "image"), ...distros.map((d) => imageFor(r, d))]
}

export function validate(r: Release, highest: number, now = Date.now()) {
  if (!Number.isSafeInteger(r.number) || r.number < Math.max(1, highest)) throw Error("이전 릴리스 목록 거부")
  if (!(Date.parse(r.expiresAt) > now)) throw Error("업데이트 목록 만료")
  if (r.diskFormat !== "v1" || r.migration !== false)
    throw Error("지원하지 않는 디스크 변환입니다. 현재 디스크를 유지합니다.")
  if (
    typeof r.summary !== "string" ||
    !r.version ||
    !Array.isArray(r.files) ||
    r.files.length > 512 ||
    ["sdk", "wland", "debian", "wterm", "react", "vite", "tailwind", "wisp", "auth"].some(
      (k) => typeof r.components?.[k as keyof Release["components"]] !== "string",
    )
  )
    throw Error("릴리스 정보 오류")
  const urls = new Set()
  if (
    (r.alpine !== undefined || r.components.alpine !== undefined) &&
    (r.alpine?.kind !== "image" ||
      typeof r.components.alpine !== "string" ||
      !r.components.alpine.startsWith("alpine-"))
  )
    throw Error("Alpine 이미지 정보 오류")
  for (const f of allFiles(r)) {
    if (
      !["entry", "asset", "image", "kernel"].includes(f.kind) ||
      !Number.isSafeInteger(f.size) ||
      f.size <= 0 ||
      !/^[0-9a-f]{64}$/.test(f.sha256) ||
      (f.kind === "image" && f.url !== "/images/" + f.sha256 + ".erofs") ||
      !/^\/(?:assets|images|releases\/\d+)\/[\w-][\w.-]*$/.test(f.url) ||
      (f.url.startsWith("/releases/") && !f.url.startsWith("/releases/" + r.number + "/")) ||
      urls.has(f.url)
    )
      throw Error("허용되지 않은 자산 경로 또는 해시")
    urls.add(f.url)
  }
  const image = required(r, "image")
  if (
    image.url !== "/images/" + image.sha256 + ".erofs" ||
    required(r, "entry").url !== "/releases/" + r.number + "/index.html" ||
    !required(r, "kernel").url.endsWith(".wasm")
  )
    throw Error("릴리스 자산 경로 오류")
  return r
}
export async function verify(envelope: Envelope, publicKey: string, highest: number, now = Date.now()) {
  const key = await crypto.subtle.importKey(
    "spki",
    decode(publicKey),
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  )
  const signed = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    decode(envelope.signature),
    new TextEncoder().encode(envelope.payload),
  )
  if (!signed) throw Error("업데이트 서명 불일치")
  return validate(JSON.parse(envelope.payload), highest, now)
}

export function needsCopy(from: Release, to: Release, distro: Distro = "debian") {
  return (
    from.diskFormat !== to.diskFormat ||
    from.components.sdk !== to.components.sdk ||
    from.components[distro] !== to.components[distro] ||
    imageFor(from, distro).sha256 !== imageFor(to, distro).sha256 ||
    required(from, "kernel").sha256 !== required(to, "kernel").sha256
  )
}
export function compatible(r: Release) {
  return r.components.wisp === "1" && r.components.auth === "1"
}
