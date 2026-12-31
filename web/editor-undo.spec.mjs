import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

test("offline keyboard undo and redo restore exact exports and the close warning", async ({ page, context }, info) => {
  const project = info.outputPath("project")
  const source = join(project, "note.txt")
  // A decomposed accent, a non-BMP character and no newline after the last word.
  const original = Buffer.from("\uFEFFCafe\u0301 🌱\r\nSeed")
  const edited = Buffer.from("\uFEFFCafe\u0301 🌱\r\nSeeds")
  const displayed = "Cafe\u0301 🌱\nSeed"
  await mkdir(project)
  await writeFile(source, original)

  await page.goto("/app/")
  const button = name => page.getByRole("button", { name, exact: true })
  const editor = page.getByLabel("File content")
  const hint = page.locator(".save-status")
  await expect(button("Choose a folder")).toBeVisible()
  await context.setOffline(true)
  const picker = page.waitForEvent("filechooser")
  await button("Choose a folder").click()
  await (await picker).setFiles(project)
  await expect(editor).toHaveValue(displayed)
  await button("Fork branch").click()
  await page.getByLabel("New branch name").fill("canopy")
  await button("Create branch").click()
  await expect(page.getByLabel("Select branch")).toHaveValue("canopy")
  await expect(editor).toHaveValue(displayed)
  await expect(hint).toBeEmpty()

  async function checkExport(expected) {
    const pending = page.waitForEvent("download")
    await button("Download file").click()
    const download = await pending
    expect(download.suggestedFilename()).toBe("note.txt")
    expect(await readFile(await download.path())).toEqual(expected)
  }

  await editor.press("ControlOrMeta+a")
  await editor.press("ArrowRight")
  await editor.press("s")
  await expect(editor).toHaveValue(displayed + "s")
  await expect(hint).toContainText("Edits stay in this tab")
  await checkExport(edited)

  await editor.press("ControlOrMeta+z")
  await expect(editor).toHaveValue(displayed)
  await expect(hint).toBeEmpty()
  await checkExport(original)

  await editor.press("ControlOrMeta+Shift+KeyZ")
  await expect(editor).toHaveValue(displayed + "s")
  await expect(hint).toContainText("Edits stay in this tab")
  await checkExport(edited)

  // Redo must protect the edit even after a download. Undo must release it.
  const warning = page.waitForEvent("dialog")
  await page.close({ runBeforeUnload: true })
  const dialog = await warning
  await dialog.dismiss()
  expect(dialog.type()).toBe("beforeunload")
  await editor.press("ControlOrMeta+z")
  await expect(editor).toHaveValue(displayed)
  await expect(hint).toBeEmpty()
  const dialogs = []
  page.on("dialog", dialog => { dialogs.push(dialog.type()); return dialog.accept() })
  const closed = page.waitForEvent("close")
  await page.close({ runBeforeUnload: true })
  await closed
  expect(dialogs).toEqual([])
  expect(await readFile(source)).toEqual(original)
})
