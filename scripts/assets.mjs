import { createHash, generateKeyPairSync, createPublicKey } from "node:crypto"
import { mkdir, readFile, writeFile, rename } from "node:fs/promises"
import { existsSync } from "node:fs"
import sharp from "sharp"
import pins from "./pins.json" with { type: "json" }
import pkg from "../package.json" with { type: "json" }

export const digest = (data) => createHash("sha256").update(data).digest("hex")
if (pkg.dependencies.unkernel !== pins.sdk || pkg.dependencies.wland !== pins.wland)
  throw Error("SDK와 Debian 호환 버전 확인 필요")
await mkdir(".cache", { recursive: true })
await mkdir(".local", { recursive: true, mode: 0o700 })
const keyPath = process.env.PADUX_KEY || ".local/dev.pem"
if (!process.env.PADUX_KEY && !existsSync(keyPath)) {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" })
  await writeFile(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" })
}
const publicKey = createPublicKey(await readFile(keyPath))
  .export({ type: "spki", format: "der" })
  .toString("base64")
await writeFile(".cache/public.txt", publicKey)
const kernel = await readFile("node_modules/unkernel/dist/unkernel.wasm")
if (digest(kernel) !== pins.kernel) throw Error("커널 해시 불일치")
async function image(name, pin) {
  const file = ".cache/" + name + ".erofs"
  const valid = (data) => data.byteLength === pin.size && digest(data) === pin.image
  if (existsSync(file) && valid(await readFile(file))) return
  const url = "https://github.com/pithings/unkernel/releases/download/v" + pins.sdk + "/" + name + ".erofs"
  const res = await fetch(url, { signal: AbortSignal.timeout(240000) })
  if (!res.ok) throw Error(name + " 다운로드 실패 " + res.status)
  const data = Buffer.from(await res.arrayBuffer())
  if (!valid(data)) throw Error(name + " 무결성 검사 실패")
  await writeFile(file + ".part", data)
  await rename(file + ".part", file)
}
await image("debian", pins)
await image("alpine", pins.alpine)
for (const size of [180, 192, 512]) {
  await sharp("public/padux.svg")
    .resize(size)
    .png()
    .toFile(".cache/icon-" + size + ".png")
}
