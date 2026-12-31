import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const read = file => readFileSync(file, "utf8")

test("the Banian site takes its toolbar colors, icon and palette from its local theme", () => {
  assert.match(read("web/build.mjs"), /^\$\{deviceHead\}$/m)
  assert.doesNotMatch(read("web/fs.css"), /#[\da-f]{3,8}\b(?=[;\s)])/i)
})

// Only recognize the straight-line, fail-fast wrapper. Stop on any control
// flow, changed coverage flag or additional filter until it is reviewed.
function verifyWrapper(script) {
  const lines = script.replaceAll(/\\\r?\n/g, " ").split(/\r?\n/).map((line) =>
    line.trim().replace(/\s+/g, " ")
  ).filter((line) => line && !line.startsWith("#"))
  assert.deepEqual(lines, [
    "set -euo pipefail",
    'cd "$(dirname "$0")/.."',
    "site=web",
    'node "$site/build.mjs"',
    'node --test checks/*.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include="$site/agent.mjs" ' +
      '--test-coverage-include="$site/oauth.mjs" --test-coverage-include="$site/storage.mjs" ' +
      '--test-coverage-lines=100 --test-coverage-functions=100 --test-coverage-branches=100 "$site"/*.test.mjs',
    'python3 -I "$site/compare.test.py"',
    'python3 -I -B local_review/test_engine.py',
    'python3 -I -B local_review/test_server.py',
    'node --test --test-concurrency=1 "$site"/*.browser.mjs',
    'GROVE_LIVE=0 node_modules/.bin/playwright test --config "$site/playwright.config.mjs"'
  ], "review the Banian check script before counting the suites it launches")
}

test("the web gate runs every suite and retains full coverage thresholds", () => {
  const script = read("web/check.sh")
  verifyWrapper(script)
  for (const changed of [
    script.replace("set -e", "set +e"),
    script.replace("*.test.mjs", "agent.test.mjs"),
    script.replace('--test-coverage-include="$site/storage.mjs"', ""),
    script.replace("local_review/test_engine.py", "local_review/test_server.py"),
    script.replace("branches=100", "branches=99"),
    script.replace("playwright test", "playwright test --list"),
    script.replace("node --test", "exit 0\nnode --test")
  ]) assert.throws(() => verifyWrapper(changed), /review the Banian check script/)
})

test("Playwright collects every workspace, agent and gallery spec", () => {
  const cli = fileURLToPath(new URL("./cli.js", import.meta.resolve("playwright/package.json")))
  const output = execFileSync(process.execPath, [
    cli, "test", "--config", "web/playwright.config.mjs", "--list", "--reporter=json"
  ], { encoding: "utf8", env: { ...process.env, GROVE_LIVE: "0" } })
  const { errors, suites } = JSON.parse(output)
  assert.deepEqual(errors, [])
  const specs = readdirSync("web").filter(name => name.endsWith(".spec.mjs")).sort()
  assert.ok(specs.length > 0)
  assert.deepEqual(suites.map(suite => suite.file).sort(), specs)
})

test("the public smoke command collects download recovery and byte preservation", () => {
  // List cases without opening a browser or contacting the public site in CI.
  const output = execFileSync("npm", [
    "run", "--silent", "test:live", "--", "--list", "--reporter=json"
  ], { encoding: "utf8" })
  const { errors, suites } = JSON.parse(output)
  assert.deepEqual(errors, [])
  const cases = suites.flatMap(suite => suite.specs)
  for (const width of [1280, 390]) {
    for (const name of ["offline download recovery", "offline exports preserve UTF-8"]) {
      const spec = cases.find(s => s.title.startsWith(name) && s.title.endsWith(`at ${width}px`))
      assert.ok(spec?.tests.some(t => t.expectedStatus === "passed"), `test:live omitted ${name} at ${width}px`)
    }
  }
})
