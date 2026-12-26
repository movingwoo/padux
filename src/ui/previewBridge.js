// Runs inside the sandbox. The parent validates the sender, method and service on every request.
{
  const send = (data, ports = []) => parent.parent.postMessage(data, "*", ports)
  const navigate = (url) => send({ type: "navigate", url })
  addEventListener("pointerdown", () => send({ type: "focus" }), true)
  addEventListener("load", () => {
    const hash = new URL(document.baseURI).hash
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  })
  addEventListener("click", (event) => {
    const link = event.target.closest("a[href]")
    if (!link || event.defaultPrevented) return
    event.preventDefault()
    navigate(new URL(link.getAttribute("href"), document.baseURI).href)
  })
  addEventListener("submit", (event) => {
    if (event.defaultPrevented) return
    event.preventDefault()
    const form = event.target
    const submit = event.submitter
    const method = submit?.hasAttribute("formmethod") ? submit.formMethod : form.method
    if (method !== "get") return send({ type: "unsupported" })
    const url = new URL(
      submit?.getAttribute("formaction") ?? form.getAttribute("action") ?? "",
      document.baseURI,
    )
    url.search = new URLSearchParams(new FormData(form, event.submitter))
    navigate(url.href)
  })
  window.fetch = async (input, init) => {
    const req = new Request(input, init)
    const { port1, port2 } = new MessageChannel()
    const reply = new Promise((resolve) => (port1.onmessage = (event) => resolve(event.data)))
    send({ type: "fetch", url: req.url, method: req.method }, [port2])
    const result = await reply
    port1.close()
    if (!result) throw new TypeError("미리보기에서 요청할 수 없는 주소 또는 메서드입니다.")
    return new Response(result.body, { status: result.status, headers: { "Content-Type": result.type } })
  }
}
