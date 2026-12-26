import type { ServerResponse } from "node:http"
import { contract } from "./contract.ts"
import { maxPasswordBytes, verifyPassword, type Credential } from "./credentials.ts"

function loginPage(res: ServerResponse, pin: boolean, status: 200 | 401 | 429 = 200): undefined {
  const error =
    status === 429
      ? res.getHeader("Retry-After") === 1
        ? "다른 로그인을 확인 중입니다. 잠시 후 다시 시도하세요."
        : "입력 횟수를 초과했습니다. 1분 뒤 다시 시도하세요."
      : "비밀번호가 일치하지 않습니다."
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

export function passwordRelay(credential: Credential) {
  const { pin } = credential
  let verifying = false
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
      const chunks: Buffer[] = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 4096) {
          res.writeHead(413).end()
          return
        }
        chunks.push(chunk)
      }
      const now = Date.now()
      if (blockedUntil > now) {
        res.setHeader("Retry-After", Math.ceil((blockedUntil - now) / 1000))
        return loginPage(res, pin, 429)
      }
      const supplied = new URLSearchParams(Buffer.concat(chunks).toString("utf8")).get("password") ?? ""
      if (Buffer.byteLength(supplied) > maxPasswordBytes) {
        res.writeHead(413).end()
        return
      }
      // Bound memory use and keep simultaneous logins from bypassing the cooldown.
      if (verifying) {
        res.setHeader("Retry-After", 1)
        return loginPage(res, pin, 429)
      }
      verifying = true
      let valid: boolean
      try {
        valid = await verifyPassword(credential, supplied)
      } finally {
        verifying = false
      }
      if (valid) {
        failures = 0
        return "padux"
      }
      if (++failures >= 5) {
        failures = 0
        blockedUntil = Date.now() + 60_000
        res.setHeader("Retry-After", 60)
        return loginPage(res, pin, 429)
      }
      return loginPage(res, pin, 401)
    },
  })
}
