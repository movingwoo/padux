import { readFile } from "node:fs/promises"
import pkg from "../package.json" with { type: "json" }
import pins from "./pins.json" with { type: "json" }

const read = (path) => readFile(path, "utf8")

export async function licenses(output) {
  const modules = JSON.parse(await read(output + "/.vite/licenses.json"))
  const sections = [
    "Padux — original code and documentation\n\n" + (await read("LICENSE")).trim(),
    `Third-party software retains its own licenses.
Guest images: ${pins.distro} and ${pins.alpine.distro}.
See /usr/share/licenses/unkernel in the guest, /usr/share/doc/*/copyright
on Debian and package metadata in /lib/apk/db/installed on Alpine.
The following notices do not cover every package in the guest images.

unkernel: https://github.com/pithings/unkernel/tree/v${pins.sdk}
wland: https://github.com/pithings/wland/tree/v${pins.wland}`,
  ]

  // Vite reports JavaScript packages. CSS, fonts and the module preload helper need separate notices.
  for (const name of ["tailwindcss", "@fontsource-variable/jetbrains-mono", "vite"]) {
    const dir = "node_modules/" + name + "/"
    const { version } = JSON.parse(await read(dir + "package.json"))
    const text =
      name === "vite"
        ? (await read(dir + "LICENSE.md")).split("\n# Licenses of bundled dependencies")[0]
        : await read(dir + "LICENSE")
    modules.push({ name, version, text })
  }
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    if (!modules.some((m) => m.name === name && m.version === version))
      throw Error("의존성 고지 확인 필요 · " + name + "@" + version)
  }
  for (const { name, version, text: detected } of modules) {
    // unkernel ships two license files. Do not depend on directory enumeration order.
    const text = name === "unkernel" ? await read("node_modules/unkernel/LICENSE") : detected
    if (!text?.trim()) throw Error("라이선스 원문 누락 · " + name)
    sections.push(name + "@" + version + "\n\n" + text.trim())
  }

  // The SDK and the embedded SHA-256 implementation carry additional notices.
  const header = (await read("node_modules/hash-wasm/src/sha256.c")).match(/^\/\*[\s\S]*?\*\//)?.[0]
  if (!header?.includes("Copyright")) throw Error("hash-wasm SHA-256 저작권 고지 누락")
  sections.push(
    "hash-wasm/src/sha256.c\n\n" + header,
    "unkernel SDK\n\n" + (await read("node_modules/unkernel/LICENSE-MIT")).trim(),
    "unkernel upstream THIRD-PARTY.md\n\n" + (await read("node_modules/unkernel/THIRD-PARTY.md")).trim(),
  )
  return sections.join("\n\n" + "=".repeat(72) + "\n\n") + "\n"
}
