import { build } from "esbuild"
import { readFile, writeFile, mkdir, readdir, copyFile } from "node:fs/promises"
import { createHash, sign } from "node:crypto"
import pkg from "../package.json" with { type: "json" }
import { licenses } from "./licenses.mjs"
import pins from "./pins.json" with { type: "json" }
import { productName, versionParts } from "../src/core/version.ts"

const version = await readFile(new URL("./release-version.txt", import.meta.url), "utf8").catch((error) => {
  if (error.code !== "ENOENT") throw error
  return pkg.version
})
if (version !== undefined && !versionParts(version)) throw Error("설치 파일 릴리스 버전 오류")

const output = process.env.PADUX_NEXT ? ".cache/next" : "dist"
const number = Number(process.env.PADUX_RELEASE || pins.release)
if (!Number.isSafeInteger(number) || number < 1) throw Error("릴리스 번호 오류")
const prefix = "/releases/" + number + "/"
for (const dir of [prefix, "/updates", "/images"]) await mkdir(output + dir, { recursive: true })
await build({
  entryPoints: ["src/sw.ts"],
  bundle: true,
  target: "es2023",
  outfile: output + "/sw.js",
  minify: true,
})
const image = "/images/" + pins.image + ".erofs"
await writeFile(output + "/licenses.txt", await licenses(output))
await copyFile(".cache/debian.erofs", output + image)
for (const size of [180, 192, 512])
  await copyFile(".cache/icon-" + size + ".png", output + "/icon-" + size + ".png")
const files = []
async function asset(url, kind = "asset") {
  const data = await readFile(output + url)
  const sha256 = createHash("sha256").update(data).digest("hex")
  return { url, kind, sha256, size: data.length }
}
async function add(url, kind) {
  files.push(await asset(url, kind))
}
for (const name of [
  "index.html",
  "licenses.txt",
  "manifest.webmanifest",
  "icon-180.png",
  "icon-192.png",
  "icon-512.png",
  "padux.svg",
  "sw.js",
  "prepare.html",
  "prepare.js",
]) {
  await copyFile(output + "/" + name, output + prefix + name)
  await add(prefix + name, name === "index.html" ? "entry" : "asset")
}
for (const name of (await readdir(output + "/assets")).sort()) {
  await add("/assets/" + name, name.startsWith("unkernel-") && name.endsWith(".wasm") ? "kernel" : "asset")
}
if (!files.some((f) => f.kind === "kernel" && f.sha256 === pins.kernel))
  throw Error("Vite 빌드에 고정 커널 없음")
await add(image, "image")
// Version 1 clients expect exactly one Debian image in files. The second image is also signed.
const alpineUrl = "/images/" + pins.alpine.image + ".erofs"
await copyFile(".cache/alpine.erofs", output + alpineUrl)
const alpine = await asset(alpineUrl, "image")
const d = pkg.dependencies
const release = {
  number,
  // Existing clients require a nonempty display label even before a product version is chosen.
  version: version ?? "버전 미정",
  expiresAt: process.env.PADUX_EXPIRES || new Date(Date.now() + 90 * 86400000).toISOString(),
  summary: process.env.PADUX_SUMMARY || (version ? productName(version) : "개발용 빌드"),
  components: {
    sdk: pins.sdk,
    wland: pins.wland,
    debian: pins.distro,
    alpine: pins.alpine.distro,
    wterm: d["@wterm/dom"],
    react: d.react,
    vite: pkg.devDependencies.vite,
    tailwind: pkg.devDependencies.tailwindcss,
    wisp: "1",
    auth: "1",
  },
  diskFormat: "v1",
  migration: false,
  files,
  alpine,
}
const payload = JSON.stringify(release)
const key = await readFile(process.env.PADUX_KEY || ".local/dev.pem")
const signature = sign("sha256", Buffer.from(payload), { key, dsaEncoding: "ieee-p1363" }).toString("base64")
await writeFile(output + "/updates/stable.json", JSON.stringify({ payload, signature }))
console.log(
  `Padux #${number} · ${files.length + 1} files · ${(files.reduce((a, b) => a + b.size, alpine.size) / 1048576).toFixed(1)} MiB`,
)
