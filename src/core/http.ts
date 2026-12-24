export const CACHE = "padux-verified-v1"
export const key = (hash: string) => "/__padux/" + hash
export const imageFile = (hash: string) => "padux-" + hash + ".erofs"
export const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
}
export function diskResponse(req: Request, file: Blob, hash: string) {
  const size = file.size
  const etag = '"' + hash + '"'
  const headers = new Headers({
    ...isolation,
    "Accept-Ranges": "bytes",
    "Content-Type": "application/octet-stream",
    "Cache-Control": "no-store",
    ETag: etag,
  })
  const range = req.headers.get("range")
  const ifRange = req.headers.get("if-range")
  const head = req.method === "HEAD"
  const match = req.headers.get("if-match")
  if (match && match !== "*" && match !== etag) return new Response(null, { status: 412, headers })
  if (range !== null && !head && (!ifRange || ifRange === etag)) {
    const m = /^bytes=(\d*)-(\d*)$/i.exec(range.trim())
    const start = m?.[1] ? Number(m[1]) : Math.max(0, size - Number(m?.[2]))
    const end = m?.[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
    if (
      !m ||
      (!m[1] && !m[2]) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start > end ||
      start >= size
    ) {
      headers.set("Content-Range", "bytes */" + size)
      headers.set("Content-Length", "0")
      return new Response(null, { status: 416, headers })
    }
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`)
    headers.set("Content-Length", String(end - start + 1))
    return new Response(file.slice(start, end + 1), { status: 206, headers })
  }
  headers.set("Content-Length", String(size))
  return new Response(head ? null : file, { headers })
}

export function intercept(req: Request, origin: string) {
  const u = new URL(req.url)
  if (
    req.headers.has("X-Padux-Download") ||
    u.origin !== origin ||
    !["GET", "HEAD"].includes(req.method) ||
    u.search
  )
    return false
  return /^\/(?:$|index\.html$|manifest\.webmanifest$|padux\.svg$|icon-\d+\.png$|(?:assets|releases|images)\/)/.test(
    u.pathname,
  )
}
