import { test, expect } from "./browser.fixture.mjs"

const metadata = { json: { default_branch: "release/next" } }
const tree = { json: { tree: [{ path: "README.md", type: "blob", size: 4, sha: "readme" }] } }
const blob = { json: { encoding: "base64", content: "c2VlZA==" } }

async function importForm(page, baseURL, respond) {
  const requests = []
  await page.route("**/*", route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === baseURL) return route.continue()
    requests.push(request.method() + " " + url.pathname + url.search)
    if (url.origin !== "https://api.github.com") return route.abort()
    return respond(route, url.pathname)
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").click()
  return {
    requests,
    repo: page.getByLabel("Public GitHub repository"),
    open: page.getByRole("button", { name: "Open repo" }),
    status: page.locator(".desk [role=status]")
  }
}

test("changing the public repo cancels a pending tree and allows a new import immediately", async ({ page, baseURL }) => {
  const pending = Promise.withResolvers()
  const { repo, open, status, requests } = await importForm(page, baseURL, (route, path) => {
    if (path.startsWith("/repos/grove/old/git/trees/")) return pending.resolve(route)
    if (path.includes("/git/trees/")) return route.fulfill(tree)
    if (path.includes("/git/blobs/")) return route.fulfill(blob)
    return route.fulfill(metadata)
  })
  await repo.fill("grove/old")
  await open.click()
  const oldTree = await pending.promise
  const editor = page.getByLabel("File content")
  try {
    await expect(open).toBeDisabled()
    await expect(open).toHaveAttribute("aria-busy", "true")
    await repo.fill("grove/new")
    // A correction must unlock the form even if the old server never replies.
    await expect(open).toBeEnabled()
    await expect(open).not.toHaveAttribute("aria-busy", "true")
    await expect(status).toBeEmpty()
    await repo.press("Enter")
    await expect(editor).toHaveValue("seed")
    await editor.fill("new edit")
  } finally {
    await oldTree.fulfill({ status: 503, json: { message: "stale failure" } })
  }
  await expect(page.locator(".branch-bar strong")).toHaveText("grove/new")
  await expect(page.getByLabel("Select branch")).toHaveValue("release/next")
  await expect(editor).toHaveValue("new edit")
  expect(requests).toEqual([
    "GET /repos/grove/old", "GET /repos/grove/old/git/trees/release%2Fnext?recursive=1",
    "GET /repos/grove/new", "GET /repos/grove/new/git/trees/release%2Fnext?recursive=1",
    "GET /repos/grove/new/git/blobs/readme"
  ])
})

test("malformed successful responses let the user retry the import and then just the file", async ({ page, baseURL }) => {
  const responses = [
    { contentType: "text/html", body: "<p>upstream detail</p>" },
    { json: { default_branch: null, message: "upstream detail" } },
    metadata, { json: { tree: {}, message: "upstream detail" } },
    metadata, tree, { json: { encoding: "utf-8", content: "upstream detail" } }, blob
  ]
  const { repo, open, status, requests } = await importForm(page, baseURL, route => route.fulfill(responses.shift()))
  await repo.fill("grove/check")
  for (const problem of [/unreadable response/, /default branch/, /file list/]) {
    await open.click()
    await expect(status).toHaveText(problem)
    await expect(status).toContainText("local folder")
    await expect(status).not.toContainText("upstream detail")
    await expect(repo).toHaveValue("grove/check")
    await expect(open).toBeEnabled()
  }
  await open.click()
  const editor = page.getByLabel("File content")
  const download = page.getByRole("button", { name: "Download file" })
  const retry = page.getByRole("button", { name: "Try again" })
  await expect(page.locator(".read-status")).toContainText("file bytes")
  await expect(page.locator(".source-pane")).not.toContainText("upstream detail")
  await expect(editor).toHaveValue("")
  await expect(editor).toBeDisabled()
  await expect(download).toBeDisabled()
  await retry.click()
  await expect(editor).toHaveValue("seed")
  await expect(editor).toBeEditable()
  await expect(download).toBeEnabled()
  await expect(retry).toBeHidden()
  await expect(page.locator(".read-status")).toBeEmpty()
  expect(requests).toEqual([
    "GET /repos/grove/check", "GET /repos/grove/check",
    "GET /repos/grove/check", "GET /repos/grove/check/git/trees/release%2Fnext?recursive=1",
    "GET /repos/grove/check", "GET /repos/grove/check/git/trees/release%2Fnext?recursive=1",
    "GET /repos/grove/check/git/blobs/readme", "GET /repos/grove/check/git/blobs/readme"
  ])
})
