import { readFile } from "node:fs/promises"
import { test, expect } from "./browser.fixture.mjs"

// Exercise the public import without using a real account or GitHub's quota.
async function repository(page, tree, read) {
  const reads = []
  await page.route("https://api.github.com/**", route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === "/repos/grove/sample") return route.fulfill({ json: { default_branch: "main" } })
    if (path === "/repos/grove/sample/git/trees/main") return route.fulfill({ json: { tree } })
    const sha = path.split("/").at(-1)
    reads.push(sha)
    return read(route, sha)
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").click()
  await page.getByLabel("Public GitHub repository").fill("grove/sample")
  await page.getByRole("button", { name: "Open repo" }).click()
  return reads
}

function reply(route, sha, text) {
  const bytes = Buffer.from(text)
  return route.fulfill({ json: { sha, size: bytes.length, encoding: "base64", content: bytes.toString("base64") } })
}

const file = (path, sha, size) => ({ type: "blob", path, sha, size })
const select = (page, name) => page.getByRole("button", { name, exact: true }).click()

test("recent public files reopen offline across paths without mixing edits or imports", async ({ page }) => {
  const source = "\uFEFFseed\r\n"
  const size = Buffer.byteLength(source)
  let offline = false
  const reads = await repository(page, [
    file("README.md", "a", size), file("copy.txt", "a", size),
    file("other.txt", "b", 3), file("unread.txt", "c", 4)
  ], (route, sha) => offline ? route.abort("internetdisconnected") : reply(route, sha, sha === "a" ? source : "oak"))
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed\n")
  await select(page, "other.txt")
  await expect(editor).toHaveValue("oak")
  offline = true
  await select(page, "README.md")
  await expect(editor).toHaveValue("seed\n")
  await editor.fill("changed")
  await select(page, "copy.txt")
  await expect(editor).toHaveValue("seed\n")
  const pending = page.waitForEvent("download")
  await select(page, "Download file")
  const saved = await pending
  expect(await readFile(await saved.path(), "utf8")).toBe(source)
  await select(page, "other.txt")
  await expect(editor).toHaveValue("oak")
  expect(reads).toEqual(["a", "b"])
  await select(page, "unread.txt")
  await expect(page.locator(".read-status")).toContainText("connection")
  await select(page, "README.md")
  await expect(editor).toHaveValue("changed")
  page.once("dialog", dialog => dialog.accept())
  await select(page, "← Projects")
  await page.locator(".advanced summary").click()
  await select(page, "Open repo")
  await expect(page.locator(".read-status")).toContainText("connection")
  expect(reads).toEqual(["a", "b", "c", "a"])
})

test("incomplete public file bytes cannot be edited or downloaded and remain retryable", async ({ page }) => {
  let attempts = 0
  const reads = await repository(page, [file("README.md", "a", 4), file("next.txt", "b", 4)], (route, sha) => {
    if (sha === "a") return reply(route, sha, "seed")
    if (++attempts === 1) return reply(route, sha, "bu")
    if (attempts === 2) return reply(route, "wrong", "fern")
    return reply(route, sha, "buds")
  })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  await editor.fill("my draft")
  await select(page, "next.txt")
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(page.locator(".read-status")).toContainText("Try again")
    await expect(editor).toBeDisabled()
    await expect(page.getByRole("button", { name: "Download file" })).toBeDisabled()
    await select(page, "Try again")
  }
  await expect(editor).toHaveValue("buds")
  await select(page, "README.md")
  await expect(editor).toHaveValue("my draft")
  expect(reads).toEqual(["a", "b", "b", "b"])
})
