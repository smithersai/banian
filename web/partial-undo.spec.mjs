import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

for (const width of [390, 1280]) {
  test(`undoing only the last deletion restores the exact draft in file and ZIP at ${width}px`, async ({ page, context }, info) => {
    const root = info.outputPath("orchard")
    await mkdir(root)
    const source = join(root, "README.md")
    const original = Buffer.from("\uFEFFCode\r\nOne\nTwo\rThree")
    const draft = Buffer.from("\uFEFFCode!\r\nOne\nTwo\rThree")
    await writeFile(source, original)
    await page.setViewportSize({ width, height: 780 })
    await page.goto("/app/")
    const button = name => page.getByRole("button", { name, exact: true })
    await expect(button("Choose a folder")).toBeVisible()
    await context.setOffline(true)
    const picker = page.waitForEvent("filechooser")
    await button("Choose a folder").click()
    await (await picker).setFiles(root)
    const editor = page.getByLabel("File content")
    await expect(editor).toHaveValue("Code\nOne\nTwo\nThree")

    async function download(name) {
      const pending = page.waitForEvent("download")
      await button(name).click()
      return (await pending).path()
    }
    await editor.focus()
    await editor.evaluate(el => el.setSelectionRange(4, 4))
    await page.keyboard.insertText("!")
    await expect(editor).toHaveValue("Code!\nOne\nTwo\nThree")
    expect(await readFile(await download("Download file"))).toEqual(draft)

    // Keep the first edit. Undo only removing One and its LF.
    await editor.focus()
    await editor.evaluate(el => el.setSelectionRange(6, 10))
    await editor.press("Backspace")
    await expect(editor).toHaveValue("Code!\nTwo\nThree")
    await editor.press("ControlOrMeta+z")
    await expect(editor).toHaveValue("Code!\nOne\nTwo\nThree")
    await expect(page.locator(".save-status")).toContainText("Edits stay in this tab")
    const file = await readFile(await download("Download file"))
    const archive = await download("Download branch ZIP")
    const zipped = execFileSync("python3", ["-I", "-c",
      "import sys, zipfile; sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read('README.md'))", archive])
    expect(await readFile(source)).toEqual(original)
    expect.soft(file, "partial undo in Download file").toEqual(draft)
    expect.soft(zipped, "partial undo in branch ZIP").toEqual(draft)
  })
}
