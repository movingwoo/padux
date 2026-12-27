// Assemble immutable releases locally. No network or deployment credentials.
import { access, copyFile, mkdir, readFile, rename, constants } from "node:fs/promises"
import { createHash, randomUUID } from "node:crypto"
import { verify, allFiles } from "../src/core/release.ts"
import { productName } from "../src/core/version.ts"
const target = "bundle"
const source = "dist"
const key = await readFile(".cache/public.txt", "utf8")
const current = await readFile(source + "/updates/stable.json", "utf8")
let highest = 0
try {
  await access(target + "/updates/stable.json")
  const previous = JSON.parse(await readFile(target + "/updates/stable.json", "utf8"))
  highest = (await verify(previous, key, 0, 0)).number
} catch (error) {
  if (error.code !== "ENOENT") throw error
}
const release = await verify(JSON.parse(current), key, highest)
const sha = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex")
for (const file of allFiles(release)) {
  if ((await sha(source + file.url)) !== file.sha256) throw Error("빌드 파일 손상 · " + file.url)
  const path = target + file.url
  await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true })
  try {
    await copyFile(source + file.url, path, constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code !== "EEXIST") throw error
    if ((await sha(path)) !== file.sha256)
      throw Error("기존 자산 충돌 · 릴리스 번호를 올리세요 · " + file.url)
  }
}
async function replace(path, from = source + path) {
  const temp = target + path + "." + randomUUID()
  await copyFile(from, temp, constants.COPYFILE_EXCL)
  await rename(temp, target + path)
}
for (const { url } of release.files) {
  if (url.startsWith("/releases/")) await replace(url.slice(url.lastIndexOf("/")), target + url)
}
await replace("/_headers")
await mkdir(target + "/updates", { recursive: true })
await replace("/updates/stable.json")
console.log("bundle/ · " + productName(release.version))
