import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

if (process.env.GROVE_LIVE === "1") test.use({ baseURL: "https://banian.ai" })

for (const width of [1280, 390]) {
  test(`offline exports preserve UTF-8 BOM and mixed line endings at ${width}px`, async ({ page, context }, info) => {
    const root = info.outputPath("project")
    const source = join(root, "note.txt")
    const original = Buffer.from("\uFEFFone\r\noak\ntwo\rthree")
    const changed = Buffer.from("\uFEFFone\r\nelm\ntwo\rthree")
    await mkdir(root)
    await writeFile(source, original)
    await page.setViewportSize({ width, height: 844 })
    await page.goto("/app/")
    const click = name => page.getByRole("button", { name, exact: true }).click()
    const editor = page.getByLabel("File content")
    const branch = page.getByLabel("Select branch")
    const save = async name => {
      const event = page.waitForEvent("download")
      await click("Download file")
      await (await event).saveAs(info.outputPath(name))
    }
    await expect(page.getByRole("button", { name: "Choose a folder" })).toBeVisible()
    await context.setOffline(true)
    const picker = page.waitForEvent("filechooser")
    await click("Choose a folder")
    await (await picker).setFiles(root)
    await expect(editor).toHaveValue("one\noak\ntwo\nthree")
    await click("Fork branch")
    await page.getByLabel("New branch name").fill("canopy")
    await click("Create branch")
    await expect(branch).toHaveValue("canopy")
    await expect(editor).toHaveValue("one\noak\ntwo\nthree")
    await editor.focus()
    await editor.evaluate(el => el.setSelectionRange(4, 7))
    await editor.pressSequentially("elm")
    await expect(editor).toHaveValue("one\nelm\ntwo\nthree")
    await branch.selectOption("main")
    await expect(editor).toHaveValue("one\noak\ntwo\nthree")
    await save("parent.txt")
    await branch.selectOption("canopy")
    await expect(editor).toHaveValue("one\nelm\ntwo\nthree")
    await save("child.txt")
    await editor.fill("temporary")
    await branch.selectOption("main")
    await expect(editor).toHaveValue("one\noak\ntwo\nthree")
    await branch.selectOption("canopy")
    await expect(editor).toHaveValue("temporary")
    await editor.fill("one\noak\ntwo\nthree")
    // A stale status must fail the test without hiding the file comparisons.
    await expect.soft(page.locator(".save-status")).toBeEmpty()
    await save("restored.txt")
    await page.close()

    expect(await readFile(source)).toEqual(original)
    for (const [name, expected] of [["restored.txt", original], ["parent.txt", original], ["child.txt", changed]]) {
      expect.soft(await readFile(info.outputPath(name)), `Exact bytes of ${name}`).toEqual(expected)
    }
  })
}
