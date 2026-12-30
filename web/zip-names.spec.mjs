import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

test("ZIP warns about names that can merge on another disk without changing either entry", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto("/app/")
  await expect(page.getByRole("button", { name: "Choose a folder" })).toBeVisible()
  await context.setOffline(true)
  let scenario = 0
  for (const [left, right, risk] of [
    ["guide/README.md", "api/README.md", false],
    ["docs/Note.md", "docs/note.md", true],
    ["docs/caf\u00e9.md", "docs/cafe\u0301.md", true],
    ["Guide/one.md", "guide/two.md", true]
  ]) {
    // Use a real directory on Linux CI. On the Mac, the source volume itself
    // may collapse these names, so supply both entries at the picker boundary.
    if (process.platform === "linux") {
      const folder = info.outputPath("source-" + scenario++)
      for (const [i, path] of [left, right].entries()) {
        await mkdir(dirname(join(folder, path)), { recursive: true })
        await writeFile(join(folder, path), String(i), { flag: "wx" })
      }
      await page.locator("input[webkitdirectory]").setInputFiles(folder)
    } else {
      await page.locator("input[webkitdirectory]").evaluate((input, names) => {
        const files = names.map((path, i) => {
          const file = new File([String(i)], path.split("/").pop())
          Object.defineProperty(file, "webkitRelativePath", { value: "source/" + path })
          return file
        })
        Object.defineProperty(input, "files", { value: files, configurable: true })
        input.dispatchEvent(new Event("change"))
      }, [left, right])
    }
    await page.locator(`.paths button[title="${left}"]`).click()
    const editor = page.getByLabel("File content")
    await expect(editor).toHaveValue("0")
    await editor.fill("edited")
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download branch ZIP" }).click()
    const archive = await (await pending).path()
    // Read directly so extraction cannot fold two names into one on this host.
    const entries = execFileSync("python3", ["-I", "-c",
      "import json, sys, zipfile; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps([[f.filename,z.read(f).decode()] for f in z.infolist()]))",
      archive])
    expect(JSON.parse(entries).sort()).toEqual([[left, "edited"], [right, "1"]].sort())
    const status = page.locator(".branch-export [role=status]")
    await expect(status).toContainText("Check your downloads")
    if (risk) await expect(status).toContainText("may merge")
    else await expect(status).not.toContainText("may merge")
    await expect(editor).toHaveValue("edited")
    expect(await page.locator("#workspace").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    page.once("dialog", dialog => dialog.accept())
    await page.getByRole("button", { name: "← Projects" }).click()
  }
})
