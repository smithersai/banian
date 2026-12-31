import { execFileSync } from "node:child_process"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

test("offline ZIP keeps a draft beyond 250 search results and files outside the filter", async ({ page, context }, info) => {
  const root = info.outputPath("project")
  const notes = {}
  for (const side of ["east", "west"]) {
    await mkdir(join(root, "notes", side), { recursive: true })
    for (let i = 0; i < 126; i++) {
      const path = `notes/${side}/葉-${i}.txt`
      notes[path] = `${side} ${i}\n`
      await writeFile(join(root, path), notes[path])
    }
  }
  const binary = Buffer.from([0, 255, 128])
  await writeFile(join(root, "cover.bin"), binary)

  await page.goto("/app/")
  const button = name => page.getByRole("button", { name, exact: true })
  await expect(button("Choose a folder")).toBeVisible()
  await context.setOffline(true)
  const picker = page.waitForEvent("filechooser")
  await button("Choose a folder").click()
  await (await picker).setFiles(root)

  const search = page.getByLabel("Find a file")
  const rows = page.locator(".paths button")
  const editor = page.getByLabel("File content")
  await search.fill("notes/")
  await expect(rows).toHaveCount(250)
  // Directory enumeration order varies. Edit a path actually omitted by the cap.
  const shown = await rows.allTextContents()
  const omitted = Object.keys(notes).filter(path => !shown.includes(path))
  expect(omitted).toHaveLength(2)
  const target = omitted[0]
  await search.fill(target)
  await button(target).click()
  await expect(editor).toHaveValue(notes[target])
  const draft = "新しい葉 🌱\n"
  await editor.fill(draft)
  await search.fill("notes/")
  await expect(rows).toHaveCount(250)
  await expect(button(target)).toHaveCount(0)
  await button(shown[0]).click()
  await expect(editor).toHaveValue(notes[shown[0]])

  const pending = page.waitForEvent("download")
  await button("Download branch ZIP").click()
  const archive = info.outputPath("branch.zip")
  await (await pending).saveAs(archive)
  const entries = execFileSync("python3", ["-I", "-c", `
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    print(json.dumps([(item.filename, archive.read(item).hex()) for item in archive.infolist()]))
`, archive], { encoding: "utf8" })
  const actual = JSON.parse(entries)
  const expected = { ...notes, [target]: draft, "cover.bin": binary }
  expect(actual.map(([path]) => path).sort()).toEqual(Object.keys(expected).sort())
  for (const [path, hex] of actual) expect(hex, path).toBe(Buffer.from(expected[path]).toString("hex"))
  expect(await readFile(join(root, target), "utf8")).toBe(notes[target])
})
