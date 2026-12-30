import assert from "node:assert/strict"
import test from "node:test"
import { failure, githubFiles, retryTime, WorkspaceError } from "./github.mjs"

test("GitHub throttling uses supplied times and keeps service details private", () => {
  const now = Date.UTC(2026, 5, 1, 12)
  const headers = new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now / 1000 + 180) })
  const reset = retryTime(headers, now)
  assert.ok(reset)
  headers.set("retry-after", "10")
  assert.equal(retryTime(headers, now), reset)
  headers.set("retry-after", "300")
  assert.notEqual(retryTime(headers, now), reset)
  headers.set("retry-after", new Date(now + 180000).toUTCString())
  assert.equal(retryTime(headers, now), reset)
  assert.equal(retryTime(headers, now + 300000), "")
  assert.equal(retryTime(new Headers({ "x-ratelimit-reset": String(now + 50000) }), now), "")
  for (const [status, message, expected] of [
    [403, "secondary rate limit", /request limit/], [403, "forbidden", /denied/],
    [404, "missing", /public/], [429, "slow down", /request limit/],
    [503, "service", /later/], [409, "repository is empty", /empty/], [422, "data", /try again/]
  ]) {
    const text = failure({ headers: new Headers(), status }, { message: message + " private detail" }, false)
    assert.match(text, expected)
    assert.doesNotMatch(text, /private detail/)
  }
})

test("public previews retain the 16 most recently viewed versions, including empty files", async t => {
  const reads = []
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.credentials, "omit")
    assert.equal(options.referrerPolicy, "no-referrer")
    const sha = url.split("/").at(-1)
    reads.push(sha)
    return Response.json({ sha, content: btoa(sha === "0" ? "" : sha) })
  })
  const tree = Array.from({ length: 17 }, (_, n) => ({ type: "blob", path: n + ".txt", sha: String(n) }))
  const files = githubFiles("grove/sample", tree)
  const signal = new AbortController().signal
  async function open(n) {
    const file = files.get(n + ".txt")
    const bytes = await file.arrayBuffer(signal)
    assert.equal(new TextDecoder().decode(bytes), n ? String(n) : "")
    file.remember(bytes)
  }
  for (let n = 0; n < 16; n++) await open(n)
  await open(0)
  await open(16)
  await open(0)
  await open(1)
  assert.deepEqual(reads, [...tree.map(file => file.sha), "1"])
})

test("missing blob IDs and inconsistent byte counts are retryable without caching partial data", async t => {
  const source = { type: "blob", path: "README.md", sha: "first" }
  assert.throws(() => githubFiles("grove/sample", [{ ...source, sha: null }]), WorkspaceError)
  const replies = [{ content: "YQ==", size: 2 }, { content: "YQ==", size: 1 }]
  t.mock.method(globalThis, "fetch", async () => Response.json(replies.shift()))
  const files = githubFiles("grove/sample", [source, { ...source, path: "alias", size: 2 }])
  const file = files.get(source.path)
  const signal = new AbortController().signal
  await assert.rejects(file.arrayBuffer(signal), WorkspaceError)
  const bytes = await file.arrayBuffer(signal)
  file.remember(bytes)
  await assert.rejects(files.get("alias").arrayBuffer(signal), WorkspaceError)
  assert.equal(replies.length, 0)
})
