import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createInterface } from "node:readline"
import { test } from "node:test"

test("local preview serves the built workspace and keeps the sample outside the site", { timeout: 15000 }, async t => {
  const server = spawn("python3", ["-I", "web/preview.py"])
  t.after(() => server.kill())
  const lines = createInterface({ input: server.stdout })
  const { value: first } = await lines[Symbol.asyncIterator]().next()
  assert.match(first, /^Workspace\s+http:\/\/127\.0\.0\.1:\d+\/app\/$/)
  const { origin } = new URL(first.split(/\s+/)[1])

  for (const path of ["/", "/app/", "/components/", "/app/workspace.mjs"]) {
    const response = await fetch(origin + path)
    assert.equal(response.status, 200, path)
    if (path.endsWith(".mjs")) assert.match(response.headers.get("content-type"), /javascript/)
    const filename = path.endsWith("/") ? path + "index.html" : path
    assert.equal(await response.text(), await readFile("web/dist" + filename, "utf8"))
  }
  assert.equal(await readFile("examples/seed/note.txt", "utf8"), "seed")
  assert.equal((await fetch(origin + "/examples/seed/note.txt")).status, 404)
})
