import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { hosts, readBuild, verifyRelease } from "./release.mjs"

const dist = "web/dist"
const type = path => path.endsWith("/") ? "text/html" : path.endsWith(".css") ? "text/css" : "text/javascript"
function serve(path) {
  const file = path.endsWith("/") ? path + "index.html" : path
  return new Response(readFileSync(dist + file), { headers: { "Content-Type": type(path) + "; charset=utf-8" } })
}

test("the release check covers both entry points, every workspace asset and the downloadable helper on each host", async () => {
  const build = readBuild(dist)
  const requested = []
  const failures = await verifyRelease(build, build.digest, async (url, options) => {
    assert.equal(options.redirect, "manual")
    requested.push(url)
    return serve(new URL(url).pathname)
  })
  assert.deepEqual(failures, [])
  assert.deepEqual(hosts, ["banian.ai", "www.banian.ai", "grovefs.org", "www.grovefs.org", "trees.smithers.sh"])
  const paths = ["/", "/app/", "/grove-local.mjs",
    ...readdirSync(dist + "/app").filter(f => f !== "index.html").map(f => "/app/" + f)]
  assert.ok(paths.includes("/app/branch-export.mjs") && paths.includes("/app/fflate.mjs"))
  assert.deepEqual(requested.sort(), hosts.flatMap(host => paths.map(p => "https://" + host + p)).sort())
})

test("the CI digest binds the tested bytes and stops a stale checkout before any public request", async t => {
  const reported = execFileSync(process.execPath, ["checks/release.mjs", "--digest"], { encoding: "utf8" })
  const build = readBuild(dist)
  assert.equal(reported.trim(), `Workspace SHA-256: \`${build.digest}\``)
  const local = mkdtempSync(join(tmpdir(), "banian-release-"))
  t.after(() => rmSync(local, { recursive: true, force: true }))
  for (const [path] of build.files) {
    const file = path.endsWith("/") ? path + "index.html" : path
    cpSync(join(dist, file), join(local, file))
  }
  assert.equal(readBuild(local).digest, build.digest)
  writeFileSync(join(local, "app/browser.mjs"), "stale editor")
  let requests = 0
  await assert.rejects(verifyRelease(readBuild(local), build.digest, () => { requests++ }), /digest/i)
  assert.equal(requests, 0)
  writeFileSync(join(local, "app/browser.mjs"), "")
  assert.throws(() => readBuild(local), /Empty workspace asset/)
})

test("the release command requires an explicit digest", () => {
  const result = spawnSync(process.execPath, ["checks/release.mjs"], { encoding: "utf8" })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /verify:release/)
})

test("release verification reports stale bytes, broken delivery and unreachable aliases together", async () => {
  const build = readBuild(dist)
  const failures = await verifyRelease(build, build.digest, async url => {
    const { hostname, pathname } = new URL(url)
    if (hostname === "www.grovefs.org" && pathname === "/app/browser.mjs") {
      return new Response("old editor", { headers: { "Content-Type": "text/javascript" } })
    }
    if (url === "https://banian.ai/grove-local.mjs") {
      const response = serve(pathname)
      return new Response(await response.bytes(), { headers: { "Content-Type": "text/html" } })
    }
    if (url === "https://www.banian.ai/") return Response.redirect("https://banian.ai/")
    if (url === "https://grovefs.org/app/fflate.mjs") return new Response("missing", { status: 404 })
    if (url === "https://trees.smithers.sh/app/") throw Error("private network details")
    if (url === "https://trees.smithers.sh/app/workspace.css") throw new DOMException("deadline", "TimeoutError")
    if (url === "https://banian.ai/app/workspace.mjs") {
      // Text decoding can silently discard a UTF-8 byte order mark.
      return new Response("\uFEFF" + await serve(pathname).text(), { headers: { "Content-Type": "text/javascript" } })
    }
    return serve(pathname)
  })
  assert.equal(failures.length, 7)
  const log = failures.join("\n")
  assert.match(log, /www\.grovefs\.org\/app\/browser\.mjs.*SHA-256/)
  assert.match(log, /banian\.ai\/grove-local\.mjs.*type/i)
  assert.match(log, /www\.banian\.ai\/.*302/)
  assert.match(log, /grovefs\.org\/app\/fflate\.mjs.*404/)
  assert.match(log, /trees\.smithers\.sh\/app\/.*failed/)
  assert.match(log, /trees\.smithers\.sh\/app\/workspace\.css timed out/)
  assert.match(log, /banian\.ai\/app\/workspace\.mjs.*SHA-256/)
  assert.doesNotMatch(log, /old editor|private network details/)
})
