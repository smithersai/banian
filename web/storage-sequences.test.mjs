import assert from "node:assert/strict"
import { test } from "node:test"
import { Storage } from "./storage.mjs"

const file = text => ({ text, size: Buffer.byteLength(text) })

// Rebuild from the visible paths. Compare fixture text directly once the
// content is known, keeping unread files distinct by object identity.
function recount(branches, known) {
  const paths = [...branches].flatMap(([branch, files]) =>
    [...files.values()].map(file => ({ branch, file })))
  if (paths.some(({ file }) => file.size === undefined)) return null
  const full = paths.reduce((sum, { file }) => sum + file.size, 0)
  const versions = Map.groupBy(paths, ({ file }) => file.sha || known.has(file) ? file.text : file)
  let used = 0, shared = 0, opaque = 0
  for (const [key, copies] of versions) {
    const { size } = copies[0].file
    used += size
    if (new Set(copies.map(copy => copy.branch)).size > 1) shared += size
    if (typeof key !== "string") opaque++
  }
  return { full, used, saved: full - used, shared, private: used - shared, opaque }
}

function workspace(initial, git = false) {
  const storage = new Storage()
  const branches = new Map()
  const known = new Set()
  function check(operation) {
    assert.deepEqual(storage.totals(), recount(branches, known), operation)
  }
  function add(branch, files) {
    branches.set(branch, files)
    storage.add(branch, files)
    check("add " + branch)
  }
  add("main", new Map(Object.entries(initial)))
  return {
    fork(parent, child) {
      add(child, new Map(branches.get(parent)))
    },
    replace(branch, path, next) {
      const files = branches.get(branch)
      storage.replace(branch, files.get(path), next)
      files.set(path, next)
      check("replace " + branch + "/" + path)
    },
    async identify(...files) {
      await Promise.all(files.map(file => storage.identify(file, Buffer.from(file.text), git)))
      for (const file of files) known.add(file)
      check("identify " + files.map(file => file.text).join(", "))
    }
  }
}

test("overlapping reads follow live paths through a nested fork and a reversion", async () => {
  const note = file("seed"), copy = file("seed"), edit = file("🌱")
  const { fork, replace, identify } = workspace({ note, copy })
  await identify(note)
  fork("main", "draft")
  replace("draft", "note", edit)

  // All three mutations run synchronously before any read can finish.
  const pending = identify(copy, edit, edit)
  fork("draft", "review")
  replace("draft", "copy", file("oak"))
  replace("main", "copy", file("elm"))
  await pending

  const revert = file("seed")
  replace("review", "note", revert)
  await identify(revert)
  replace("main", "note", file("")) // Both remaining seed paths are on review.
  fork("review", "release")
  replace("review", "copy", file("bud"))
  replace("review", "note", file("leaf"))
})

test("resolving the last missing size reveals edits and Git matches made while totals were unknown", async () => {
  const note = { ...file("hello\n"), sha: "ce013625030ba8dba906f756967f9e9ca394464a" }
  const { fork, replace, identify } = workspace({ note, other: {} }, true)
  fork("main", "draft")
  replace("main", "other", file(""))
  const match = file("hello\n"), stale = file("old")
  replace("draft", "note", stale)
  const pending = identify(stale)
  replace("draft", "note", match)
  fork("draft", "review")
  replace("draft", "other", file("new"))
  await pending
  await identify(match)
  replace("review", "other", file("done"))
  replace("main", "note", file("update"))
  replace("draft", "note", file("next"))
})
