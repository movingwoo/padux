import { test, expect, webkit, type Page } from "@playwright/test"
import { once } from "node:events"
import { hashPassword } from "../relay/credentials.ts"
import { buildVersion } from "../scripts/build-version.ts"
import { paduxServer } from "../scripts/serve.ts"
import pins from "../scripts/pins.json" with { type: "json" }
import type { Release } from "../src/core/release.ts"

const candidateVersion = "0.1.1"

function btn(p: Page, name: string) {
  return p.getByRole("button", { name, exact: true })
}
async function checkCurrentVersion(p: Page, version?: string) {
  const dialog = p.getByRole("dialog")
  const current = dialog.locator(".row").filter({ hasText: "현재 버전" })
  await expect(current.locator("strong")).toHaveText(version ? "Padux v" + version : "Padux 개발용 빌드")
  await expect(dialog).not.toContainText(/#\d+/)
}
async function checkVersion(p: Page, version?: string) {
  await btn(p, "설정").click()
  const dialog = p.getByRole("dialog")
  const updates = dialog.getByRole("button", { name: /업데이트/ })
  await expect(updates).toHaveAccessibleName("업데이트 " + (version ? "v" + version : "개발용 빌드"))
  await updates.click()
  await checkCurrentVersion(p, version)
  await btn(p, "닫기").click()
}
function observe(p: Page) {
  const errors: string[] = []
  p.on("pageerror", (e) => errors.push(e.message))
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 200))
  })
  return errors
}
async function shell(p: Page, script: string) {
  await p.locator(".focused .terminal textarea").focus()
  await p.keyboard.insertText(script)
  await p.keyboard.press("Enter")
}
async function resource(p: Page, label: string, value: number) {
  const scope = (await p.getByRole("dialog").isVisible()) ? p.getByRole("dialog") : p.getByRole("main")
  const field = scope.getByRole("combobox", { name: label, exact: true })
  await field.selectOption(String(value))
  await expect(field).toHaveValue(String(value))
}
async function install(p: Page) {
  await p.goto("/")
  await btn(p, "설치하고 시작").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 90000 })
}
async function stop(p: Page) {
  await btn(p, "저장 및 종료").click()
  await btn(p, "저장 후 종료").click()
  await expect(btn(p, "시작하기")).toBeVisible({ timeout: 55000 })
  await expect(p.getByRole("alert")).toHaveCount(0)
}
async function offline(p: Page) {
  await p.context().setOffline(true)
  await p.reload()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 60000 })
  await shell(p, "cat persist.txt")
  await expect(p.locator(".terminal")).toContainText("linux-aarch64")
}
test("cold start registers before isolation and waits for a distribution choice", async ({
  page: p,
  context,
  request,
}) => {
  const images: string[] = []
  context.on("request", (r) => {
    if (r.url().endsWith(".erofs")) images.push(r.url())
  })
  const response = await request.get("/")
  expect(response.headers()["cross-origin-embedder-policy"]).toBeUndefined()
  await p.goto("/")
  await expect(btn(p, "설치하고 시작")).toBeEnabled()
  await checkVersion(p, buildVersion)
  expect(await p.evaluate(() => [crossOriginIsolated, !!navigator.serviceWorker.controller])).toEqual([
    true,
    true,
  ])
  await expect(btn(p, "Debian")).toHaveAttribute("aria-pressed", "true")
  await expect(p.getByText(/개발 환경 · APT/)).toHaveCount(0)
  await btn(p, "Alpine").click()
  await expect(p.getByRole("heading", { name: "Alpine 설치" })).toBeVisible()
  await expect(btn(p, "Alpine")).toHaveAttribute("aria-pressed", "true")
  await expect(p.getByText(/가벼운 셸 · APK/)).toHaveCount(0)
  await expect(p.getByRole("combobox", { name: "CPU" })).toBeVisible()
  await p.goto("/?source=shortcut")
  await expect(btn(p, "설치하고 시작")).toBeEnabled()
  expect(await p.evaluate(() => crossOriginIsolated)).toBe(true)
  await p.setViewportSize({ width: 640, height: 390 })
  await expect(p.getByRole("heading", { level: 1 })).toBeInViewport({ ratio: 1 })
  await btn(p, "설치하고 시작").scrollIntoViewIfNeeded()
  await expect(btn(p, "설치하고 시작")).toBeInViewport({ ratio: 1 })
  expect(images).toEqual([])
})
test("fresh install, range, PTY, Korean files, split, lock, offline cold boot", async ({
  page: p,
  context,
}) => {
  const errors = observe(p)
  const sent: string[] = []
  context.on("request", (request) => {
    if (/\/(auth|wisp)\//.test(request.url())) sent.push(request.url())
  })
  await install(p)
  const checks = await p.evaluate(async () => {
    const r = JSON.parse((await (await fetch("/updates/stable.json")).json()).payload)
    const url = r.files.find((f: { kind: string }) => f.kind === "image").url
    const head = await fetch(url, { method: "HEAD" })
    const chunk = await fetch(url, { headers: { Range: "bytes=16-23" } })
    const invalid = await fetch(url, { headers: { Range: "bytes=9999999999-" } })
    return [
      crossOriginIsolated,
      head.status,
      head.headers.get("Content-Length"),
      chunk.status,
      chunk.headers.get("Content-Range"),
      chunk.headers.get("ETag") === head.headers.get("ETag"),
      (await chunk.arrayBuffer()).byteLength,
      invalid.status,
    ]
  })
  expect(checks).toEqual([true, 200, String(pins.size), 206, "bytes 16-23/" + pins.size, true, 8, 416])
  const other = await context.newPage()
  await other.goto("/")
  await btn(other, "시작하기").click()
  await expect(other.getByRole("alert")).toContainText("다른 창")
  await other.close()
  await shell(p, "echo linux-$(uname -m) > persist.txt; echo 한글입력")
  await expect(p.locator(".terminal")).toContainText("한글입력")
  await btn(p, "화면 분할").click()
  await p.getByRole("dialog").getByRole("button", { name: "새 터미널", exact: true }).click()
  await expect(p.locator(".terminal:visible")).toHaveCount(2)
  await expect(p.locator(".focused .terminal")).toContainText("~/Projects")
  await shell(p, "cat persist.txt")
  await expect(p.locator(".focused .terminal")).toContainText("linux-aarch64")
  await expect(p.locator(".pane:not(.focused) .terminal")).not.toContainText("linux-aarch64")
  await btn(p, "위치 교환").click()
  await expect(p.locator(".pane.focused")).toHaveCSS("left", "0px")
  await p.getByRole("separator").press("ArrowRight")
  const ratio = await p.getByRole("separator").getAttribute("aria-valuenow")
  await p.setViewportSize({ width: 600, height: 840 })
  await expect(p.locator(".terminal:visible")).toHaveCount(1)
  await p.setViewportSize({ width: 1194, height: 810 })
  await expect(p.locator(".terminal:visible")).toHaveCount(2)
  await expect(p.getByRole("separator")).toHaveAttribute("aria-valuenow", ratio!)
  await btn(p, "파일").click()
  await p
    .locator('input[type="file"]:not([webkitdirectory])')
    .first()
    .setInputFiles({ name: "문서.txt", mimeType: "text/plain", buffer: Buffer.from("안녕하세요") })
  await btn(p, "연결").click()
  await btn(p, "닫기").click()
  await btn(p, "파일").click()
  await btn(p, "작업 사본 만들기").click()
  await expect(p.getByText(/복사 완료/)).toBeVisible()
  await btn(p, "연결 해제").click()
  await btn(p, "내보내기 준비").click()
  await expect(p.getByRole("link", { name: "다운로드" })).toHaveAttribute("download", "가져온 파일.tar")
  await btn(p, "닫기").click()
  await stop(p)
  await btn(p, "설정").click()
  await resource(p, "CPU", 1)
  await resource(p, "RAM", 1024)
  await btn(p, "닫기").click()
  await offline(p)
  await btn(p, "설정").click()
  await expect(p.getByText(/1 CPU · 1024 MiB/)).toBeVisible()
  await btn(p, "닫기").click()
  await stop(p)
  expect(errors).toEqual([])
  expect(sent).toEqual([])
})

test("project exports expire on close, directory change and same-name reimport", async ({ page: p }) => {
  await install(p)
  await shell(p, "mkdir A B; echo first-$(uname -m) > A/note.txt; cat A/note.txt")
  await expect(p.locator(".terminal")).toContainText("first-aarch64")
  const path = p.getByPlaceholder("프로젝트/파일.txt")
  const download = p.getByRole("link", { name: "다운로드" })
  const prepare = async () => {
    await btn(p, "내보내기 준비").click()
    await expect(download).toHaveAttribute("download", "note.txt")
    await expect(download).toHaveAttribute("href", /^blob:/)
    return download.evaluate(async (link) => (await fetch(link.getAttribute("href")!)).text())
  }
  await btn(p, "파일").click()
  await path.fill("A/note.txt")
  expect(await prepare()).toBe("first-aarch64\n")
  await btn(p, "닫기").click()
  await shell(p, "echo updated-$(uname -m) > A/note.txt; cat A/note.txt")
  await expect(p.locator(".terminal")).toContainText("updated-aarch64")
  await btn(p, "파일").click()
  await expect(download).toHaveCount(0)
  await expect(path).toHaveValue("A/note.txt")
  expect(await prepare()).toBe("updated-aarch64\n")
  await expect(p.getByRole("dialog")).toContainText("~/Projects/A/note.txt")
  await expect(p.getByRole("dialog")).toContainText("준비 시각")
  await path.fill("B")
  await expect(download).toHaveCount(0)
  await path.fill("A/note.txt")
  await prepare()
  await btn(p, "닫기").click()
  await btn(p, "개발 도구").click()
  await p.getByPlaceholder("프로젝트 이름 · 비우면 기본 경로").fill("B")
  await btn(p, "작업 위치 선택").click()
  await expect(p.getByRole("dialog")).toContainText("현재 경로 · /home/user/Projects/B")
  await btn(p, "닫기").click()
  await btn(p, "파일").click()
  await expect(path).toHaveValue("B")
  await expect(download).toHaveCount(0)
  await btn(p, "닫기").click()
  // The terminal can move the directory without changing the selected project.
  await shell(p, "mv B previous; echo old-$(uname -m) > previous/note.txt; cat previous/note.txt")
  await expect(p.locator(".terminal")).toContainText("old-aarch64")
  await btn(p, "파일").click()
  await path.fill("previous/note.txt")
  expect(await prepare()).toBe("old-aarch64\n")
  await p
    .locator('input[type="file"]:not([webkitdirectory])')
    .first()
    .setInputFiles({
      name: "note.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("replacement"),
    })
  await btn(p, "연결").click()
  await p.getByLabel("새 프로젝트 이름").fill("B")
  await btn(p, "작업 사본 만들기").click()
  await expect(p.getByText(/복사 완료/)).toBeVisible()
  await expect(download).toHaveCount(0)
  await expect(path).toHaveValue("B")
  await path.fill("B/note.txt")
  expect(await prepare()).toBe("replacement")
  await btn(p, "닫기").click()
  await stop(p)
})

// Debian includes Perl. Keep the whole HTTP fixture in the offline guest.
const webService = String.raw`
  $s = IO::Socket::INET->new(LocalAddr=>"127.0.0.1", LocalPort=>8080, Listen=>10) or die $!;
  $| = 1;
  print "preview-ready\n";
  while ($c = $s->accept) {
    $request = <$c>;
    while (<$c>) { last if /^\r?$/ }
    ($path) = $request =~ m{GET (\S+)};
    ($type, $body) =
      $path eq "/" ? ("text/html", q{
        <link rel="stylesheet" href="assets/site.css">
        <h1>Guest service</h1><span id="result"></span>
        <a href="/next?x=1">Next</a><a href="https://example.org/escape">External</a>
        <script src="/app.js"></script>
        <form action="/find"><input name="q" value="one"><button>Find</button></form>
        <img src="/logo.svg"><img src="https://example.org/escape">
      }) :
      $path eq "/assets/site.css" ? ("text/css", "h1{color:blue}") :
      $path eq "/logo.svg" ? ("image/svg+xml", q{<svg xmlns="http://www.w3.org/2000/svg" width="41" height="41"/>}) :
      $path eq "/app.js" ? ("text/javascript", q{
        fetch("/api").then(r=>r.text()).then(text=>document.getElementById("result").textContent=text)
      }) : ("text/plain", "Request: $path");
    $status = $path eq "/missing" ? "404 Not Found" : "200 OK";
    print $c "HTTP/1.1 $status\r\nContent-Type: $type\r\nConnection: close\r\n\r\n$body";
    close $c;
  }
`

test("offline guest web preview, navigation, isolation, split and close", async ({ page: p, context }) => {
  const errors = observe(p)
  await install(p)
  await context.setOffline(true)
  const sent: string[] = []
  context.on("request", (r) => {
    if (/localhost:8080|example\.org|\/(auth|wisp)\//.test(r.url())) sent.push(r.url())
  })
  await shell(
    p,
    "echo " + Buffer.from(webService).toString("base64") + " | base64 -d | perl -MIO::Socket::INET",
  )
  await expect(p.locator(".terminal")).toContainText("preview-ready")
  await btn(p, "화면 분할").click()
  await p.getByRole("dialog").getByRole("button", { name: "웹 미리보기" }).click()
  const input = p.getByLabel("서비스 주소")
  const web = p.frameLocator(".preview iframe").frameLocator("iframe")
  await expect(p.locator(".terminal")).toBeVisible()
  await expect(btn(p, "키보드")).toBeHidden()
  await input.fill("8081")
  await input.press("Enter")
  await expect(p.getByRole("alert")).toContainText("연결할 수 없습니다")
  await btn(p, "8080").click()
  await expect(web.getByRole("heading")).toHaveCSS("color", "rgb(0, 0, 255)")
  await expect(web.locator("#result")).toHaveText("Request: /api")
  await expect(web.locator("img").first()).toHaveJSProperty("naturalWidth", 41)
  await expect(p.getByText("HTTP 200")).toBeVisible()
  expect(
    await web.locator("body").evaluate(() => {
      try {
        return window.top!.document.title
      } catch {
        return window.origin
      }
    }),
  ).toBe("null")
  await web.getByText("External").click()
  await expect(p.getByRole("alert")).toBeVisible()
  await web.getByText("Next").click()
  await expect(web.locator("pre")).toHaveText("Request: /next?x=1")
  await expect(input).toHaveValue("http://localhost:8080/next?x=1")
  await btn(p, "뒤로").click()
  await expect(web.getByText("Next")).toBeVisible()
  await btn(p, "앞으로").click()
  await expect(web.locator("pre")).toHaveText("Request: /next?x=1")
  await btn(p, "뒤로").click()
  await web.getByText("Find").click()
  await expect(web.locator("pre")).toHaveText("Request: /find?q=one")
  await expect(btn(p, "앞으로")).toBeDisabled()
  await input.fill("127.0.0.1:8080/missing")
  await btn(p, "열기").click()
  await expect(p.getByText("HTTP 404")).toBeVisible()
  await btn(p, "새로고침").click()
  await expect(web.locator("pre")).toHaveText("Request: /missing")
  await p.setViewportSize({ width: 720, height: 780 })
  await expect(input).toBeInViewport()
  await p.locator(".focused").getByRole("button", { name: "창 닫기" }).click()
  await expect(p.locator(".preview")).toHaveCount(0)
  await expect(btn(p, "키보드")).toBeVisible()
  await stop(p)
  expect(sent).toEqual([])
  expect(errors).toEqual([])
})

test("WebKit persistent profile boots Debian offline", async ({ baseURL }, info) => {
  const ctx = await webkit.launchPersistentContext(info.outputPath("webkit"), {
    baseURL,
    viewport: { width: 1024, height: 768 },
    locale: "ko-KR",
  })
  try {
    const p = await ctx.newPage()
    const errors = observe(p)
    await install(p)
    await shell(p, "echo linux-$(uname -m) > persist.txt; cat persist.txt")
    await expect(p.locator(".terminal")).toContainText("linux-aarch64")
    await stop(p)
    await offline(p)
    await stop(p)
    await ctx.setOffline(false)
    await p.evaluate(async () => {
      const cache = await caches.open("padux-verified-v1")
      const [first] = await cache.keys()
      await cache.delete(first)
    })
    await p.reload()
    await btn(p, "온라인으로 앱 복구").click()
    await expect(btn(p, "시작하기")).toBeVisible()
    await btn(p, "Alpine").click()
    await resource(p, "CPU", 1)
    await resource(p, "RAM", 768)
    await resource(p, "디스크", 8)
    await btn(p, "설치하고 시작").click()
    await expect(p.locator(".terminal")).toContainText("~/Projects")
    await shell(p, "echo linux-$(uname -m) > persist.txt; cat /etc/alpine-release")
    await expect(p.locator(".terminal")).toContainText(pins.alpine.distro.split("-")[1])
    await btn(p, "실시간 자원 사용량").click()
    await expect(p.getByText("1 CPU · 768 MiB")).toBeVisible()
    await expect(p.getByRole("meter", { name: "CPU" })).toHaveAttribute("aria-valuenow", /^\d+$/)
    await btn(p, "닫기").click()
    await stop(p)
    await offline(p)
    const handler = String.raw`#!/bin/sh
while read -r line && [ "$line" != "$(printf '\r')" ]; do :; done
printf 'HTTP/1.0 200 OK\r\nContent-Type: text/html\r\n\r\n<h1>Alpine HTTP</h1>'`
    await shell(
      p,
      "echo " +
        Buffer.from(handler).toString("base64") +
        " | base64 -d > serve; chmod +x serve; nc -l -p 8000 -e ./serve & until grep -q ':1F40 ' /proc/net/tcp; do sleep .1; done; echo ready-$((8000))",
    )
    await expect(p.locator(".terminal")).toContainText("ready-8000")
    await btn(p, "웹 미리보기").click()
    await btn(p, "8000").click()
    await expect(p.frameLocator(".preview iframe").frameLocator("iframe").getByRole("heading")).toHaveText(
      "Alpine HTTP",
    )
    await btn(p, "창 닫기").click()
    await stop(p)
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
  }
})

test("backup imports to a different disk and can be rolled back", async ({ page: p }, info) => {
  const errors = observe(p)
  await install(p)
  await shell(p, "echo before > status.txt")
  await btn(p, "설정").click()
  await btn(p, "전체 백업 준비").click()
  const download = p.waitForEvent("download", { timeout: 45000 })
  await p.getByRole("link", { name: "다운로드" }).click()
  const file = await download
  const path = info.outputPath(file.suggestedFilename())
  await file.saveAs(path)
  await btn(p, "닫기").click()
  await shell(p, "echo after > status.txt; cat status.txt")
  await stop(p)
  await btn(p, "설정").click()
  p.once("dialog", async (d) => {
    await d.accept()
  })
  await p.locator('input[accept*=".gz"]').setInputFiles(path)
  await expect(p.getByRole("dialog")).toBeHidden({ timeout: 90000 })
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat status.txt")
  await expect(p.locator(".terminal")).toContainText("before")
  await stop(p)
  await btn(p, "설정").click()
  await p.getByRole("button", { name: /업데이트/ }).click()
  await p.getByRole("button", { name: /이전 버전으로 복구/ }).click()
  await expect(p.getByRole("dialog")).toBeHidden()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat status.txt")
  await expect(p.locator(".terminal")).toContainText("after")
  await stop(p)
  expect(errors).toEqual([])
})

test("a GitHub release alone cannot stage a build or affect offline data", async ({ page: p, context }) => {
  let checks = 0
  await context.route("**/updates/github.json", (route) => {
    checks++
    return route.fulfill({ json: { version: "0.1.0", ready: checks > 1 } })
  })
  await install(p)
  await shell(p, "echo linux-$(uname -m) > persist.txt; cat persist.txt")
  await expect(p.locator(".terminal")).toContainText("linux-aarch64")
  await stop(p)
  expect(checks).toBe(0)
  await btn(p, "온라인").click()
  await btn(p, "설정").click()
  await p.getByRole("button", { name: /업데이트/ }).click()
  const dialog = p.getByRole("dialog")
  await btn(p, "업데이트 확인").click()
  await expect(dialog).toContainText("Padux v0.1.0")
  await expect(dialog).toContainText("설치 파일을 준비 중")
  await btn(p, "업데이트 확인").click()
  await expect(dialog).toContainText("./install.sh --update")
  await expect(dialog.getByRole("button", { name: /업데이트 준비/ })).toHaveCount(0)
  await btn(p, "닫기").click()
  await btn(p, "설정").click()
  await expect(btn(p, "업데이트 호스트 업데이트")).toBeVisible()
  await btn(p, "닫기").click()
  await btn(p, "오프라인").click()
  await offline(p)
  await stop(p)
  expect(checks).toBe(2)
})

async function signedCandidate(edit: (release: Release) => void) {
  const { readFileSync } = await import("node:fs")
  const { sign } = await import("node:crypto")
  const envelope = JSON.parse(readFileSync(".cache/next/updates/stable.json", "utf8"))
  const release = JSON.parse(envelope.payload)
  edit(release)
  envelope.payload = JSON.stringify(release)
  envelope.signature = sign("sha256", Buffer.from(envelope.payload), {
    key: readFileSync(process.env.PADUX_KEY || ".local/dev.pem"),
    dsaEncoding: "ieee-p1363",
  }).toString("base64")
  return { envelope, release }
}

async function stageNext(p: Page) {
  const context = p.context()
  const downloads: string[] = []
  const { envelope, release } = await signedCandidate((r) => {
    r.version = candidateVersion
    r.summary = "Padux v" + candidateVersion
  })
  await context.route("**/updates/github.json", (route) => route.fulfill({ status: 503 }))
  await context.route("**/updates/stable.json", (route) => route.fulfill({ json: envelope }))
  for (const f of [...release.files, release.alpine]) {
    await context.route("**" + f.url, (route) => {
      downloads.push(f.kind)
      return route.fulfill({ path: ".cache/next" + f.url })
    })
  }
  await btn(p, "온라인").click()
  await expect(btn(p, "온라인")).toHaveAttribute("aria-pressed", "true")
  await btn(p, "설정").click()
  await p.getByRole("button", { name: /업데이트/ }).click()
  await btn(p, "업데이트 확인").click()
  await p.getByRole("button", { name: /업데이트 준비/ }).click()
  return downloads
}

test("WebKit accepts the trial frame's signed update and reopens the Alpine disk offline", async ({}, info) => {
  // WebKit can bypass Playwright routes for requests made under the service worker.
  // Restart the real host on the same origin with a signed candidate instead.
  const status = async () => ({ version: "0.1.1", ready: true })
  const password = hashPassword("12345678")
  let host = paduxServer("dist", password, status).listen(0, "127.0.0.1")
  await once(host, "listening")
  const address = host.address()
  if (!address || typeof address === "string") throw Error("Missing HTTP address")
  const ctx = await webkit.launchPersistentContext(info.outputPath("webkit-update"), {
    baseURL: "http://127.0.0.1:" + address.port,
  })
  try {
    const p = await ctx.newPage()
    const errors = observe(p)
    await p.goto("/")
    await btn(p, "Alpine").click()
    await btn(p, "설치하고 시작").click()
    await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 60000 })
    await shell(p, "echo linux-$(uname -m) > persist.txt; cat persist.txt")
    await expect(p.locator(".terminal")).toContainText("linux-aarch64")
    await stop(p)
    await btn(p, "온라인").click()
    await btn(p, "설정").click()
    await p.getByRole("button", { name: /업데이트/ }).click()
    await btn(p, "업데이트 확인").click()
    await expect(p.getByRole("dialog")).toContainText("./install.sh --update")
    await host[Symbol.asyncDispose]()
    host = paduxServer(".cache/next", password, status).listen(address.port, "127.0.0.1")
    await once(host, "listening")
    await btn(p, "업데이트 확인").click()
    await p.getByRole("button", { name: /업데이트 준비/ }).click()
    await btn(p, "저장 후 재시작").click()
    await expect(p.getByRole("dialog")).toBeHidden({ timeout: 60000 })
    await btn(p, "오프라인").click()
    await btn(p, "설정").click()
    await p.getByRole("button", { name: /업데이트/ }).click()
    await checkCurrentVersion(p, buildVersion)
    await expect(p.getByRole("dialog")).toContainText("업데이트 완료")
    await btn(p, "닫기").click()
    await offline(p)
    await stop(p)
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
    host.close()
  }
})

test("closing a tab during candidate startup retains the previous release and project", async ({
  page: p,
  context,
}) => {
  await install(p)
  await shell(p, "echo linux-$(uname -m) > persist.txt; cat persist.txt")
  await expect(p.locator(".terminal")).toContainText("linux-aarch64")
  await stop(p)
  await stageNext(p)
  const trial = p.waitForEvent("framenavigated", (frame) => frame.url().endsWith("#trial"))
  await btn(p, "저장 후 재시작").click()
  await trial
  await p.close()
  const next = await context.newPage()
  await next.goto("/")
  await btn(next, "오프라인").click()
  await expect(btn(next, "업데이트 가능 · v" + candidateVersion)).toBeVisible()
  await btn(next, "설정").click()
  const settings = next.getByRole("dialog")
  await btn(next, "업데이트 새 버전").click()
  await checkCurrentVersion(next, buildVersion)
  await expect(
    settings.getByRole("heading", { name: "Padux v" + candidateVersion, exact: true }),
  ).toBeVisible()
  await btn(next, "닫기").click()
  await offline(next)
  await stop(next)
})

test("signed update, unchanged Debian reuse, candidate boot, rollback", async ({ page: p }) => {
  const errors = observe(p)
  await install(p)
  await shell(p, "echo project-v1 > persist.txt")
  await stop(p)
  const downloads = await stageNext(p)
  expect(downloads).not.toContain("image")
  await btn(p, "저장 후 재시작").click()
  await expect(p.getByRole("dialog")).toBeHidden({ timeout: 90000 })
  await checkVersion(p, candidateVersion)
  expect(downloads).not.toContain("kernel")
  expect(downloads).not.toContain("image")
  await btn(p, "오프라인").click()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat persist.txt")
  await expect(p.locator(".terminal")).toContainText("project-v1")
  await stop(p)
  await btn(p, "설정").click()
  await p.getByRole("button", { name: /업데이트/ }).click()
  await p.getByRole("button", { name: /이전 버전으로 복구/ }).click()
  await expect(p.getByRole("dialog")).toBeHidden()
  await checkVersion(p, buildVersion)
  expect(errors).toEqual([])
})

test("interrupted install reuses verified files and refuses corrupt Debian", async ({ page: p, context }) => {
  let images = 0,
    kernels = 0
  await context.route("**/images/*.erofs", (route) => {
    images++
    if (images === 1) return route.abort()
    if (images === 2) return route.fulfill({ body: Buffer.from("invalid image") })
    return route.continue()
  })
  context.on("request", (r) => {
    if (r.url().includes("/unkernel-") && r.headers()["x-padux-download"]) kernels++
  })
  await p.goto("/")
  await btn(p, "설치하고 시작").click()
  await expect(p.getByRole("alert")).toBeVisible()
  await expect(p.locator(".terminal")).toHaveCount(0)
  await btn(p, "설치하고 시작").click()
  await expect(p.getByRole("alert")).toContainText("불일치")
  await expect(p.locator(".terminal")).toHaveCount(0)
  await btn(p, "설치하고 시작").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 60000 })
  expect(kernels).toBe(1)
  await stop(p)
})

test("failed online authentication cannot open the disk or poison offline boot", async ({
  page: p,
  context,
}) => {
  const seen: string[] = []
  let status = 401
  await context.route("**/auth/session", (route) => {
    seen.push(route.request().url())
    return route.fulfill({ status })
  })
  await install(p)
  await stop(p)
  await btn(p, "온라인").click()
  await btn(p, "시작하기").click()
  await expect(p.getByRole("link", { name: "개인 중계 로그인" })).toHaveAttribute("href", "/auth/login")
  await expect(p.locator(".terminal")).toHaveCount(0)
  await btn(p, "오프라인").click()
  await btn(p, "온라인").click()
  status = 403
  await btn(p, "시작하기").click()
  await expect(p.getByRole("alert")).toContainText("소유자")
  await btn(p, "오프라인").click()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await stop(p)
  expect(seen.length).toBe(2)
})
test("missing existing OPFS disk never becomes a new empty disk", async ({ page: p }) => {
  await install(p)
  await stop(p)
  await p.evaluate(async () => {
    const parent = await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")
    for await (const name of parent.keys()) await parent.removeEntry(name, { recursive: true })
  })
  await btn(p, "시작하기").click()
  await expect(p.getByRole("alert")).toContainText("기존 디스크")
  await expect(p.locator(".terminal")).toHaveCount(0)
  const count = await p.evaluate(async () => {
    const parent = await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")
    let n = 0
    for await (const _ of parent.keys()) n++
    return n
  })
  expect(count).toBe(0)
})

test("incompatible candidate uses a clone and the original still boots after failure", async ({
  page: p,
  context,
}) => {
  await install(p)
  await shell(p, "echo old-slot > old.txt; cat old.txt")
  await stop(p)
  const disks = () =>
    p.evaluate(async () => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")
      const list: string[] = []
      for await (const name of dir.keys()) list.push(name)
      return list.sort()
    })
  const before = await disks()
  const { envelope, release: candidate } = await signedCandidate((r) => {
    r.components.debian = "incompatible-test-image"
  })
  await context.route("**/updates/stable.json", (route) => route.fulfill({ json: envelope }))
  for (const f of [...candidate.files, candidate.alpine]) {
    await context.route("**" + f.url, (route) => route.fulfill({ path: ".cache/next" + f.url }))
  }
  await btn(p, "온라인").click()
  await btn(p, "설정").click()
  await p.getByRole("button", { name: /업데이트/ }).click()
  await btn(p, "업데이트 확인").click()
  await p.getByRole("button", { name: /업데이트 준비/ }).click()
  await btn(p, "저장 후 재시작").click()
  await expect(p.getByRole("alert")).toContainText("Debian 이미지 정보 불일치", { timeout: 90000 })
  expect(await disks()).toEqual(before)
  await p.reload()
  await btn(p, "오프라인").click()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat old.txt")
  await expect(p.locator(".terminal")).toContainText("old-slot")
  await stop(p)
})

test("service worker restores evicted app files without replacing the disk", async ({ page: p, context }) => {
  await install(p)
  await shell(p, "echo survives > restore-check; cat restore-check")
  await expect(p.locator(".terminal")).toContainText("survives")
  await stop(p)
  await p.evaluate(async () => {
    await caches.delete("padux-verified-v1")
  })
  await context.setOffline(true)
  await p.reload()
  await btn(p, "온라인으로 앱 복구").click()
  await expect(p.getByText(/복구 실패/)).toBeVisible()
  await context.setOffline(false)
  await btn(p, "온라인으로 앱 복구").click()
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat restore-check")
  await expect(p.locator(".terminal")).toContainText("survives")
  await stop(p)
})

test("Alpine standalone install, live resource meters, disk growth and offline isolation", async ({
  page: p,
  context,
}) => {
  const errors = observe(p)
  const fetched: string[] = []
  context.on("request", (r) => {
    if (r.url().endsWith(".erofs") && r.headers()["x-padux-download"]) fetched.push(new URL(r.url()).pathname)
  })
  await p.goto("/")
  await expect(btn(p, "설치하고 시작")).toBeEnabled()
  const release = await p.evaluate(async () =>
    JSON.parse((await (await fetch("/updates/stable.json")).json()).payload),
  )
  await btn(p, "Alpine").click()
  await resource(p, "CPU", 4)
  await resource(p, "RAM", 2048)
  await resource(p, "디스크", 8)
  await btn(p, "설치하고 시작").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 60000 })
  expect(fetched).toEqual([release.alpine.url])
  await shell(p, "cat /etc/alpine-release; echo alpine-$(uname -m) > who.txt; cat who.txt")
  await expect(p.locator(".terminal")).toContainText(pins.alpine.distro.split("-")[1])
  await expect(p.locator(".terminal")).toContainText("alpine-aarch64")
  await btn(p, "실시간 자원 사용량").click()
  const meters = p.getByRole("meter")
  await expect(meters).toHaveCount(3)
  for (const meter of await meters.all()) await expect(meter).toHaveAttribute("aria-valuenow", /^\d+$/)
  await expect(p.getByText("4 CPU · 2048 MiB")).toBeVisible()
  await expect(p.locator(".usage-panel")).toContainText(/7\.\d GiB/)
  await expect(p.getByRole("combobox", { name: "디스크" })).toBeDisabled()
  await btn(p, "닫기").click()
  await shell(p, "dd if=/dev/zero of=bytes.bin bs=1M count=12; du -h bytes.bin")
  await expect(p.locator(".terminal")).toContainText("12.0M")
  await btn(p, "실시간 자원 사용량").click()
  await expect(p.locator(".metric").last()).toContainText(/1[2-4]\.\d MiB/)
  await btn(p, "닫기").click()
  await btn(p, "개발 도구").click()
  await expect(btn(p, "Git 설치")).toBeVisible()
  await expect(btn(p, "Docker 준비")).toHaveCount(0)
  await btn(p, "닫기").click()
  await stop(p)
  await expect(p.locator('select[aria-label="디스크"] option[value="4"]')).toHaveCount(0)
  await resource(p, "디스크", 16)
  p.once("dialog", (d) => d.accept())
  await btn(p, "시작하기").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "cat who.txt")
  await expect(p.locator(".terminal")).toContainText("alpine-aarch64")
  await btn(p, "실시간 자원 사용량").click()
  await expect(p.locator(".usage-panel")).toContainText(/15\.\d GiB/)
  await btn(p, "닫기").click()
  await stop(p)
  await btn(p, "Debian").click()
  await expect(p.getByRole("combobox", { name: "RAM" })).toHaveValue("1536")
  await btn(p, "설치하고 시작").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects", { timeout: 60000 })
  expect(fetched).toEqual([
    release.alpine.url,
    release.files.find((f: { kind: string }) => f.kind === "image").url,
  ])
  await shell(p, "test ! -e who.txt && echo debian-$(uname -m) > who.txt; cat who.txt")
  await expect(p.locator(".terminal")).toContainText("debian-aarch64")
  await stop(p)
  await context.setOffline(true)
  await p.reload()
  const notices = await p.evaluate(
    async (url) => (await fetch(url)).text(),
    `/releases/${release.number}/licenses.txt`,
  )
  const { readFileSync } = await import("node:fs")
  for (const file of [
    "LICENSE",
    "node_modules/lucide-react/LICENSE",
    "node_modules/@fontsource-variable/jetbrains-mono/LICENSE",
    "node_modules/unkernel/LICENSE",
    "node_modules/unkernel/LICENSE-MIT",
    "node_modules/unkernel/THIRD-PARTY.md",
  ]) {
    expect(notices).toContain(readFileSync(file, "utf8").trim())
  }
  for (const name of ["Alpine", "Debian"]) {
    await btn(p, name).click()
    await expect(btn(p, name)).toHaveAttribute("aria-pressed", "true")
    await expect(p.getByRole("combobox", { name: "디스크" })).toHaveValue(name === "Alpine" ? "16" : "4")
    await expect(p.getByRole("combobox", { name: "CPU" })).toHaveValue(name === "Alpine" ? "4" : "2")
    await btn(p, "시작하기").click()
    await expect(p.locator(".terminal")).toContainText("~/Projects")
    await shell(p, "cat who.txt")
    await expect(p.locator(".terminal")).toContainText(name.toLowerCase() + "-aarch64")
    await stop(p)
  }
  expect(errors).toEqual([])
})

test("both distributions survive an Alpine restore and staged upgrade", async ({
  page: p,
  context,
}, info) => {
  const errors = observe(p)
  await install(p)
  await shell(p, "echo keep-$(uname -m) > same.txt; cat same.txt")
  await expect(p.locator(".terminal")).toContainText("keep-aarch64")
  await stop(p)
  await btn(p, "Alpine").click()
  await resource(p, "CPU", 1)
  await resource(p, "RAM", 512)
  await btn(p, "설치하고 시작").click()
  await expect(p.locator(".terminal")).toContainText("~/Projects")
  await shell(p, "echo image-$(uname -m) > same.txt; cat same.txt")
  await expect(p.locator(".terminal")).toContainText("image-aarch64")
  await btn(p, "설정").click()
  await btn(p, "전체 백업 준비").click()
  const nextFile = p.waitForEvent("download")
  await p.getByRole("link", { name: "다운로드" }).click()
  const backup = await nextFile
  expect(backup.suggestedFilename()).toMatch(/^padux-alpine-/)
  const path = info.outputPath(backup.suggestedFilename())
  await backup.saveAs(path)
  await btn(p, "닫기").click()
  await shell(p, "rm same.txt; echo gone")
  await stop(p)
  await btn(p, "Debian").click()
  await expect(btn(p, "Debian")).toHaveAttribute("aria-pressed", "true")
  await btn(p, "설정").click()
  await p.locator('input[accept*=".gz"]').setInputFiles(path)
  await expect(p.getByRole("alert")).toContainText("현재 Debian")
  await btn(p, "닫기").click()
  await btn(p, "Alpine").click()
  await expect(btn(p, "Alpine")).toHaveAttribute("aria-pressed", "true")
  await btn(p, "설정").click()
  p.once("dialog", (d) => d.accept())
  await p.locator('input[accept*=".gz"]').setInputFiles(path)
  await expect(p.getByRole("dialog")).toBeHidden({ timeout: 60000 })
  await expect(btn(p, "Alpine")).toHaveAttribute("aria-pressed", "true")
  const downloads = await stageNext(p)
  await btn(p, "저장 후 재시작").click()
  await expect(p.getByRole("dialog")).toBeHidden({ timeout: 90000 })
  await checkVersion(p, candidateVersion)
  expect(downloads).not.toContain("image")
  await btn(p, "오프라인").click()
  await context.setOffline(true)
  for (const [distro, expected] of [
    ["Alpine", "image-aarch64"],
    ["Debian", "keep-aarch64"],
  ]) {
    await btn(p, distro).click()
    await expect(btn(p, distro)).toHaveAttribute("aria-pressed", "true")
    await btn(p, "시작하기").click()
    await expect(p.locator(".terminal")).toContainText("~/Projects")
    await shell(p, "cat same.txt")
    await expect(p.locator(".terminal")).toContainText(expected)
    await stop(p)
  }
  expect(errors).toEqual([])
})
