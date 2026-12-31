import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, cpSync, globSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { test } from "node:test"

test("an outdated preview install preserves the last site and recovers after upgrading", t => {
  const cwd = mkdtempSync(join(tmpdir(), "banian-preview-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  // Exercise the CLI outside the checkout without changing a developer's install or preview.
  for (const path of ["docs", "web/art", "web/theme"]) cpSync(path, join(cwd, path), { recursive: true })
  for (const path of globSync("web/*.{mjs,css,js,html,py,svg,txt}")) copyFileSync(path, join(cwd, path))
  function linkPackage(name) {
    const path = join("node_modules", name)
    mkdirSync(join(cwd, dirname(path)), { recursive: true })
    symlinkSync(resolve(path), join(cwd, path), "dir")
  }
  const { dependencies } = JSON.parse(readFileSync("package.json", "utf8"))
  for (const name of Object.keys(dependencies)) if (name !== "fflate") linkPackage(name)
  const dist = join(cwd, "web/dist")
  mkdirSync(dist)
  writeFileSync(join(dist, "index.html"), "last good build")
  const build = () => spawnSync(process.execPath, ["web/build.mjs"], { cwd, encoding: "utf8" })
  const failed = build()
  assert.equal(failed.status, 1, failed.stderr)
  assert.match(failed.stderr, /fflate/)
  assert.deepEqual(readdirSync(dist), ["index.html"])
  assert.equal(readFileSync(join(dist, "index.html"), "utf8"), "last good build")
  assert.match(failed.stderr, /npm ci --ignore-scripts/)

  linkPackage("fflate")
  const recovered = build()
  assert.equal(recovered.status, 0, recovered.stderr)
  const files = dir => readdirSync(dir, { recursive: true }).filter(name => statSync(join(dir, name)).isFile()).sort()
  assert.deepEqual(files(dist), files("web/dist"))
  for (const file of files(dist)) {
    assert.ok(readFileSync(join(dist, file)).equals(readFileSync(join("web/dist", file))), file)
  }
})
