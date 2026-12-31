import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

const files = {
  "README.md": "seed", "images/asset.bin": Buffer.from([0, 255, 1]), ".hidden": "keep", "empty.txt": ""
}
const source = { ...files, ".git/HEAD": "omit", "nested/.GIT/config": "omit" }
const button = (page, name) => page.getByRole("button", { name, exact: true })

// Hold a real read until the test releases it. Capture the handler's promise
// so even a discarded export can be awaited after its button leaves the DOM.
async function pauseZip(zip, doubleClick = false) {
  const gate = await zip.evaluateHandle(target => {
    const ready = Promise.withResolvers()
    const resume = Promise.withResolvers()
    const read = File.prototype.arrayBuffer
    const start = target.onclick
    const tasks = []
    File.prototype.arrayBuffer = async function (...args) {
      const bytes = await read.apply(this, args)
      if (this.name === "asset.bin") {
        ready.resolve()
        await resume.promise
      }
      return bytes
    }
    target.onclick = function (event) {
      const task = start.call(this, event)
      tasks.push(task)
      return task
    }
    return {
      async entered() {
        await ready.promise
        File.prototype.arrayBuffer = read
        target.onclick = start
        return tasks.length
      },
      async finish(fail) {
        if (fail) resume.reject(new DOMException("stale read", "NotReadableError"))
        else resume.resolve()
        await Promise.all(tasks)
      }
    }
  })
  if (doubleClick) await zip.dblclick()
  else await zip.click()
  expect(await gate.evaluate(g => g.entered())).toBe(doubleClick ? 2 : 1)
  await expect(zip).toHaveAttribute("aria-busy", "true")
  await expect(zip).toBeDisabled()
  return (fail = false) => gate.evaluate((g, fail) => g.finish(fail), fail)
}

function verifyZip(path, text) {
  // Read every entry with Python's independent CRC-checking reader. Keep
  // duplicates in the result so a second copy of a path also fails.
  const entries = execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    print(json.dumps(sorted((f.filename, archive.read(f).hex()) for f in archive.infolist())))
`, path], { encoding: "utf8" })
  const expected = { ...files, "README.md": text }
  expect(JSON.parse(entries)).toEqual(Object.keys(expected).sort().map(name => [name, Buffer.from(expected[name]).toString("hex")]))
}

for (const [action, width] of [
  ["edit", 1280], ["switch branch", 390], ["close and reopen", 1280], ["late read failure after edit", 390], ["double click", 1280]
]) {
  test(`offline ZIP during ${action} saves only the current branch at ${width}px`, async ({ page }, info) => {
    const root = info.outputPath("project")
    for (const [name, bytes] of Object.entries(source)) {
      const path = join(root, name)
      await mkdir(dirname(path), { recursive: true })
      await writeFile(path, bytes)
    }
    await page.setViewportSize({ width, height: 780 })
    await page.goto("/app/")
    const choose = button(page, "Choose a folder")
    await expect(choose).toBeVisible()
    await page.context().setOffline(true)
    const editor = page.getByLabel("File content")
    const branch = page.getByLabel("Select branch")
    const zip = button(page, "Download branch ZIP")
    const status = page.locator(".branch-export [role=status]")
    async function open() {
      const picker = page.waitForEvent("filechooser")
      await choose.click()
      await (await picker).setFiles(root)
      await expect(editor).toHaveValue("seed")
    }
    await open()
    await button(page, "Fork branch").click()
    await page.getByLabel("New branch name").fill("canopy")
    await button(page, "Create branch").click()
    await expect(branch).toHaveValue("canopy")
    await editor.fill("draft")
    await page.getByLabel("Find a file").fill("README")

    const downloads = []
    page.on("download", file => downloads.push(file.suggestedFilename()))
    // Also catch attempts synchronously, before Chromium emits a download.
    const attempts = await page.evaluateHandle(() => {
      const names = []
      const click = HTMLAnchorElement.prototype.click
      HTMLAnchorElement.prototype.click = function () {
        if (this.download) names.push(this.download)
        return click.call(this)
      }
      return names
    })
    const duplicate = action === "double click"
    const first = await pauseZip(zip, duplicate)
    let finish = first
    let text = "draft"
    let selected = "canopy"
    if (!duplicate) {
      if (action === "close and reopen") {
        page.once("dialog", dialog => dialog.accept())
        await button(page, "← Projects").click()
        await open()
        selected = "main"
        text = "seed"
      } else {
        if (action === "switch branch") {
          await branch.selectOption("main")
          selected = "main"
          text = "seed"
        } else {
          text = "new draft"
          await editor.fill(text)
        }
        await expect(status).toContainText("branch changed")
      }
      await expect(branch).toHaveValue(selected)
      await expect(editor).toHaveValue(text)
      await expect(zip).toBeEnabled()
      finish = await pauseZip(zip)
      await first(action === "late read failure after edit")
      await expect(zip).toHaveAttribute("aria-busy", "true")
      await expect(zip).toBeDisabled()
      await expect(status).toContainText("Preparing ZIP")
    }
    expect(await attempts.jsonValue()).toEqual([])
    expect(downloads).toEqual([])
    const pending = page.waitForEvent("download")
    await finish()
    const archive = info.outputPath("saved.zip")
    await (await pending).saveAs(archive)
    await expect(status).toContainText("Check your downloads")
    await expect(zip).toBeEnabled()
    await expect(editor).toHaveValue(text)
    expect(await attempts.jsonValue()).toEqual([`banian-${selected}.zip`])
    expect(downloads).toEqual([`banian-${selected}.zip`])
    if (action === "switch branch") {
      await branch.selectOption("canopy")
      await expect(editor).toHaveValue("draft")
    }
    await page.close()
    verifyZip(archive, text)
    for (const [name, bytes] of Object.entries(source)) {
      expect(await readFile(join(root, name)), name).toEqual(Buffer.from(bytes))
    }
  })
}
