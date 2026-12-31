import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { replaceOutput } from "../web/output.mjs"

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "banian-output-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return { root, dist: join(root, "dist") }
}

test("a failed first build leaves no partial site or staging directory", t => {
  const { root, dist } = fixture(t)
  assert.throws(() => replaceOutput(dist, dir => {
    writeFileSync(join(dir, "index.html"), "incomplete")
    throw new Error("missing asset")
  }), /missing asset/)
  assert.deepEqual(readdirSync(root), [])
})

test("a late write failure keeps the old site readable until a complete retry", t => {
  const { root, dist } = fixture(t)
  const read = () => readFileSync(join(dist, "index.html"), "utf8")
  replaceOutput(dist, dir => {
    writeFileSync(join(dir, "index.html"), "original")
    writeFileSync(join(dir, "old.css"), "old")
  })
  const failure = Object.assign(new Error("disk full"), { code: "ENOSPC" })
  assert.throws(() => replaceOutput(dist, dir => {
    writeFileSync(join(dir, "index.html"), "partial")
    assert.equal(read(), "original")
    throw failure
  }), error => error === failure)
  assert.equal(read(), "original")
  assert.equal(readFileSync(join(dist, "old.css"), "utf8"), "old")
  assert.deepEqual(readdirSync(root), ["dist"])
  replaceOutput(dist, dir => writeFileSync(join(dir, "index.html"), "complete"))
  assert.equal(read(), "complete")
  assert.deepEqual(readdirSync(dist), ["index.html"])
  assert.deepEqual(readdirSync(root), ["dist"])
})

test("a failed final rename restores the previous site", t => {
  const { root, dist } = fixture(t)
  replaceOutput(dist, dir => writeFileSync(join(dir, "index.html"), "previous"))
  // Remove only this fixture's staged directory to force a real rename failure.
  assert.throws(() => replaceOutput(dist, dir => rmSync(dir, { recursive: true })),
    { code: "ENOENT", syscall: "rename" })
  assert.equal(readFileSync(join(dist, "index.html"), "utf8"), "previous")
  assert.deepEqual(readdirSync(root), ["dist"])
})
