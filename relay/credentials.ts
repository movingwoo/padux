import { argon2, argon2Sync, randomBytes, timingSafeEqual } from "node:crypto"
import { linkSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"

// Version 1 fixes the Argon2id parameters. Never take resource limits from disk.
const parameters = { memory: 65536, passes: 3, parallelism: 1, tagLength: 32 }
const derive = promisify(argon2)
const pinFormat = /^\d{8}$/
export const maxPasswordBytes = 1024
export type Credential = {
  version: 1
  algorithm: "argon2id"
  salt: string
  hash: string
  pin: boolean
}

export function hashPassword(password: string): Credential {
  if (!password || /[\r\n\0]/.test(password) || Buffer.byteLength(password) > maxPasswordBytes)
    throw Error("중계 비밀번호는 빈 줄이 아닌 UTF-8 1024바이트 이내의 한 줄로 입력하세요.")
  const nonce = randomBytes(16)
  const hash = argon2Sync("argon2id", { ...parameters, message: password, nonce })
  return {
    version: 1,
    algorithm: "argon2id",
    salt: nonce.toString("hex"),
    hash: hash.toString("hex"),
    pin: pinFormat.test(password),
  }
}

export async function verifyPassword(stored: Credential, supplied: string) {
  const actual = await derive("argon2id", {
    ...parameters,
    message: supplied,
    nonce: Buffer.from(stored.salt, "hex"),
  })
  return timingSafeEqual(actual, Buffer.from(stored.hash, "hex"))
}

function checkFile(path: string) {
  const file = lstatSync(path, { throwIfNoEntry: false })
  if (file && (!file.isFile() || file.nlink !== 1 || (file.mode & 0o077) !== 0))
    throw Error("중계 비밀번호 파일과 권한(0600)을 확인하세요 · " + path)
  return file
}

export function savePassword(directory: string, password: string, replace = false) {
  const path = join(directory, "wisp.password")
  const credential = hashPassword(password)
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  checkFile(path)
  const tmp = path + "." + randomBytes(12).toString("hex")
  writeFileSync(tmp, JSON.stringify(credential) + "\n", { flag: "wx", mode: 0o600, flush: true })
  try {
    if (replace) renameSync(tmp, path)
    else linkSync(tmp, path)
  } finally {
    if (lstatSync(tmp, { throwIfNoEntry: false })) unlinkSync(tmp)
  }
  return credential
}

export function relayPassword(directory: string): Credential {
  const path = join(directory, "wisp.password")
  const file = checkFile(path)
  if (!file) throw Error("중계 비밀번호가 없습니다. ./install.sh로 설정하세요.")
  const invalid = Error("중계 비밀번호 파일 오류 · ./install.sh --password 명령으로 다시 설정하세요.")
  if (file.size > 4096) throw invalid
  const data = readFileSync(path, "utf8").trim()
  // Only the two formats accepted by the previous host are legacy plaintext.
  if (pinFormat.test(data) || /^[A-Za-z0-9_-]{22}$/.test(data)) return savePassword(directory, data, true)
  let record: Credential
  try {
    record = JSON.parse(data)
  } catch {
    throw invalid
  }
  if (
    record?.version !== 1 ||
    record.algorithm !== "argon2id" ||
    typeof record.pin !== "boolean" ||
    typeof record.salt !== "string" ||
    !/^[0-9a-f]{32}$/.test(record.salt) ||
    typeof record.hash !== "string" ||
    !/^[0-9a-f]{64}$/.test(record.hash)
  )
    throw invalid
  return record
}
