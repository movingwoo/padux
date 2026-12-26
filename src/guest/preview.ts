import type { WorkerKernel } from "unkernel/web"

export class PreviewError extends Error {}
const addressError = "HTTP 주소(localhost 또는 127.0.0.1)나 포트 번호(1~65535)를 입력하세요."

export function previewURL(input: string, base?: URL) {
  let address = input.trim()
  if (!base) {
    if (/^\d+(?:[/?#]|$)/.test(address)) address = "localhost:" + address
    if (!/^(?:http:\/\/)?(?:localhost|127\.0\.0\.1)(?::\d+)?(?:[/?#]|$)/i.test(address))
      throw new PreviewError(addressError)
    if (!/^http:\/\//i.test(address)) address = "http://" + address
  }
  const url = URL.parse(address, base)
  if (
    !url ||
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port === "0"
  )
    throw new PreviewError(base ? "외부 주소로 이동할 수 없습니다." : addressError)
  if (base && base.origin !== url.origin) throw new PreviewError("다른 서비스는 주소창에서 직접 여세요.")
  return url
}

export type PreviewResponse = {
  url: URL
  status: number
  type: string
  body: Uint8Array<ArrayBuffer>
}

// One budget per navigation, including linked files. Never forward browser headers or cookies.
export function previewClient(vm: Pick<WorkerKernel, "fetch">, signal: AbortSignal) {
  let remaining = 16 * 1024 * 1024
  let requests = 100
  return async (address: URL, method: "GET" | "HEAD" = "GET"): Promise<PreviewResponse> => {
    let url = previewURL(address.href)
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(15000)])
    for (let redirects = 0; redirects <= 5; redirects++) {
      timeout.throwIfAborted()
      if (--requests < 0) throw new PreviewError("페이지 요청이 100개를 넘었습니다.")
      const response = await vm.fetch(url, { method, signal: timeout })
      const { status, headers } = response
      const location = headers.get("Location")
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        await response.body?.cancel()
        url = previewURL(location, url)
        continue
      }
      const parts = []
      if (response.body) {
        for await (const part of response.body) {
          remaining -= part.byteLength
          if (remaining < 0) throw new PreviewError("페이지 용량이 16 MiB를 넘었습니다.")
          parts.push(part)
        }
      }
      const body = new Uint8Array(await new Blob(parts).arrayBuffer())
      return { url, status, type: headers.get("Content-Type") ?? "text/plain", body }
    }
    throw new PreviewError("리디렉션이 5회를 넘었습니다.")
  }
}
