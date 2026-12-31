import { test, expect } from "@playwright/test"
import { execFileSync, spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { once } from "node:events"
import { createInterface } from "node:readline"

const api = "api/README.md", guide = "guide/README.md"
const title = "R3 | Fix both headings and set retries to three"
const command = "grep -Fxq 'Retries: 3' api/README.md"
const initial = {
  [api]: "# Refernce\n\nRetries: 2\n",
  [guide]: "\uFEFF# Setpu\r\n\r\nOpen the folder.\r\n",
  "NOTICE.txt": "Keep this file unchanged."
}
const staged = initial[api].replace(": 2", ": 7")
const working = initial[api].replace(": 2", ": 9")
const A = { ...initial, [api]: "# Reference\n\nRetries: 3\n", [guide]: initial[guide].replace("Setpu", "Setup") }
const B = { ...A, [api]: "# Reference\n\nRetries: 2\n" }
const display = text => text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n")

function fixture(root) {
  const repo = join(root, "source")
  const env = {
    HOME: join(root, "home"), GROVE_HOME: join(root, "private"), PATH: process.env.PATH,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "",
    GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "Fixture", GIT_COMMITTER_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "lab@example.invalid", GIT_COMMITTER_EMAIL: "lab@example.invalid"
  }
  for (const folder of [env.HOME, env.GROVE_HOME, repo]) mkdirSync(folder, { mode: 0o700 })
  const run = (args, input, extra) => execFileSync("git", args, {
    cwd: repo, env: { ...env, ...extra }, input, encoding: "utf8", timeout: 10000
  })
  const git = (...args) => run(args).trimEnd()
  for (const [name, bytes] of Object.entries(initial)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true })
    writeFileSync(join(repo, name), bytes)
  }
  git("init", "-q", "-b", "orchard", "--template=")
  git("add", ".")
  git("commit", "-qm", "R3 base")
  git("branch", "sibling")
  writeFileSync(join(repo, api), staged)
  git("add", api)
  writeFileSync(join(repo, api), working)
  const base = git("rev-parse", "HEAD")
  const index = git("ls-files", "--stage")
  const refs = git("show-ref").split("\n")

  // Compute the expected tree independently, in a different object store. Do not
  // supply the implementation with the missing blobs or touch the staged index.
  const scratch = { GIT_WORK_TREE: repo, GIT_DIR: join(root, "expected.git"), GIT_INDEX_FILE: join(root, "expected.index") }
  run(["init", "--bare", "-q", "--template=", scratch.GIT_DIR])
  function tree(files) {
    const rows = Object.entries(files).map(([name, data]) => {
      const oid = run(["hash-object", "-w", "--stdin"], data, scratch).trim()
      return "100644 " + oid + "\t" + name + "\n"
    })
    run(["update-index", "--index-info"], rows.join(""), scratch)
    return run(["write-tree"], undefined, scratch).trim()
  }
  function intact(commit) {
    expect(git("symbolic-ref", "HEAD")).toBe("refs/heads/orchard")
    expect(git("rev-parse", "HEAD")).toBe(base)
    const wanted = commit ? [...refs, commit + " refs/heads/kept"] : refs
    expect(git("show-ref").split("\n").sort()).toEqual(wanted.sort())
    expect(git("ls-files", "--stage")).toBe(index)
    expect(run(["show", ":" + api])).toBe(staged)
    const paths = readdirSync(repo, { recursive: true, withFileTypes: true })
      .filter(file => !file.isDirectory()).map(file => join(file.parentPath, file.name).slice(repo.length + 1))
      .filter(name => !name.startsWith(".git/"))
    expect(paths.sort()).toEqual(Object.keys(initial).sort())
    for (const [name, expected] of Object.entries({ ...initial, [api]: working })) {
      expect(readFileSync(join(repo, name))).toEqual(Buffer.from(expected))
    }
  }
  function verifyCommit(kept) {
    const commit = git("rev-parse", "refs/heads/kept")
    expect(kept).toMatchObject({ branch: "kept", commit, tree: tree(A) })
    expect(git("rev-list", "--parents", "-1", commit)).toBe(commit + " " + base)
    expect(git("rev-parse", commit + "^{tree}")).toBe(tree(A))
    for (const [name, data] of Object.entries(A)) expect(run(["show", commit + ":" + name])).toBe(data)
    intact(commit)
  }
  return { repo, env, base, treeA: tree(A), treeB: tree(B), intact, verifyCommit }
}

// Start a real helper and browser for each visit. Never put the private launch
// link in a Playwright navigation log, an assertion or an error message.
async function visit(browser, lab, width, scenario) {
  const helper = spawn("python3", ["-I", "local_review/server.py", "--repo", lab.repo], {
    cwd: join(import.meta.dirname, ".."), env: lab.env, stdio: ["ignore", "pipe", "inherit"]
  })
  const closed = once(helper, "close")
  const output = createInterface({ input: helper.stdout })
  const unexpected = []
  let context
  try {
    const line = await Promise.race([once(output, "line"), closed.then(() => [])])
    if (!/^http:\/\/127\.0\.0\.1:\d+\/#\S+$/.test(line[0])) throw Error("No local review link")
    const { origin, hash } = new URL(line[0])
    context = await browser.newContext({ viewport: { width, height: 800 }, serviceWorkers: "block" })
    await context.route("**/*", route => {
      if (new URL(route.request().url()).origin === origin) return route.continue()
      unexpected.push(route.request().resourceType())
      return route.abort()
    })
    await context.routeWebSocket("**/*", socket => {
      unexpected.push("socket")
      return socket.close()
    })
    const page = await context.newPage()
    await page.addInitScript(fragment => {
      if (performance.getEntriesByType("navigation")[0]?.type === "navigate") {
        history.replaceState(null, "", "/" + fragment)
      }
    }, hash)
    const [initialState] = await Promise.all([responseFor(page, "state"), page.goto(origin)])
    await scenario(page, initialState)
    expect(new URL(page.url()).hash.length).toBe(0)
    expect(await page.pageErrors()).toEqual([])
    expect(unexpected).toEqual([])
  } finally {
    helper.kill()
    output.close()
    await Promise.all([context?.close(), closed])
  }
}

async function responseFor(page, action) {
  const response = await page.waitForResponse(r => new URL(r.url()).pathname === "/api" &&
    r.request().method() === "POST" && r.request().postDataJSON().action === action)
  const data = await response.json()
  expect(data.error).toBeUndefined()
  expect(response.ok()).toBeTruthy()
  expect(response.request().postDataJSON().client).toBe("web")
  return data
}

function controls(page) {
  const button = name => page.getByRole("button", { name, exact: true })
  const tab = name => page.getByRole("tab", { name, exact: true }).click()
  const editor = page.getByLabel("File content")
  const keep = button("Commit to new branch")
  async function act(action, control) {
    const [state] = await Promise.all([responseFor(page, action), control.click()])
    return state
  }
  async function open(name, text) {
    await tab("Files")
    await button(name).click()
    await expect(editor).toHaveValue(display(text))
  }
  async function edit(name, from, to) {
    await open(name, from)
    await editor.fill(display(to))
    return act("edit", button("Save draft"))
  }
  async function review(tree) {
    await tab("Review")
    await expect(page.getByLabel("Issue title")).toHaveValue(title)
    const diff = page.getByLabel("Git parent diff")
    for (const text of [guide, api, "# Setpu", "# Setup", "# Refernce", "# Reference"]) {
      await expect(diff).toContainText(text)
    }
    const state = await act("approve", button("Approve changes"))
    expect(state).toMatchObject({ approved: true, tree, issue: title })
    return state
  }
  async function runCheck(state, exit) {
    await tab("Checks")
    await page.getByLabel("Check command").fill(command)
    const result = await act("check", button("Run check"))
    const { revision, tree } = state
    expect(result).toMatchObject({ revision, tree, check: { revision, tree, command, exit } })
    return result
  }
  async function blocked() {
    await tab("Commit")
    await page.getByLabel("New branch", { exact: true }).fill("kept")
    await page.getByLabel("Commit message").fill(title)
    await expect(keep).toBeDisabled()
    await page.getByLabel("New branch", { exact: true }).clear()
    await page.getByLabel("Commit message").clear()
  }
  return { button, tab, keep, act, open, edit, review, runCheck, blocked }
}

// Delay only delivery of a genuine passing response. The server has finished
// A, but the browser must not apply its result to a subsequently saved draft.
async function lateCheck(page, ui, passed) {
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  await page.route("**/api", async route => {
    if (route.request().postDataJSON().action !== "check") return route.fallback()
    const response = await route.fetch()
    ready.resolve(await response.json())
    await release.promise
    await route.fulfill({ response })
  })
  try {
    await ui.button("Run check").click()
    const late = await ready.promise
    expect(late.check).toMatchObject({ revision: passed.revision, tree: passed.tree, exit: 0, command })
    const saved = await ui.edit(api, A[api], B[api])
    const pending = Promise.all([responseFor(page, "check"), responseFor(page, "state")])
    release.resolve()
    const [reply, synced] = await pending
    expect(synced).toMatchObject({ revision: saved.revision, tree: saved.tree, approved: false, check: null })
    expect(reply.check.revision).toBe(passed.revision)
    await ui.blocked()
    return saved
  } finally {
    release.resolve()
    await page.unrouteAll({ behavior: "wait" })
  }
}

for (const width of [1280, 390]) {
  test("offline review keeps only the checked tree across restart at " + width, async ({ browser }) => {
    test.setTimeout(90000)
    const root = mkdtempSync(join(tmpdir(), "banian-review-"))
    try {
      const lab = fixture(root)
      lab.intact()
      let passed, failed
      await visit(browser, lab, width, async (page, start) => {
        expect(start).toMatchObject({ branch: "orchard", base: lab.base, changed: [], stale: false })
        const ui = controls(page)
        await ui.edit(guide, initial[guide], A[guide])
        await ui.open(api, working)
        const included = await ui.act("edit", ui.button("Include working file"))
        expect(included.diff).toContain("+Retries: 9")
        await ui.edit(api, working, A[api])
        await ui.tab("Review")
        await page.getByLabel("Issue title").fill(title)
        const titled = await ui.act("issue", ui.button("Save issue"))
        expect(titled.changed).toEqual([api, guide])
        await expect(page.getByLabel("Git parent diff")).toContainText("-Retries: 2")
        await expect(page.getByLabel("Git parent diff")).toContainText("+Retries: 3")
        passed = await ui.runCheck(await ui.review(lab.treeA), 0)
        const saved = await lateCheck(page, ui, passed)
        expect(saved).toMatchObject({ approved: false, check: null, tree: lab.treeB, issue: title })
        expect(saved.revision).not.toBe(passed.revision)
        failed = await ui.runCheck(await ui.review(lab.treeB), 1)
        await ui.blocked()
        lab.intact()
      })

      await visit(browser, lab, width, async (page, start) => {
        const ui = controls(page)
        const prior = state => ({
          revision: state.revision, tree: state.tree, issue: title, approved: true, check: state.check
        })
        expect(start).toMatchObject({ ...prior(failed), base: lab.base, stale: false })
        expect(start.history[0]).toMatchObject(prior(passed))
        await ui.open(api, B[api])
        await ui.open(guide, B[guide])
        const [fresh] = await Promise.all([responseFor(page, "state"), page.reload()])
        expect(fresh).toMatchObject(prior(failed))
        await ui.blocked()
        await ui.tab("History")
        const restored = await ui.act("restore", page.getByRole("button", { name: /restore/i }).first())
        expect(restored).toMatchObject({ approved: false, check: null, tree: lab.treeA, issue: title })
        expect([passed.revision, failed.revision]).not.toContain(restored.revision)
        expect(restored.history[0]).toMatchObject(prior(failed))
        await ui.blocked()
        await ui.open(api, A[api])
        await ui.open(guide, A[guide])
        const reviewed = await ui.review(lab.treeA)
        await ui.blocked()
        await ui.runCheck(reviewed, 0)
        await page.getByLabel("Check command").fill("git diff --check")
        await ui.blocked()
        await ui.tab("Checks")
        await page.getByLabel("Check command").fill(command)
        await ui.tab("Commit")
        await page.getByLabel("New branch", { exact: true }).fill("kept")
        await page.getByLabel("Commit message").fill(title)
        lab.intact()
        const result = await ui.act("commit", ui.keep)
        await expect(page.getByText("Local commit", { exact: true })).toBeVisible()
        expect(result.history[0]).toMatchObject(prior(failed))
        lab.verifyCommit(result.kept)
        await ui.tab("History")
        const recovered = await ui.act("restore", page.getByRole("button", { name: /restore/i }).first())
        expect(recovered).toMatchObject({ tree: lab.treeB, check: null, approved: false })
        await ui.open(api, B[api])
        await ui.open(guide, B[guide])
        await ui.tab("History")
        const freshReview = await ui.act("start", ui.button("Start new review"))
        expect(freshReview).toMatchObject({ changed: [], issue: "", approved: false, check: null })
        expect(freshReview.history[0].tree).toBe(lab.treeB)
        expect(freshReview.history[1].kept).toEqual(result.kept)
        await ui.open(api, working)
        lab.verifyCommit(result.kept)
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
}
