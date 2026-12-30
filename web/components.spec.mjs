import { test, expect } from "./browser.fixture.mjs"

if (process.env.GROVE_LIVE === "1") test.use({ baseURL: "https://banian.ai" })
const button = (page, name) => page.getByRole("button", { name, exact: true })

test("the same primary button stays legible and in place in the workspace and gallery", async ({ page }) => {
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 780 })
    for (const path of ["/components/", "/app/"]) {
      await page.goto(path)
      const primary = button(page, "Choose a folder")
      await expect(primary).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      await primary.scrollIntoViewIfNeeded()
      const atRest = await primary.boundingBox()
      await primary.hover()
      await expect(primary).toHaveCSS("color", "rgb(19, 63, 51)")
      expect(await primary.boundingBox()).toEqual(atRest)
      await expect(primary).toHaveCSS("background-image", /linear-gradient/)
      await expect(primary).toHaveCSS("box-shadow", /inset/)
      for (const face of ["::before", "::after"]) {
        expect(await primary.evaluate((el, pseudo) => getComputedStyle(el, pseudo).backgroundImage, face)).toBe("none")
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  }
})

test("both homepage Connect agent buttons match the gallery primary at every size", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  const face = control => control.evaluate(el => {
    const s = getComputedStyle(el)
    return [s.backgroundImage, s.color, s.boxShadow, s.borderRadius, s.font, s.minHeight, s.padding,
      s.gap, el.querySelector(".g-icon path")?.getAttribute("d")]
  })
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 780 })
    await page.mouse.move(0, 0)
    await page.goto("/components/")
    const example = button(page, "Choose a folder")
    const idle = await face(example)
    await example.hover()
    const hover = await face(example)
    await page.mouse.move(0, 0)
    await page.goto("/")
    const actions = page.locator("[data-connect]")
    await expect(actions).toHaveCount(2)
    for (const action of await actions.all()) {
      expect(await face(action)).toEqual(idle)
      await action.hover()
      expect(await face(action)).toEqual(hover)
      await page.mouse.move(0, 0)
    }
  }
})

test("gallery supports keyboard activation, validation, selectors, navigation and dismissal", async ({ page }) => {
  await page.goto("/components/")
  await button(page, "Choose a folder").press("Enter")
  await expect(page.getByText("Folder action pressed")).toBeVisible()
  await expect(page.getByRole("button", { name: "Open repo", disabled: true })).toBeDisabled()
  const refresh = button(page, "Refresh")
  await refresh.focus()
  await expect(page.getByRole("tooltip")).toHaveText("Refresh example")
  await refresh.press("Escape")
  await expect(page.getByRole("tooltip")).toHaveCount(0)
  const repo = page.getByLabel("Repository", { exact: true })
  await repo.fill("invalid")
  await repo.press("Enter")
  await expect(repo).toHaveAttribute("aria-invalid", "true")
  await repo.fill("banian/example")
  await repo.press("Enter")
  await expect(page.getByText("Repository format looks good.")).toBeVisible()
  await page.getByLabel("Branch", { exact: true }).selectOption("pond")
  for (const role of ["switch", "checkbox"]) {
    await page.getByRole(role).press("Space")
    await expect(page.getByRole(role)).toBeChecked()
  }
  await page.getByRole("radio").first().press("ArrowRight")
  await expect(page.getByRole("radio").last()).toBeChecked()
  await page.getByText("Advanced", { exact: true }).press("Enter")
  await expect(page.getByLabel("Public GitHub repository")).toBeVisible()
  await button(page, "Actions").click()
  const download = button(page, "Download")
  await expect(button(page, "Fork")).toBeFocused()
  await page.keyboard.press("End")
  await expect(download).toBeFocused()
  await download.press("Enter")
  await expect(page.getByText("Download selected")).toBeVisible()
  await page.getByRole("tab").first().press("ArrowRight")
  await expect(page.getByRole("tabpanel")).toHaveText(/logical bytes/)
  await button(page, "Open dialog").press("Space")
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(button(page, "Open dialog")).toBeFocused()
  await button(page, "Show popover").click()
  await expect(page.getByText("About the examples")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByText("About the examples")).toBeHidden()
})

test("phone gallery uses illustrative files, meter, progress and recovery without uploads", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto("/components/#files")
  const edited = button(page, "src/branches.mjs")
  await expect(edited).toHaveAccessibleDescription("Edited")
  await expect(edited.getByText("Edited")).toBeVisible()
  const calls = []
  page.on("request", request => {
    if (request.url().includes("api.github.com") || /\/api\/|\/mcp/.test(request.url())) calls.push(request.method())
  })
  await page.getByRole("searchbox").fill("zz")
  await expect(page.locator("#files").getByText("No matching files.")).toBeVisible()
  await page.getByRole("searchbox").fill("README")
  await button(page, "README.md").click()
  await expect(page.getByText("README.md selected")).toBeVisible()
  await expect(page.getByRole("table")).toBeVisible()
  await page.locator("#storage summary").click()
  await expect(page.locator("#storage dd")).toHaveText(["12 B", "8 B", "4 B", "4 B", "4 B"])
  await page.getByLabel("Storage example").selectOption("Unavailable")
  await expect(page.locator("#storage")).toContainText("Usage unavailable")
  await page.getByLabel("Storage example").selectOption("Zero")
  await expect(page.locator("#storage")).toContainText("0 B saved")
  await button(page, "Advance").click()
  await expect(page.getByText("55% complete")).toBeVisible()
  await button(page, "Try again").click()
  await expect(page.getByText("Example restored")).toBeVisible()
  await button(page, "Reset example").click()
  await expect(page.getByRole("alert")).toBeVisible()
  expect(calls).toEqual([])
})
