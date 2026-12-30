import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

// Pause the background work instead of asserting machine-dependent latency.
async function openFolder(page, info) {
  const root = info.outputPath("orchard")
  await mkdir(root)
  await writeFile(join(root, "README.md"), "seed")
  await writeFile(join(root, "note.txt"), "blue")
  for (let i = 0; i < 128; i++) await writeFile(join(root, `extra-${i}.txt`), "x")
  await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") })
  await page.goto("/app/")
  await page.getByRole("button", { name: "Choose a folder" }).waitFor()
  await page.context().setOffline(true)
  await page.clock.pauseAt(new Date("2026-01-01T00:01:00Z"))
  await page.evaluate(() => {
    const size = Object.getOwnPropertyDescriptor(Blob.prototype, "size").get
    const read = File.prototype.arrayBuffer
    window.sized = new Set()
    window.opened = []
    Object.defineProperty(File.prototype, "size", {
      get() {
        if (this.name.startsWith("extra-")) window.sized.add(this.name)
        return size.call(this)
      }
    })
    File.prototype.arrayBuffer = function () {
      window.opened.push(this.name)
      return read.call(this)
    }
  })
  await page.locator('input[type="file"]').setInputFiles(root)
  await expect(page.getByLabel("File content")).toHaveValue("seed")
  await expect(page.getByLabel("File content")).toBeEditable()
  expect(await page.evaluate(() => window.sized.size)).toBe(0)
  await expect(page.locator("#storage [role=status]")).toHaveText("Counting file sizes…")
  await expect(page.locator("#storage dl")).toHaveJSProperty("hidden", true)
  return root
}

async function fork(page, name) {
  await page.getByRole("button", { name: "Fork branch" }).click()
  await page.getByLabel("New branch name").fill(name)
  await page.getByRole("button", { name: "Create branch" }).click()
  await expect(page.getByLabel("Select branch")).toHaveValue(name)
}

test("offline edits and forks stay accurate while a large folder is counted", async ({ page }, info) => {
  const root = await openFolder(page, info)
  const editor = page.getByLabel("File content")
  await fork(page, "canopy")
  await editor.fill("oak")
  expect(await page.evaluate(() => window.sized.size)).toBe(0)
  await page.clock.fastForward(100)
  const partial = await page.evaluate(() => window.sized.size)
  expect(partial).toBeGreaterThan(0)
  expect(partial).toBeLessThan(128)
  await fork(page, "leaf")
  await page.getByRole("button", { name: "note.txt", exact: true }).click()
  await expect(editor).toHaveValue("blue")
  await editor.fill("seed")
  await expect(page.locator("#storage [role=status]")).toHaveText("Counting file sizes…")
  await page.clock.resume()
  // 136 + 135 + 135 B. The second edit matches main's README and all
  // versions are now shared, including the edit inherited from canopy.
  await expect(page.locator("#storage dd")).toHaveText(["406 B", "139 B", "139 B", "0 B", "267 B"])
  expect(await page.evaluate(() => window.sized.size)).toBe(128)
  expect(await page.evaluate(() => window.opened)).toEqual(["README.md", "note.txt"])
  await page.getByLabel("Select branch").selectOption("main")
  await expect(editor).toHaveValue("blue")
  expect(await readFile(join(root, "README.md"), "utf8")).toBe("seed")
  expect(await readFile(join(root, "note.txt"), "utf8")).toBe("blue")
})

test("leaving a folder stops its count before opening a different one", async ({ page }, info) => {
  await openFolder(page, info)
  page.once("dialog", dialog => dialog.accept())
  await page.getByRole("button", { name: "← Projects" }).click()
  await expect(page.locator("#storage [role=status]")).toHaveText("No project open")
  const next = info.outputPath("second")
  await mkdir(next)
  await writeFile(join(next, "README.md"), "oak")
  await page.locator('input[type="file"]').setInputFiles(next)
  await expect(page.getByLabel("File content")).toHaveValue("oak")
  await page.clock.runFor(1000)
  expect(await page.evaluate(() => window.sized.size)).toBe(0)
  await expect(page.locator("#storage [role=status]")).toHaveText("3 B used · 0 B saved")
})
