import { readFile } from "node:fs/promises"
import pkg from "../package.json" with { type: "json" }
import { versionParts } from "../src/core/version.ts"

export const buildVersion = await readFile(new URL("./release-version.txt", import.meta.url), "utf8").catch(
  (error) => {
    if (error.code !== "ENOENT") throw error
    return (pkg as { version?: string }).version
  },
)
if (buildVersion !== undefined && !versionParts(buildVersion)) throw Error("설치 파일 릴리스 버전 오류")
