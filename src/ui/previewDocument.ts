import { PreviewError, previewURL, type previewClient, type PreviewResponse } from "../guest/preview.ts"
import bridge from "./previewBridge.js?raw"

type Load = ReturnType<typeof previewClient>

function dataURL({ body, type }: PreviewResponse) {
  const reader = new FileReader()
  return new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(new Blob([body], { type: type.split(";")[0] }))
  })
}

// The outer document's frame-src also applies to navigations initiated by guest scripts.
// Only the inner, opaque sandbox ever receives guest markup.
export const previewWrapper = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src 'none'; form-action 'none';
  base-uri http://localhost:* http://127.0.0.1:*; style-src 'unsafe-inline' data:; script-src 'unsafe-inline' data:;
  img-src data:; media-src data:; font-src data:">
<style>body{margin:0}iframe{display:block;border:0;width:100%;height:100vh}</style>
<iframe title="Linux 웹 페이지" sandbox="allow-scripts allow-forms" referrerpolicy="no-referrer"></iframe>`

export async function previewDocument(page: PreviewResponse, load: Load) {
  const { url, body, type } = page
  const doc = document.implementation.createHTMLDocument()
  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
  if (type.split(";")[0].trim().toLowerCase() === "text/html") {
    // Parse without a browsing context so loading HTML cannot trigger Padux network requests.
    doc.documentElement.innerHTML = decode(body)
  } else if (/^image\//i.test(type)) {
    const image = doc.createElement("img")
    image.src = await dataURL(page)
    image.style.maxWidth = "100%"
    doc.body.append(image)
  } else {
    const pre = doc.createElement("pre")
    pre.style.cssText = "white-space:pre-wrap;overflow-wrap:anywhere"
    pre.textContent = decode(body)
    doc.body.append(pre)
  }

  const base = doc.createElement("base")
  const href = doc.querySelector("base[href]")?.getAttribute("href")
  base.href = href ? previewURL(href, url).href : url.href
  doc
    .querySelectorAll("base, meta[http-equiv=refresh i], link:not([rel~=stylesheet i])")
    .forEach((el) => el.remove())

  // Resolve files in the guest. CSS URLs are relative to the stylesheet, not the page.
  async function file(path: string, parent: URL) {
    const response = await load(previewURL(path, parent))
    if (response.status >= 400) throw Error()
    return response
  }
  async function resource(path: string, parent: URL) {
    if (/^(?:data:|#)/i.test(path)) return path
    try {
      return await dataURL(await file(path, parent))
    } catch {
      return "data:,"
    }
  }
  async function css(text: string, parent: URL) {
    const pattern = /url\(\s*(['"]?)([^'"()]+)\1\s*\)/gi
    const replacements = await Promise.all(
      [...text.matchAll(pattern)].map(async ([, , path]) => 'url("' + (await resource(path, parent)) + '")'),
    )
    let index = 0
    return text.replace(pattern, () => replacements[index++])
  }
  const root = new URL(base.href)
  doc.querySelectorAll("[srcset]").forEach((el) => el.removeAttribute("srcset"))
  const elements = doc.querySelectorAll("img[src], script[src], link[href], style, [style]")
  if (elements.length > 5000) throw new PreviewError("미리보기로 처리할 페이지 요소가 너무 많습니다.")
  await Promise.all(
    Array.from(elements, async (el) => {
      if (el.hasAttribute("style")) el.setAttribute("style", await css(el.getAttribute("style")!, root))
      if (el.localName === "style") el.textContent = await css(el.textContent ?? "", root)
      if (el.localName === "link" && el.hasAttribute("href")) {
        try {
          const sheet = await file(el.getAttribute("href")!, root)
          const text = await css(decode(sheet.body), sheet.url)
          el.setAttribute("href", "data:text/css;charset=utf-8," + encodeURIComponent(text))
        } catch {
          el.remove()
        }
      }
      if (el.matches("img[src], script[src]"))
        el.setAttribute("src", await resource(el.getAttribute("src")!, root))
    }),
  )
  const script = doc.createElement("script")
  script.textContent = bridge
  doc.head.prepend(base, script)
  return "<!doctype html>" + doc.documentElement.outerHTML
}
