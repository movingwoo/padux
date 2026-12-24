// A top-level, non-isolated document is used only to register the first service worker.
// The kernel, terminal, storage and update code run in the isolated app.
const requested = "padux.install.requested"
async function prepare() {
  if (!sessionStorage.getItem(requested)) return
  const registration = await navigator.serviceWorker.register("/sw.js", {
    scope: "/",
    updateViaCache: "none",
  })
  if (!registration.active) await navigator.serviceWorker.ready
}
let timer
Promise.race([
  prepare(),
  new Promise((_, reject) => {
    timer = setTimeout(() => reject(Error("서비스 워커 준비 시간이 초과됐습니다.")), 25000)
  }),
])
  .then(() => location.replace("/"))
  .catch((error) => {
    sessionStorage.removeItem(requested)
    document.querySelector("p").textContent = "설치 준비 실패 · " + String(error.message)
    document.querySelector("a").hidden = false
  })
  .finally(() => clearTimeout(timer))
