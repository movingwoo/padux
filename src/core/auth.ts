export interface Session {
  expiresAt: number
  csrf: string
}
export class SessionError extends Error {
  status: number
  constructor(status: number) {
    super(
      status === 401
        ? "개인 중계에 로그인하세요."
        : status === 403
          ? "등록된 소유자만 사용할 수 있습니다."
          : "개인 중계에 연결할 수 없습니다.",
    )
    this.status = status
  }
}
export async function session(): Promise<Session> {
  const res = await fetch("/auth/session", {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  })
  if (res.status !== 200 || !res.headers.get("content-type")?.includes("application/json"))
    throw new SessionError(res.status)
  const data = await res.json()
  const expiresAt = typeof data.expiresAt === "number" ? data.expiresAt : Date.parse(data.expiresAt)
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || typeof data.csrf !== "string" || !data.csrf)
    throw new SessionError(401)
  return { expiresAt, csrf: data.csrf }
}
export async function logout(s: Session) {
  const res = await fetch("/auth/logout", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    headers: { "X-CSRF-Token": s.csrf },
    signal: AbortSignal.timeout(10000),
  })
  if (res.status !== 204) throw new SessionError(res.status)
}
export function connection(auth: Session | undefined, host: string) {
  if (!auth) return {}
  if (auth.expiresAt <= Date.now()) throw new SessionError(401)
  return {
    net: { kind: "net" as const, backend: { kind: "wisp" as const, servers: "wss://" + host + "/wisp/" } },
  }
}
