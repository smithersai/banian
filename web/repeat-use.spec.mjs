import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

// Each visit starts signed out, with no previous tab, storage or temporary downloads.
async function visit(browser, baseURL, width, folder, check) {
  const page = await browser.newPage({ baseURL, viewport: { width, height: 780 } })
  try {
    await page.goto("/app/")
    const choose = page.getByRole("button", { name: "Choose a folder" })
    await expect(choose).toBeVisible()
    await page.context().setOffline(true)
    const picker = page.waitForEvent("filechooser")
    await choose.click()
    await (await picker).setFiles(folder)
    await expect(page.getByLabel("Select branch")).toHaveValue("main")
    await check(page)
    expect(await page.pageErrors()).toEqual([])
  } finally {
    await page.close()
  }
}

async function checkFile(page, path, text) {
  await page.getByRole("button", { name: path, exact: true }).click()
  await expect(page.getByLabel("File content")).toHaveValue(text)
}

test("two offline visits to the same project keep both exports and leave both originals intact", async ({ browser, baseURL }, info) => {
  test.slow(true, "Four fresh browser profiles share one test deadline, including startup and teardown")
  const project = info.outputPath("project")
  const saved = info.outputPath("saved")
  const tasks = [
    { width: 1280, path: "README.md", name: "README.md", original: "# Orchrd\n", edit: "# Orchard\n" },
    { width: 390, path: "docs/setup.md", name: "setup.md", original: "Run tests\n", edit: "Run npm test\n" }
  ]
  await mkdir(join(project, "docs"), { recursive: true })
  for (const task of tasks) await writeFile(join(project, task.path), task.original)

  const kept = []
  for (const task of tasks) {
    await visit(browser, baseURL, task.width, project, async page => {
      for (const file of tasks) await checkFile(page, file.path, file.original)
      await page.getByRole("button", { name: "Fork branch" }).click()
      await page.getByLabel("New branch name").fill("canopy")
      await page.getByRole("button", { name: "Create branch" }).click()
      const branch = page.getByLabel("Select branch")
      await expect(branch).toHaveValue("canopy")
      await checkFile(page, task.path, task.original)
      await page.getByLabel("File content").fill(task.edit)
      // Switching files must preserve the draft without changing its sibling.
      for (const other of tasks) {
        if (other !== task) await checkFile(page, other.path, other.original)
      }
      await checkFile(page, task.path, task.edit)
      const download = page.waitForEvent("download")
      await page.getByRole("button", { name: "Download file" }).click()
      const file = await download
      expect(file.suggestedFilename()).toBe(task.name)
      await file.saveAs(join(saved, task.name))
      await branch.selectOption("main")
      for (const file of tasks) await checkFile(page, file.path, file.original)
    })

    kept.push(task)
    for (const file of tasks) expect(await readFile(join(project, file.path), "utf8"), `Original ${file.path}`).toBe(file.original)
    for (const file of kept) expect(await readFile(join(saved, file.name), "utf8"), `Export ${file.name}`).toBe(file.edit)
    await visit(browser, baseURL, task.width, saved, async page => {
      for (const file of kept) await checkFile(page, file.name, file.edit)
    })
  }
})
