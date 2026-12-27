import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const defaultPort = 8484

// Keep host settings in the original install directory across release switches.
export function serverPort(root: string) {
  const file = join(root, "padux.config.json")
  if (!existsSync(file))
    writeFileSync(file, JSON.stringify({ port: defaultPort }, null, 2) + "\n", { flag: "wx", mode: 0o600 })
  let port: unknown
  try {
    port = JSON.parse(readFileSync(file, "utf8"))?.port
  } catch {
    throw Error("padux.config.json 파일을 읽을 수 없습니다. JSON 형식을 확인하세요.")
  }
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("padux.config.json의 port는 1~65535 사이의 정수여야 합니다.")
  if (!process.env.PORT) return port
  const override = Number(process.env.PORT)
  if (!/^\d+$/.test(process.env.PORT) || override < 1 || override > 65535)
    throw Error("PORT는 1~65535 사이의 정수여야 합니다.")
  return override
}
