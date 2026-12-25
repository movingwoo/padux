import { randomBytes, timingSafeEqual } from "node:crypto"
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import type { ServerResponse } from "node:http"
import { join } from "node:path"
import { contract } from "./contract.ts"

const pinFormat = /^\d{8}$/

export function relayPassword(directory: string) {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const path = join(directory, "wisp.password")
  if (!existsSync(path))
    writeFileSync(path, randomBytes(16).toString("base64url") + "\n", { flag: "wx", mode: 0o600 })
  const file = lstatSync(path)
  if (!file.isFile() || (file.mode & 0o077) !== 0)
    throw Error("중계 비밀번호 파일 권한을 확인하세요 · " + path)
  const password = readFileSync(path, "utf8").trim()
  if (!/^[A-Za-z0-9_-]{22}$/.test(password) && !pinFormat.test(password))
    throw Error("중계 비밀번호 파일을 확인하세요 · " + path)
  return password
}

function loginPage(res: ServerResponse, pin: boolean, status: 200 | 401 | 429 = 200): undefined {
  const error =
    status === 429 ? "입력 횟수를 초과했습니다. 1분 뒤 다시 시도하세요." : "비밀번호가 일치하지 않습니다."
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy":
      "default-src 'none'; style-src 'unsafe-inline'; form-action https:; frame-ancestors 'none'; base-uri 'none'",
    "Referrer-Policy": "same-origin",
  })
  res.end(`<!doctype html><html lang="ko"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Padux · 개인 중계 로그인</title>
    <style>
      body{background:#0c1017;color:#edf2f8;margin:15vh auto;padding:24px;max-width:24rem;font:16px/1.6 system-ui}
      input,button{display:block;width:100%;box-sizing:border-box;border-radius:10px;font:inherit;padding:12px;margin:10px 0 18px}
      input{background:#161e29;color:white;border:1px solid #485465}
      button{background:#dc2336;color:white;border:none;font-weight:bold}a{color:inherit}[role=alert]{color:#ff9393}
    </style>
    <h1>개인 중계 로그인</h1>
    ${status === 200 ? "" : `<p role="alert">${error}</p>`}
    <form method="post" action="/auth/login">
      <label>Padux 중계 비밀번호${pin ? " (숫자 8자리)" : ""}<input name="password" type="password" ${pin ? 'inputmode="numeric"' : ""} autocomplete="current-password" required></label>
      <button>로그인</button>
    </form>
    <a href="/">Padux로 돌아가기</a></html>`)
}

export function passwordRelay(password: string) {
  if (!password) throw Error("중계 비밀번호가 필요합니다.")
  const expected = Buffer.from(password)
  const pin = pinFormat.test(password)
  let failures = 0
  let blockedUntil = 0
  return contract({
    owner: "padux",
    origin: (req) => "https://" + (req.headers["x-forwarded-host"] ?? req.headers.host ?? ""),
    identify: async (req, res) => {
      if (req.method === "GET") return loginPage(res, pin)
      if (req.headers["content-type"]?.split(";")[0] !== "application/x-www-form-urlencoded") {
        res.writeHead(415).end()
        return
      }
      let body = ""
      for await (const chunk of req) {
        if (body.length + chunk.length > 512) {
          res.writeHead(413).end()
          return
        }
        body += chunk.toString("utf8")
      }
      const now = Date.now()
      if (blockedUntil > now) {
        res.setHeader("Retry-After", Math.ceil((blockedUntil - now) / 1000))
        return loginPage(res, pin, 429)
      }
      const supplied = Buffer.from(new URLSearchParams(body).get("password") ?? "")
      if (supplied.length === expected.length && timingSafeEqual(supplied, expected)) {
        failures = 0
        return "padux"
      }
      if (pin && ++failures >= 5) {
        failures = 0
        blockedUntil = now + 60_000
        res.setHeader("Retry-After", 60)
        return loginPage(res, pin, 429)
      }
      return loginPage(res, pin, 401)
    },
  })
}
