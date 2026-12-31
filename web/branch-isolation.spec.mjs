import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

test.beforeEach(async ({ page, context }, info) => {
  const root = info.outputPath("orchard")
  await mkdir(root)
  await writeFile(join(root, "README.md"), "seed")
  await writeFile(join(root, "notes.txt"), "spring")
  await page.goto("/app/")
  const choose = page.getByRole("button", { name: "Choose a folder" })
  await expect(choose).toBeVisible()
  await context.setOffline(true)
  const picker = page.waitForEvent("filechooser")
  await choose.click()
  await (await picker).setFiles(root)
  await expect(page.getByLabel("File content")).toHaveValue("seed")
})

async function fork(page, name) {
  await page.getByRole("button", { name: "Fork branch" }).click()
  await page.getByLabel("New branch name").fill(name)
  await page.getByRole("button", { name: "Create branch" }).click()
  await expect(page.getByLabel("Select branch")).toHaveValue(name)
}

test("a nested fork keeps the close warning until its last inherited edit is reverted", async ({ page }) => {
  const branch = page.getByLabel("Select branch")
  const editor = page.getByLabel("File content")
  const hint = page.locator(".save-status")
  const notes = page.getByRole("button", { name: "notes.txt" })
  await editor.fill("sprout")
  await fork(page, "canopy")
  await notes.click()
  await expect(editor).toHaveValue("spring")
  await editor.fill("summer")
  await fork(page, "leaf")

  // Revert notes from child to parent, then README in the opposite order.
  await expect(editor).toHaveValue("summer")
  await editor.fill("spring")
  await expect(hint).toBeEmpty()
  await branch.selectOption("canopy")
  await expect(editor).toHaveValue("summer")
  await editor.fill("spring")
  await branch.selectOption("main")
  await expect(editor).toHaveValue("spring")
  await page.getByRole("button", { name: "README.md" }).click()
  for (const name of ["main", "canopy"]) {
    if (name !== "main") await branch.selectOption(name)
    await expect(editor).toHaveValue("sprout")
    await editor.fill("seed")
    await expect(hint).toBeEmpty()
  }

  // Only leaf's unopened README is still dirty. Closing from clean canopy must warn.
  const warning = page.waitForEvent("dialog")
  await page.close({ runBeforeUnload: true })
  const dialog = await warning
  await dialog.dismiss()
  expect(dialog.type()).toBe("beforeunload")
  await branch.selectOption("leaf")
  await expect(editor).toHaveValue("sprout")
  await expect(hint).toContainText("this tab")
  await editor.fill("seed")
  await notes.click()
  await expect(editor).toHaveValue("spring")
  await expect(hint).toBeEmpty()

  const dialogs = []
  page.on("dialog", dialog => { dialogs.push(dialog.type()); return dialog.accept() })
  const closed = page.waitForEvent("close")
  await page.close({ runBeforeUnload: true })
  await closed
  expect(dialogs).toEqual([])
})

for (const outcome of ["success", "failure"]) {
  test(`a late local read ${outcome} on main cannot replace a newer draft at the same path`, async ({ page }) => {
    const branch = page.getByLabel("Select branch")
    const editor = page.getByLabel("File content")
    const download = page.getByRole("button", { name: "Download file" })
    await fork(page, "canopy")
    await branch.selectOption("main")
    await expect(editor).toHaveValue("seed")

    // Pause the first read before either branch has pinned the file.
    const pending = await page.evaluateHandle(() => {
      const read = File.prototype.arrayBuffer
      const gate = Promise.withResolvers()
      File.prototype.arrayBuffer = function () {
        File.prototype.arrayBuffer = read
        gate.file = this
        return gate.promise
      }
      return gate
    })
    await page.getByRole("button", { name: "notes.txt" }).click()
    await expect(page.locator(".read-status")).toContainText("Opening file")
    await expect(editor).toBeDisabled()
    await expect(download).toBeDisabled()
    await branch.selectOption("canopy")
    await expect(editor).toHaveValue("spring")
    await editor.fill("autumn")
    await pending.evaluate(async (gate, outcome) => {
      if (outcome === "success") gate.resolve(await gate.file.arrayBuffer())
      else gate.reject(new DOMException("Read interrupted", "NotReadableError"))
      await Promise.allSettled([gate.promise])
    }, outcome)

    await expect(editor).toHaveValue("autumn")
    await expect(download).toBeEnabled()
    await expect(page.locator(".read-status")).toBeEmpty()
    await expect(page.getByRole("button", { name: "Try again" })).toBeHidden()
    await branch.selectOption("main")
    await expect(editor).toHaveValue("spring")
    await branch.selectOption("canopy")
    await expect(editor).toHaveValue("autumn")
  })
}
