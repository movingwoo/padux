import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, RefreshCw, Server, X, LoaderCircle } from "lucide-react"
import type { Guest } from "../guest/linux.ts"
import { previewClient, PreviewError, previewURL } from "../guest/preview.ts"
import { previewDocument, previewWrapper } from "./previewDocument.ts"

type Page = { url: URL; status: number; html: string; load: ReturnType<typeof previewClient> }
type Props = { guest: Guest; active: boolean; focus: () => void; title: (title: string) => void }

async function reply(page: Page, port: MessagePort, url: string, method: unknown) {
  try {
    if (method !== "GET" && method !== "HEAD") throw Error()
    const result = await page.load(previewURL(url, page.url), method)
    const { status, type } = result
    const body = method === "HEAD" || [204, 205, 304].includes(status) ? null : result.body.buffer
    port.postMessage({ status, type, body }, body ? [body] : [])
  } catch {
    port.postMessage(null)
  } finally {
    port.close()
  }
}

export function Preview({ guest, active, focus, title }: Props) {
  const frame = useRef<HTMLIFrameElement>(null)
  const request = useRef<AbortController | undefined>(undefined)
  const [address, setAddress] = useState("localhost:8080")
  const [history, setHistory] = useState<{ urls: URL[]; index: number }>({ urls: [], index: -1 })
  const [page, setPage] = useState<Page>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const { urls, index } = history
  const current = urls[index]

  useEffect(() => () => request.current?.abort(), [])

  async function visit(input: string, position?: number, base?: URL) {
    let target: URL
    try {
      target = previewURL(input, base)
    } catch (e) {
      setError((e as Error).message)
      return
    }
    const push = position === undefined && current?.href !== target.href
    const next = position ?? (push ? index + 1 : index)
    const entries = push ? urls.slice(0, next) : [...urls]
    entries[next] = target
    setHistory({ urls: entries, index: next })
    setAddress(target.href)
    title("웹 미리보기 · " + target.host)
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const load = previewClient(guest.vm, controller.signal)
    setError("")
    setPage(undefined)
    setLoading(true)
    try {
      const response = await load(target)
      const html = await previewDocument(response, load)
      if (controller.signal.aborted) return
      if (response.url.href !== target.href) {
        setHistory({ urls: entries.with(next, response.url), index: next })
        setAddress(response.url.href)
      }
      setPage({ url: response.url, status: response.status, html, load })
    } catch (e) {
      if (controller.signal.aborted) return
      setError(
        e instanceof PreviewError
          ? e.message
          : e instanceof DOMException && e.name === "TimeoutError"
            ? "서비스가 15초 동안 응답하지 않았습니다."
            : "연결할 수 없습니다. Linux에서 서비스가 실행 중인지, 포트가 맞는지 확인하세요.",
      )
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }
  function move(position: number) {
    void visit(urls[position].href, position)
  }

  const receive = useEffectEvent((event: MessageEvent) => {
    if (!page || event.origin !== "null" || event.source !== frame.current?.contentWindow?.[0]) return
    const { type, url, method } = event.data ?? {}
    if (type === "focus" && active) focus()
    if (type === "unsupported") setError("GET 양식만 지원합니다.")
    if (typeof url !== "string") return
    if (type === "navigate" && active) void visit(url, undefined, page.url)
    if (type === "fetch" && event.ports[0]) void reply(page, event.ports[0], url, method)
  })
  useLayoutEffect(() => {
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  }, [])

  return (
    <div className="preview">
      <form
        className="preview-bar"
        onSubmit={(e) => {
          e.preventDefault()
          e.currentTarget.querySelector("input")?.blur()
          void visit(address)
        }}
      >
        <button
          type="button"
          className="icon"
          aria-label="뒤로"
          disabled={index <= 0}
          onClick={() => move(index - 1)}
        >
          <ArrowLeft />
        </button>
        <button
          type="button"
          className="icon"
          aria-label="앞으로"
          disabled={index + 1 >= urls.length}
          onClick={() => move(index + 1)}
        >
          <ArrowRight />
        </button>
        {loading ? (
          <button
            type="button"
            className="icon"
            aria-label="불러오기 중지"
            onClick={() => {
              request.current?.abort()
              setLoading(false)
            }}
          >
            <X />
          </button>
        ) : (
          <button
            type="button"
            className="icon"
            aria-label="새로고침"
            disabled={!current}
            onClick={() => move(index)}
          >
            <RefreshCw />
          </button>
        )}
        {page && (
          <span className="preview-status" role="status" data-failed={page.status >= 400}>
            HTTP {page.status}
          </span>
        )}
        <input
          aria-label="서비스 주소"
          inputMode="url"
          enterKeyHint="go"
          autoCapitalize="off"
          autoComplete="off"
          spellCheck={false}
          value={address}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="localhost:8080"
        />
        <button type="submit" className="secondary" disabled={!address.trim()}>
          열기
        </button>
      </form>
      {error && (
        <div className="preview-error" role="alert">
          {error}
        </div>
      )}
      {page ? (
        <iframe
          title="웹 미리보기"
          ref={frame}
          srcDoc={previewWrapper}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const inner = e.currentTarget.contentDocument?.querySelector("iframe")
            if (inner && !inner.hasAttribute("srcdoc")) inner.srcdoc = page.html
          }}
        />
      ) : loading ? (
        <div className="preview-start" role="status">
          <LoaderCircle className="animate-spin" />
          서비스 연결 중
        </div>
      ) : (
        <div className="preview-start">
          <Server />
          <h3>Linux 웹 서비스 열기</h3>
          <p>실행 중인 서비스의 포트 번호나 localhost 주소를 입력하세요.</p>
          <div>
            {[3000, 5173, 8000, 8080].map((port) => (
              <button key={port} className="secondary" onClick={() => void visit(String(port))}>
                {port}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
