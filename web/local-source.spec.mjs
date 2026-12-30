import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

// The Mac core check in checks/local-source.py opens the commit in this situation.
// A browser folder import must start from the working file, even on another branch.
test("a tab fork keeps unstaged text without changing Git or the working file", async ({ page, context }, info) => {
  const repo = info.outputPath("project")
  const file = join(repo, "note.txt")
  await mkdir(repo)
  const git = (...args) => execFileSync("git", args, {
    cwd: repo, encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: info.outputDir, GIT_CONFIG_NOSYSTEM: "1", GIT_ALLOW_PROTOCOL: "" }
  })
  git("init", "-q", "-b", "orchard", "--template=")
  await writeFile(file, "seed")
  git("add", "note.txt")
  git("-c", "user.name=Test", "-c", "user.email=test@example.invalid", "commit", "-qm", "Seed")
  await writeFile(file, "bud")
  git("add", "note.txt")
  await writeFile(file, "sprout")
  const refs = git("show-ref", "--heads")

  await page.goto("/app/")
  const choose = page.getByRole("button", { name: "Choose a folder" })
  await expect(choose).toBeVisible()
  await context.setOffline(true)
  const picker = page.waitForEvent("filechooser")
  await choose.click()
  await (await picker).setFiles(repo)
  const editor = page.getByLabel("File content")
  const branch = page.getByLabel("Select branch")
  await expect(editor).toHaveValue("sprout")
  await expect(page.locator(".paths button")).toHaveCount(1)
  const parent = await branch.inputValue()
  await page.getByRole("button", { name: "Fork branch" }).click()
  await page.getByLabel("New branch name").fill("canopy")
  await page.getByRole("button", { name: "Create branch" }).click()
  await expect(branch).toHaveValue("canopy")
  await expect(editor).toHaveValue("sprout")
  await editor.fill("sprout + oak")
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).click()
  const saved = info.outputPath("export.txt")
  await (await download).saveAs(saved)
  await branch.selectOption(parent)
  await expect(editor).toHaveValue("sprout")
  await page.close()

  expect(await readFile(saved, "utf8")).toBe("sprout + oak")
  expect(await readFile(file, "utf8")).toBe("sprout")
  expect(git("show", ":note.txt")).toBe("bud")
  expect(git("symbolic-ref", "--short", "HEAD").trim()).toBe("orchard")
  expect(git("show-ref", "--heads")).toBe(refs)
})
