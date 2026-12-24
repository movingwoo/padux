import { createRoot } from "react-dom/client"
import "@wterm/dom/css"
import "./styles.css"
import { App } from "./App.tsx"
import { trialFrame } from "./core/upgrade.ts"
import { controlled } from "./core/install.ts"

if (window.parent !== window && location.hash === "#trial") trialFrame()
else if (
  !globalThis.crossOriginIsolated &&
  (location.pathname === "/" || location.pathname === "/index.html") &&
  navigator.serviceWorker &&
  (!navigator.serviceWorker.controller || location.search)
) {
  const root = document.getElementById("root")!
  root.style.cssText = "padding:25vh 20px;color:#edf2f8;text-align:center"
  root.textContent = "Padux · 오프라인 실행 준비 중"
  // On a cold Safari start, registration may hang if an isolated document ran first.
  controlled().then(
    () => location.replace("/"),
    (e) => {
      root.setAttribute("role", "alert")
      root.textContent = "설치 준비 실패 · " + String(e.message)
      const retry = document.createElement("button")
      retry.textContent = "다시 시도"
      retry.onclick = () => location.reload()
      root.append(document.createElement("br"), retry)
    },
  )
} else createRoot(document.getElementById("root")!).render(<App />)
