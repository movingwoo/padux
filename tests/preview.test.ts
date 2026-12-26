import test from "node:test"
import assert from "node:assert/strict"
import { previewClient, previewURL } from "../src/guest/preview.ts"

test("preview accepts explicit guest HTTP addresses and port shortcuts", () => {
  assert.equal(previewURL(" 8080/posts?q=one#two ").href, "http://localhost:8080/posts?q=one#two")
  assert.equal(previewURL("localhost").href, "http://localhost/")
  assert.equal(previewURL("http://127.0.0.1:65535").port, "65535")
  const base = previewURL("localhost:8000/a/b")
  assert.equal(previewURL("../data.json", base).href, "http://localhost:8000/data.json")
  for (const invalid of [
    "",
    "0",
    "65536",
    "-1",
    "https://localhost:443",
    "127.0.0.2",
    "//localhost",
    "file:///etc/hosts",
    "http://user@localhost",
    "localhost:80@example.org",
    "localhost.example.org",
  ])
    assert.throws(() => previewURL(invalid))
  for (const invalid of [
    "//localhost:8001",
    "//127.0.0.1:8000",
    "//example.org",
    "http://me@localhost:8000",
    "javascript:alert(0)",
  ])
    assert.throws(() => previewURL(invalid, base))
})

test("preview follows local redirects, preserving HTTP errors and sending no Padux headers", async () => {
  const calls: string[] = []
  const load = previewClient(
    {
      async fetch(url, init) {
        assert.equal(init?.headers, undefined)
        assert.equal(init?.method, "GET")
        calls.push(String(url))
        return calls.length === 1
          ? new Response(null, { status: 302, headers: { Location: "../status?q=ok" } })
          : new Response("missing", {
              status: 404,
              headers: { "Content-Type": "text/plain", "Set-Cookie": "ignored=1" },
            })
      },
    },
    new AbortController().signal,
  )
  const result = await load(previewURL("8080/a/start"))
  assert.deepEqual(calls, ["http://localhost:8080/a/start", "http://localhost:8080/status?q=ok"])
  assert.equal(result.url.href, calls[1])
  assert.equal(result.status, 404)
  assert.equal(new TextDecoder().decode(result.body), "missing")
})

test("preview bounds redirects, response size and cancellation", async () => {
  const url = previewURL("8080")
  const controller = new AbortController()
  const load = (respond: () => Response) =>
    previewClient(
      {
        async fetch(_url, init) {
          init?.signal?.throwIfAborted()
          return respond()
        },
      },
      controller.signal,
    )(url)
  for (const location of ["http://localhost:9000/", "https://example.org/", "/loop"])
    await assert.rejects(load(() => new Response(null, { status: 307, headers: { location } })))
  await assert.rejects(
    load(() => new Response(new Uint8Array(16 * 1024 * 1024 + 1))),
    /16 MiB/,
  )
  controller.abort()
  await assert.rejects(
    load(() => new Response()),
    { name: "AbortError" },
  )
})
