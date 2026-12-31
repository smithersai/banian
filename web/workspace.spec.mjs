import { execFileSync } from "node:child_process"
import { mkdir, readFile, readdir, truncate, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { test, expect } from "./browser.fixture.mjs"

// Only these disposable, local-folder cases may target the live site.
if (process.env.GROVE_LIVE === "1") test.use({ baseURL: "https://banian.ai" })

async function checkWelcome(page) {
  await expect(page.locator('#workspace a[href="https://smithers.sh/app"]')).toHaveCount(0)
  await expect(page.locator("#workspace")).not.toContainText(/Cloud terminal|Requires separate Cloud access|Branches and edits stay|Download changes before/)
  await expect(page.getByLabel("Public GitHub repository")).toBeHidden()
  await expect(page.locator(".advanced button")).toBeHidden()
  await expect(page.getByText("Advanced", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Choose a folder" })).toBeVisible()
  await expect(page.locator("#workspace-connect")).toBeVisible()
}

async function choose(page, info, files) {
  const root = info.outputPath("orchard")
  await Promise.all(Object.entries(files).map(async ([name, data]) => {
    const path = join(root, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, data)
  }))
  await openFolder(page, root)
  return root
}

async function openFolder(page, root) {
  const picker = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "Choose a folder" }).click()
  await (await picker).setFiles(root)
}

async function fork(page, name) {
  await page.getByRole("button", { name: "Fork branch" }).click()
  await page.getByLabel("New branch name").fill(name)
  await page.getByRole("button", { name: "Create branch" }).click()
  await expect(page.getByLabel("Select branch")).toHaveValue(name)
}

test("folder picker and public repo disclosure work with keyboard on desktop and mobile", async ({ page }) => {
  const requests = []
  await page.route("https://api.github.com/**", route => { requests.push(route.request().method()); return route.abort() })
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 780 })
    await page.goto("/app/")
    await checkWelcome(page)
    const picker = page.waitForEvent("filechooser")
    await page.getByRole("button", { name: "Choose a folder" }).press("Enter")
    expect(await (await picker).element().evaluate(input => input.webkitdirectory)).toBe(true)
    const summary = page.locator(".advanced summary")
    await summary.press("Space")
    await page.keyboard.press("Tab")
    await expect(page.getByLabel("Public GitHub repository")).toBeFocused()
    await expect(page.getByRole("button", { name: "Open repo" })).toBeVisible()
    for (const id of ["#grove-space", "#workspace"]) {
      expect(await page.locator(id).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
    await summary.press("Enter")
    await checkWelcome(page)
  }
  expect(requests).toEqual([])
})

test("keyboard focus stays in view from branch creation through download and back", async ({ page }, info) => {
  const branches = page.getByLabel("Select branch")
  const editor = page.getByLabel("File content")
  const download = page.getByRole("button", { name: "Download file" })
  const tab = async (target, reverse = false) => {
    await page.keyboard.press(reverse ? "Shift+Tab" : "Tab")
    await expect(target).toBeFocused()
    if (target === editor || target === download) {
      await expect(target).toHaveCSS("outline-style", "solid")
      await expect(target).toHaveCSS("outline-offset", "-3px")
    }
  }
  for (const [width, height] of [[390, 780], [320, 568], [1280, 780]]) {
    await page.setViewportSize({ width, height })
    await page.goto("/app/")
    await choose(page, info, { "note.txt": "seed" })
    await expect(branches).toBeFocused()
    await tab(page.getByRole("button", { name: "Fork branch" }))
    await page.keyboard.press("Enter")
    await expect(page.getByLabel("New branch name")).toBeFocused()
    await page.keyboard.type("canopy")
    await page.keyboard.press("Enter")
    await expect(branches).toHaveValue("canopy")
    await expect(branches).toBeFocused()
    await expect(editor).toHaveValue("seed")

    const controls = [page.getByRole("button", { name: "Fork branch" }),
      page.getByRole("button", { name: "Download branch ZIP" }),
      page.getByLabel("Find a file"), page.getByRole("button", { name: "note.txt" }), editor]
    for (const control of controls) await tab(control)
    await page.keyboard.type("oak")
    await tab(download)
    await expect(download).toBeInViewport({ ratio: 1 })
    for (const control of [...controls.toReversed(), branches]) {
      await tab(control, true)
      const bar = await page.locator(".app-bar").boundingBox()
      expect((await control.boundingBox()).y).toBeGreaterThanOrEqual(bar.y + bar.height)
    }
    await tab(page.getByRole("button", { name: "← Projects" }), true)
    page.once("dialog", dialog => dialog.accept())
    await page.keyboard.press("Enter")
    await expect(page.getByRole("button", { name: "Choose a folder" })).toBeFocused()
  }
})

test("keyboard activation skips the remaining files and Escape returns to the selected path", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  await choose(page, info, { "README.md": "start", "one.txt": "one", "two.txt": "two", "three.txt": "three" })
  const editor = page.getByLabel("File content")
  const search = page.getByLabel("Find a file")
  const row = page.getByRole("button", { name: "one.txt" })
  await expect(editor).toHaveValue("start")
  await search.fill(".txt")
  await row.press("Enter")
  await expect(editor).toHaveValue("one")
  await expect(editor).toBeFocused()
  await editor.fill("edited")
  await page.keyboard.press("Escape")
  await expect(row).toBeFocused()
  await expect(row).toBeInViewport()
  await page.keyboard.press("Space")
  await expect(editor).toBeFocused()
  await expect(editor).toHaveValue("edited")
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "Download file" })).toBeFocused()
  await search.fill("absent")
  await expect(page.getByRole("status").filter({ hasText: "No matching files." })).toBeVisible()
  await page.keyboard.press("Tab")
  await expect(editor).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(search).toBeFocused()
  await search.clear()
  await row.click()
  await expect(editor).toHaveValue("edited")
  await expect(editor).not.toBeFocused()
})

test("short screens show a full file row on return from the editor", async ({ page }, info) => {
  await page.goto("/app/")
  await choose(page, info, { "README.md": "start", "one.txt": "one", "two.txt": "two", "three.txt": "three" })
  const editor = page.getByLabel("File content")
  const files = page.locator(".paths button")
  for (const [width, height] of [[568, 320], [640, 360], [320, 568]]) {
    await page.setViewportSize({ width, height })
    // Directory enumeration order differs across platforms. Exercise both scroll limits.
    for (const row of [files.first(), files.nth(1), files.last()]) {
      await page.getByLabel("Find a file").focus()
      await row.press("Enter")
      await expect(editor).toBeFocused()
      await expect(editor).toBeInViewport({ ratio: 1 })
      await page.keyboard.press("Escape")
      await expect(row).toBeFocused()
      await expect(row).toBeInViewport({ ratio: 1 })
    }
  }
})

test("a slow file open respects the next focus choice and a keyboard retry opens the editor", async ({ page }, info) => {
  await page.goto("/app/")
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    let attempts = 0
    File.prototype.arrayBuffer = function () {
      if (this.name === "delayed.txt") return new Promise(resolve => { window.finishRead = () => resolve(read.call(this)) })
      if (this.name === "retry.txt" && ++attempts < 3) return Promise.reject(new DOMException("unreadable", "NotReadableError"))
      return read.call(this)
    }
  })
  await choose(page, info, { "README.md": "start", "delayed.txt": "late", "retry.txt": "ready" })
  const editor = page.getByLabel("File content")
  const search = page.getByLabel("Find a file")
  await expect(editor).toHaveValue("start")
  await page.getByRole("button", { name: "delayed.txt" }).press("Enter")
  await expect(editor).toBeDisabled()
  await search.focus()
  await page.evaluate(() => window.finishRead())
  await expect(editor).toHaveValue("late")
  await expect(search).toBeFocused()
  await page.getByRole("button", { name: "retry.txt" }).press("Enter")
  const retry = page.getByRole("button", { name: "Try again" })
  await expect(retry).toBeFocused()
  await expect(retry).toHaveAccessibleDescription(/retry.txt Branch main .*readable/)
  await page.keyboard.press("Enter")
  await expect(retry).toBeEnabled()
  await expect(retry).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(editor).toHaveValue("ready")
  await expect(editor).toBeFocused()
  await expect(retry).toBeHidden()
})

test("forced colors clear the artwork behind controls and keep file icons legible", async ({ page }, info) => {
  await page.emulateMedia({ forcedColors: "active" })
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 780 })
    await page.goto("/components/")
    await expect(page.locator(".canopy")).toHaveCSS("background-image", "none")
    await page.goto("/app/")
    const workspace = page.locator("#workspace")
    await checkWelcome(page)
    await expect(workspace).toHaveCSS("background-image", "none")
    await choose(page, info, { "note.txt": "seed" })
    const row = page.getByRole("button", { name: "note.txt" })
    await page.getByLabel("Find a file").press("Tab")
    await expect(row).toBeFocused()
    await expect(workspace).toHaveCSS("background-image", "none")
    await expect(row.locator("svg")).toHaveCSS("color", await row.evaluate(el => getComputedStyle(el).color))
  }
  await page.emulateMedia({ forcedColors: "none" })
  await expect(page.locator("#workspace")).toHaveCSS("background-image", /ferns\.webp/)
})

test("same-name files identify their branch, edits and download scope offline", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  const guide = "guide/README.md", api = "api/README.md"
  await choose(page, info, { [guide]: "guide", [api]: "api" })
  await fork(page, "canopy")
  const button = name => page.getByRole("button", { name, exact: true })
  const editor = page.getByLabel("File content")
  const branch = page.getByLabel("Select branch")
  const download = button("Download file")
  await button(guide).click()
  await expect(editor).toHaveValue("guide")
  await expect(editor).toHaveAccessibleDescription("guide/README.md Branch canopy")
  await editor.fill("guide draft")
  await button(api).click()
  await expect(editor).toHaveValue("api")
  await editor.fill("api draft")
  await editor.press("Tab")
  await expect(download).toBeFocused()
  await expect(page.locator(".source-pane").getByText("Branch canopy")).toBeInViewport()
  await expect(download).toHaveAccessibleDescription(/api\/README\.md Branch canopy .*this tab/)
  await expect(button("Download branch ZIP")).toHaveAccessibleDescription(/Branch canopy .*2 files.*hidden files/)
  const pending = page.waitForEvent("download")
  await page.keyboard.press("Enter")
  expect(await readFile(await (await pending).path(), "utf8")).toBe("api draft")
  await expect(download).toHaveAccessibleDescription(/api\/README\.md Branch canopy .*Check your downloads/)
  await page.getByLabel("Find a file").fill("guide")
  await expect(button(guide)).toHaveAccessibleDescription("Edited")
  await page.getByLabel("Find a file").fill("")
  await expect(button(api)).toHaveAccessibleDescription("Edited")
  await fork(page, "bud")
  await expect(editor).toHaveValue("api draft")
  await expect(editor).toHaveAccessibleDescription(/api\/README\.md Branch bud/)
  await expect(button(api)).toHaveAccessibleDescription("Edited")
  await editor.fill("api")
  await expect(button(api)).not.toHaveAccessibleDescription("Edited")
  await expect(button(guide)).toHaveAccessibleDescription("Edited")
  await branch.selectOption("main")
  await expect(editor).toHaveValue("api")
  await expect(download).toHaveAccessibleDescription("api/README.md Branch main")
  await expect(page.locator(".paths")).not.toContainText("Edited")
  await branch.selectOption("canopy")
  await expect(editor).toHaveValue("api draft")
  await expect(button(api)).toHaveAccessibleDescription("Edited")
})

test("long file and branch names leave room to edit and download on a narrow screen", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ forcedColors: "active" })
  await page.goto("/app/")
  const path = "guides/" + "project-notes-".repeat(11) + "案.md"
  const branch = "review/".repeat(13) + "final"
  await choose(page, info, { [path]: "draft" })
  await fork(page, branch)
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("draft")
  await expect(editor).toHaveAccessibleDescription(path + " Branch " + branch)
  await editor.fill("edited")
  await expect(page.getByRole("button", { name: path, exact: true })).toHaveAccessibleDescription("Edited")
  expect((await editor.boundingBox()).height).toBeGreaterThanOrEqual(96)
  await editor.press("Tab")
  await expect(page.getByRole("button", { name: "Download file" })).toBeInViewport({ ratio: 1 })
  for (const selector of ["#workspace", ".paths", ".source-pane"]) {
    expect(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})

async function guardLocalTraffic(context, baseURL, markers) {
  const requests = []
  // Playwright routes only the first request in a redirect chain.
  context.on("request", request => {
    if (request.redirectedFrom()) requests.push({ type: "redirect" })
  })
  await context.routeWebSocket(/.*/, socket => {
    requests.push({ type: "websocket" })
    return socket.close()
  })
  await context.route("**/*", route => {
    const request = route.request()
    const url = new URL(request.url())
    const type = request.resourceType()
    // A same-origin GET can still look up an account or start a service.
    const asset = url.origin === baseURL && request.method() === "GET" && !url.search &&
      ["document", "script", "stylesheet", "image", "font"].includes(type) &&
      /^\/(app\/|app\/[\w-]+\.(css|mjs)|art\/[\w-]+\.webp|fonts\/[\w-]+\.woff2|[\w-]+\.svg)?$/.test(url.pathname)
    // Cloudflare adds the performance beacon on the live site only. Keep
    // checking its payload as well as ordinary app traffic for fixture data.
    const beacon = baseURL === "https://banian.ai" && (
      (url.origin === "https://static.cloudflareinsights.com" && url.pathname.startsWith("/beacon.min.js/") && request.method() === "GET") ||
      (url.origin === baseURL && url.pathname === "/cdn-cgi/rum" && request.method() === "POST"))
    const includesFile = markers.some(value => [value, encodeURIComponent(value)].some(marker =>
      request.url().includes(marker) || request.postData()?.includes(marker)))
    if (!includesFile && (asset || beacon)) return route.continue()
    requests.push({ method: request.method(), type, includesFile })
    return route.abort()
  })
  return requests
}

test("signed-out homepage to local export needs no account, billing or pairing calls", async ({ page, context, baseURL }, info) => {
  const requests = await guardLocalTraffic(context, baseURL, ["trial.txt", "trial-source", "trial-edit"])
  await page.goto("/")
  await page.getByRole("button", { name: "Connect agent" }).first().click()
  await page.getByRole("button", { name: /Open workspace without an agent/ }).click()
  await checkWelcome(page)
  // Stay online to catch calls that would be skipped in offline mode.
  const root = await choose(page, info, { "trial.txt": "trial-source" })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("trial-source")
  await fork(page, "trial")
  await editor.fill("trial-edit")
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).click()
  const file = await downloaded
  expect(await readFile(await file.path(), "utf8")).toBe("trial-edit")
  expect(await readFile(join(root, "trial.txt"), "utf8")).toBe("trial-source")
  expect(requests).toEqual([])
})

test("offline folder import, nested forks, UTF-8 accounting, download and discard", async ({ page, context, baseURL }, info) => {
  const requests = await guardLocalTraffic(context, baseURL, ["src/note.txt", ".git/config", "local-only", "🌱"])
  await page.goto("/app/")
  await expect(page.getByRole("heading", { name: "Your workspace" })).toBeVisible()
  await expect(page.locator("#back-home")).toContainText("Back to Banian")
  await expect(page.locator("#back-home svg.product-symbol")).toBeVisible()
  await checkWelcome(page)
  await context.setOffline(true)
  const root = await choose(page, info, {
    "README.md": "seed", "src/note.txt": "oak", ".git/config": "local-only", "src/.git/HEAD": "excluded"
  })
  const editor = page.getByLabel("File content")
  const branch = page.getByLabel("Select branch")
  const stats = page.locator("#storage [role=status]")
  await expect(editor).toHaveValue("seed")
  await expect(page.locator(".paths button")).toHaveCount(2)
  const row = page.locator(".paths .g-file").first()
  const glyph = await row.locator("svg").boundingBox()
  const label = await row.locator("span").boundingBox()
  expect(label.x - (glyph.x + glyph.width)).toBeCloseTo(9, 0)
  await page.getByLabel("Find a file").press("Tab")
  await expect(row).toBeFocused()
  await expect(row).toHaveCSS("outline-offset", "-3px")
  await expect(stats).toHaveText("7 B used · 0 B saved")
  await fork(page, "canopy")
  await expect(stats).toHaveText("7 B used · 7 B saved")
  await page.getByRole("button", { name: "src/note.txt" }).click()
  await expect(editor).toHaveValue("oak")
  await editor.fill("🌱")
  await expect(stats).toHaveText("11 B used · 4 B saved")
  await fork(page, "leaf")
  await expect(stats).toHaveText("11 B used · 12 B saved")
  await editor.fill("elm")
  await expect(stats).toHaveText("14 B used · 8 B saved")
  await page.locator("#storage summary").press("Enter")
  await expect(page.locator("#storage dd")).toHaveText(["22 B", "14 B", "4 B", "10 B", "8 B"])
  await page.keyboard.press("Escape")
  await expect(page.locator("#storage summary")).toBeFocused()
  for (const [name, text] of [["main", "oak"], ["canopy", "🌱"], ["leaf", "elm"]]) {
    await branch.selectOption(name)
    await expect(editor).toHaveValue(text)
  }
  const downloaded = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).click()
  const file = await downloaded
  expect(file.suggestedFilename()).toBe("note.txt")
  expect(await readFile(await file.path(), "utf8")).toBe("elm")
  expect(await readFile(join(root, "src/note.txt"), "utf8")).toBe("oak")
  const back = page.getByRole("button", { name: "← Projects" })
  page.once("dialog", dialog => dialog.dismiss())
  await back.click()
  await expect(editor).toHaveValue("elm")
  page.once("dialog", dialog => dialog.accept())
  await back.click()
  await expect(editor).toHaveCount(0)
  await expect(stats).toHaveText("No project open")
  await expect(page.locator("#storage dd")).toHaveText(["", "", "", "", ""])
  await expect(page.getByRole("button", { name: "Choose a folder" })).toBeEnabled()
  await context.setOffline(false)
  await page.reload()
  await expect(page.getByRole("heading", { name: "Your workspace" })).toBeVisible()
  await expect(branch).toHaveCount(0)
  expect(requests).toEqual([])
})

for (const width of [1280, 390]) {
  test(`offline download recovery after cancellation at ${width}px`, async ({ page, browser, baseURL }, info) => {
    const viewport = { width, height: 780 }
    async function startOffline(tab) {
      await tab.goto("/app/")
      await expect(tab.getByRole("button", { name: "Choose a folder" })).toBeVisible()
      await tab.context().setOffline(true)
      // Start before file selection, after the site's own seeds.webp has loaded.
      return guardLocalTraffic(tab.context(), baseURL, ["note.txt", "seed", "oak"])
    }

    await page.setViewportSize(viewport)
    const requests = await startOffline(page)
    const source = await choose(page, info, { "note.txt": "seed" })
    const editor = page.getByLabel("File content")
    const stats = page.locator("#storage [role=status]")
    await expect(editor).toHaveValue("seed")
    await fork(page, "canopy")
    await expect(stats).toHaveText("4 B used · 4 B saved")
    await editor.fill("oak")
    await expect(stats).toHaveText("7 B used · 0 B saved")

    // Cancel in Chromium before the three-byte blob can finish. Calling
    // download.cancel() after the event would race a successful save.
    const cdp = await page.context().newCDPSession(page)
    const { targetInfo: { browserContextId } } = await cdp.send("Target.getTargetInfo")
    const downloadPath = info.outputPath("export")
    await mkdir(downloadPath)
    async function download(behavior) {
      await cdp.send("Browser.setDownloadBehavior", { browserContextId, behavior, downloadPath, eventsEnabled: true })
      const pending = page.waitForEvent("download")
      await page.getByRole("button", { name: "Download file" }).click()
      const file = await pending
      expect(file.suggestedFilename()).toBe("note.txt")
      return file.failure()
    }
    expect(await download("deny")).toBe("canceled")
    expect(await readdir(downloadPath)).toEqual([])
    await expect(editor).toBeEditable()
    await expect(editor).toHaveValue("oak")
    expect(await download("allow")).toBeNull()
    await page.getByLabel("Select branch").selectOption("main")
    await expect(editor).toHaveValue("seed")
    await page.close()
    expect(requests).toEqual([])

    // Reopen the actual directories in separate clean browser contexts.
    for (const [folder, expected] of [[downloadPath, "oak"], [source, "seed"]]) {
      expect(await readFile(join(folder, "note.txt"), "utf8")).toBe(expected)
      const fresh = await browser.newPage({ baseURL, viewport })
      try {
        const reopenRequests = await startOffline(fresh)
        await openFolder(fresh, folder)
        await expect(fresh.getByLabel("File content")).toHaveValue(expected)
        expect(reopenRequests).toEqual([])
      } finally {
        await fresh.close()
      }
    }
  })
}

test("mobile search, empty folders, limits and duplicate branch recovery", async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await page.goto("/app/")
  await checkWelcome(page)
  await choose(page, info, { ".git/config": "excluded" })
  await expect(page.getByText(/No files in this project/)).toBeVisible()
  await choose(page, info, {
    "README.md": "original", "image.bin": Buffer.from([0, 1]), "large.txt": "a".repeat(1_000_001),
    "src/leaf.txt": "leaf", "empty.txt": ""
  })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("original")
  for (const [name, message] of [["image.bin", /binary data/], ["large.txt", /up to 1 MB/]]) {
    await page.getByRole("button", { name }).click()
    await expect(page.locator(".read-status")).toHaveText(message)
    await expect(editor).toBeDisabled()
    await expect(page.getByRole("button", { name: "Download file" })).toBeDisabled()
  }
  await page.getByRole("button", { name: "empty.txt" }).click()
  await expect(editor).toBeEnabled()
  await expect(editor).toHaveValue("")
  const search = page.getByLabel("Find a file")
  await search.fill("absent")
  await expect(page.getByText("No matching files.")).toBeVisible()
  await search.fill("LEAF")
  await expect(page.locator(".paths button")).toHaveCount(1)
  await page.getByRole("button", { name: "src/leaf.txt" }).click()
  await expect(editor).toHaveValue("leaf")
  await page.getByRole("button", { name: "Fork branch" }).click()
  const field = page.getByLabel("New branch name")
  for (const invalid of ["   ", " main "]) {
    await field.fill(invalid)
    await field.press("Enter")
    await expect(field).toHaveJSProperty("validationMessage", "Choose a unique branch name.")
    await expect(page.getByLabel("Select branch")).toHaveValue("main")
  }
  await field.fill(" oak ")
  await field.press("Enter")
  await expect(page.getByLabel("Select branch")).toHaveValue("oak")
  await expect(editor).toHaveValue("leaf")
  for (const id of ["#grove-space", "#workspace"]) {
    expect(await page.locator(id).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
})

test("a fork keeps the open local version when the source is replaced on disk", async ({ page, context }, info) => {
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  const root = await choose(page, info, { "README.md": "seed", "other.txt": "control" })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  const source = join(root, "README.md")
  await writeFile(source, "external change")
  await fork(page, "canopy")
  await expect(editor).toHaveValue("seed")
  await editor.fill("oak")
  await page.getByRole("button", { name: "other.txt" }).click()
  await expect(editor).toHaveValue("control")
  await page.getByLabel("Select branch").selectOption("main")
  await expect(editor).toHaveValue("control")
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download branch ZIP" }).click()
  const zip = info.outputPath("parent.zip")
  await (await pending).saveAs(zip)
  await extractBranch(zip, info.outputPath("parent"), { "README.md": "seed", "other.txt": "control" })
  await page.getByRole("button", { name: "README.md" }).click()
  await expect(editor).toHaveValue("seed")
  await page.getByLabel("Select branch").selectOption("canopy")
  await expect(editor).toHaveValue("oak")
  expect(await readFile(source, "utf8")).toBe("external change")
})

test("editing a second path preserves the parent and sibling bytes after disk replacement", async ({ page, context }, info) => {
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  const files = { "guide/README.md": "Guide\n", "api/README.md": "\uFEFFAPI\r\nKeep\n", "NOTICE": "control" }
  const root = await choose(page, info, files)
  const editor = page.getByLabel("File content")
  const branches = page.getByLabel("Select branch")
  await page.getByRole("button", { name: "guide/README.md" }).click()
  await expect(editor).toHaveValue("Guide\n")
  await fork(page, "sibling")
  await branches.selectOption("main")
  await fork(page, "draft")
  await page.getByRole("button", { name: "api/README.md" }).click()
  await expect(editor).toHaveValue("API\nKeep\n")
  await editor.fill("Draft\nKeep\n")
  const source = join(root, "api/README.md")
  await writeFile(source, "outside change")

  for (const name of ["main", "sibling", "draft"]) {
    await branches.selectOption(name)
    await expect(editor).toHaveValue(name === "draft" ? "Draft\nKeep\n" : "API\nKeep\n")
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download branch ZIP" }).click()
    const archive = info.outputPath(name + ".zip")
    await (await pending).saveAs(archive)
    await extractBranch(archive, info.outputPath(name), name === "draft"
      ? { ...files, "api/README.md": "\uFEFFDraft\r\nKeep\n" } : files)
  }
  expect(await readFile(source, "utf8")).toBe("outside change")
})

test("forking a GitHub preview needs no new read and keeps edits isolated offline", async ({ page }) => {
  const reads = []
  let online = true
  await page.route("https://api.github.com/**", route => {
    const path = new URL(route.request().url()).pathname
    if (path.includes("/git/trees/")) return route.fulfill({ json: { tree: [
      { path: "README.md", type: "blob", size: 4, sha: "readme" },
      { path: "other.txt", type: "blob", size: 5, sha: "other" }
    ] } })
    if (path.includes("/git/blobs/")) {
      reads.push(path.split("/").at(-1))
      if (!online) return route.abort("internetdisconnected")
      return route.fulfill({ json: { content: path.endsWith("/other") ? "Z3Jhc3M=" : "c2VlZA==" } })
    }
    return route.fulfill({ json: { default_branch: "trunk" } })
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").click()
  await page.getByLabel("Public GitHub repository").fill("grove/sample")
  await page.getByRole("button", { name: "Open repo" }).click()
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  online = false
  await fork(page, "canopy")
  await expect(editor).toHaveValue("seed")
  await editor.fill("oak")
  await page.getByLabel("Select branch").selectOption("trunk")
  await expect(editor).toHaveValue("seed")
  await expect(page.getByRole("button", { name: "Download branch ZIP" })).toHaveCount(0)
  expect(reads).toEqual(["readme"])
  await page.getByRole("button", { name: "other.txt" }).click()
  await expect(page.locator(".read-status")).toHaveText(/connection/)
  await page.getByRole("button", { name: "README.md" }).click()
  await page.getByLabel("Select branch").selectOption("canopy")
  await expect(editor).toHaveValue("oak")
  expect(reads).toEqual(["readme", "other"])

  // Open another path after the fork. Switching branches must reuse the
  // displayed version even if connectivity drops before the first edit.
  online = true
  await page.getByRole("button", { name: "other.txt" }).click()
  await expect(editor).toHaveValue("grass")
  online = false
  await page.getByLabel("Select branch").selectOption("trunk")
  await expect(editor).toHaveValue("grass")
  await editor.fill("root")
  await page.getByLabel("Select branch").selectOption("canopy")
  await expect(editor).toHaveValue("grass")
  expect(reads).toEqual(["readme", "other", "other"])
})

test("a slow GitHub response cannot replace a folder opened and edited in the meantime", async ({ page }, info) => {
  // The public GitHub service cannot guarantee this ordering. Hold the tree
  // until a real folder has been selected, then release it after the first edit.
  const tree = Promise.withResolvers()
  const resume = Promise.withResolvers()
  await page.route("https://api.github.com/**", async route => {
    if (route.request().url().includes("/git/trees/")) {
      tree.resolve()
      await resume.promise
      await route.fulfill({ json: { tree: [{ path: "remote.txt", type: "blob", size: 4, sha: "123" }] } })
    } else await route.fulfill({ json: { default_branch: "trunk" } })
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").click()
  await page.getByLabel("Public GitHub repository").fill("grove/sample")
  const open = page.getByRole("button", { name: "Open repo" })
  // The project picker is detached while editing. Wait for its original
  // submit to settle before checking which workspace survived.
  const button = await open.elementHandle()
  await open.click()
  await tree.promise
  try {
    await choose(page, info, { "README.md": "seed" })
    await expect(page.getByLabel("File content")).toHaveValue("seed")
    await page.getByLabel("File content").fill("my edit")
  } finally {
    resume.resolve()
  }
  await page.waitForFunction(node => !node.disabled, button)
  await expect(page.locator(".branch-bar strong")).toHaveText("orchard")
  await expect(page.getByLabel("File content")).toHaveValue("my edit")
})

test("invalid repositories stay local and failed or truncated imports recover", async ({ page }, info) => {
  const requests = []
  await page.route("https://api.github.com/**", async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    requests.push(path)
    if (path.endsWith("/missing")) return route.fulfill({ status: 404, json: {} })
    if (path.endsWith("/huge")) return route.fulfill({ json: { default_branch: "main" } })
    return route.fulfill({ json: { truncated: true, tree: [] } })
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").press("Enter")
  const repo = page.getByLabel("Public GitHub repository")
  const open = page.getByRole("button", { name: "Open repo" })
  for (const invalid of ["orchard", "org/../trees", "org/.", "https://example.org/org/trees"]) {
    await repo.fill(invalid)
    await open.click()
    await expect(page.getByText("Enter a public repo as owner/repository.")).toBeVisible()
  }
  expect(requests).toEqual([])
  await repo.fill("https://github.com/grove/missing.git")
  await open.click()
  await expect(page.getByText(/GitHub couldn’t open/)).toBeVisible()
  await expect(open).toBeEnabled()
  await repo.fill("grove/huge")
  await open.click()
  await expect(page.getByText(/This tree exceeds/)).toBeVisible()
  await expect(open).toBeEnabled()
  expect(requests).toEqual(["/repos/grove/missing", "/repos/grove/huge", "/repos/grove/huge/git/trees/main"])
  await choose(page, info, { "README.md": "restored" })
  await expect(page.getByLabel("File content")).toHaveValue("restored")
})

test("closing the tab warns about edits even after a download attempt or a branch switch", async ({ page, context }, info) => {
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  const root = await choose(page, info, { "note.txt": "seed" })
  await fork(page, "canopy")
  const editor = page.getByLabel("File content")
  const branch = page.getByLabel("Select branch")
  const hint = page.locator(".source-pane .save-status")
  await expect(editor).toHaveValue("seed")
  await editor.fill("oak")
  async function stay() {
    const warning = page.waitForEvent("dialog")
    await page.close({ runBeforeUnload: true })
    const dialog = await warning
    await dialog.dismiss()
    expect(dialog.type()).toBe("beforeunload")
  }
  await stay()
  await expect(editor).toHaveValue("oak")
  await expect(hint).toContainText("this tab")
  const pending = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).press("Enter")
  expect(await readFile(await (await pending).path(), "utf8")).toBe("oak")
  await expect(hint).toContainText("Check your downloads")
  await branch.selectOption("main")
  await expect(editor).toHaveValue("seed")
  await expect(hint).not.toContainText("Check your downloads")
  await stay()
  await branch.selectOption("canopy")
  await expect(editor).toHaveValue("oak")
  await expect(hint).toContainText("this tab")
  expect(await readFile(join(root, "note.txt"), "utf8")).toBe("seed")
  page.once("dialog", dialog => dialog.accept())
  await page.getByRole("button", { name: "← Projects" }).click()
  await context.setOffline(false)
  const dialogs = []
  page.on("dialog", dialog => { dialogs.push(dialog.type()); return dialog.accept() })
  await page.reload()
  expect(dialogs).toEqual([])
})

test("the last reverted edit clears the reload warning across forks", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto("/app/")
  await choose(page, info, { "note.txt": "seed" })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  await editor.fill("oak")
  await fork(page, "leaf")
  await expect(editor).toHaveValue("oak")
  await editor.fill("seed")
  const dialogs = []
  page.on("dialog", dialog => { dialogs.push(dialog.type()); return dialog.dismiss() })
  // Dismissing the warning stops navigation, so don't wait for a load event.
  await page.evaluate(() => location.reload())
  await expect.poll(() => dialogs).toEqual(["beforeunload"])
  await page.getByLabel("Select branch").selectOption("main")
  await expect(editor).toHaveValue("oak")
  await editor.fill("seed")
  await page.reload()
  await checkWelcome(page)
  expect(dialogs).toEqual(["beforeunload"])
})

test("the mobile meter distinguishes no project, zero bytes, edits and reverting a shared version", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto("/app/")
  const summary = page.locator("#storage summary")
  const editor = page.getByLabel("File content")
  await expect(summary).toContainText("No project open")
  await choose(page, info, { "README.md": "" })
  await expect(summary).toContainText("0 B used · 0 B saved")
  await fork(page, "seed")
  await editor.fill("oak")
  await fork(page, "tree")
  await expect(summary).toContainText("3 B used · 3 B saved")
  await editor.fill("elm")
  await expect(summary).toContainText("6 B used · 0 B saved")
  await editor.fill("oak")
  await expect(summary).toContainText("3 B used · 3 B saved")
  const workspace = page.locator("#workspace")
  await workspace.evaluate(el => el.scrollTo(0, el.scrollHeight))
  expect(await workspace.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  await expect(summary).toBeInViewport({ ratio: 1 })
  await summary.click()
  await expect(page.locator("#storage dd")).toHaveText(["6 B", "3 B", "3 B", "0 B", "3 B"])
  await expect(page.locator(".storage-note")).toBeInViewport({ ratio: 1 })
  await expect(page.locator(".storage-limit")).toContainText("can’t measure disk")
  await page.keyboard.press("Escape")
  await page.getByLabel("Select branch").selectOption("main")
  await expect(editor).toHaveValue("")
  await expect(summary).toContainText("3 B used · 3 B saved")
})

test("GitHub metadata deduplicates aliases without fetching extra blobs and missing sizes stay unavailable", async ({ page }) => {
  const reads = []
  const sha = "ce013625030ba8dba906f756967f9e9ca394464a"
  await page.route("https://api.github.com/**", route => {
    const path = new URL(route.request().url()).pathname
    if (path.includes("/git/trees/")) {
      const tree = [{ path: "README.md", type: "blob", size: 6, sha },
        { path: "copy.txt", type: "blob", size: 6, sha },
        { path: "unread.txt", type: "blob", size: path.includes("missing") ? undefined : 8, sha: "b".repeat(40) }]
      return route.fulfill({ json: { tree } })
    }
    if (path.includes("/git/blobs/")) {
      reads.push(path.split("/").at(-1))
      return route.fulfill({ json: { content: "aGVsbG8K" } })
    }
    return route.fulfill({ json: { default_branch: "main" } })
  })
  await page.goto("/app/")
  const meter = page.locator("#storage summary")
  for (const project of ["aliases", "missing"]) {
    await page.locator(".advanced summary").click()
    await page.getByLabel("Public GitHub repository").fill("grove/" + project)
    await page.getByRole("button", { name: "Open repo" }).click()
    await expect(page.getByLabel("File content")).toHaveValue("hello\n")
    if (project === "aliases") {
      await expect(meter).toContainText("14 B used · 6 B saved")
      await meter.click()
      await expect(page.locator("#storage dd")).toHaveText(["20 B", "14 B", "0 B", "14 B", "6 B"])
      await page.keyboard.press("Escape")
      page.once("dialog", dialog => dialog.accept())
      await page.getByRole("button", { name: "← Projects" }).click()
    } else {
      await expect(meter).toContainText("Usage unavailable")
      await meter.click()
      await expect(page.locator("#storage dl")).toBeHidden()
      await expect(page.locator(".storage-info")).toContainText("missing")
    }
  }
  expect(reads).toEqual([sha, sha])
})

test("a homepage left open across deployment can still open a folder without the new header", async ({ page }, info) => {
  await page.goto("/")
  // The previous shell has already run. Only the lazily imported editor will be new.
  await page.locator("#storage").evaluate(el => el.remove())
  await page.route("**/api/sessions", route => route.abort())
  await page.locator(".pitch [data-connect]").click()
  await page.locator("#use-browser").click()
  await expect(page.getByRole("heading", { name: "Your workspace" })).toBeVisible()
  await choose(page, info, { "README.md": "wood" })
  await fork(page, "second")
  await expect(page.locator(".worktree-desk > [role=status]")).toContainText("4 B used · 4 B saved")
  await expect(page.getByLabel("File content")).toHaveValue("wood")
})

test("GitHub import and blob failures offer scoped retries without losing edits", async ({ page }) => {
  let status = "network"
  let retry = 0
  await page.route("https://api.github.com/**", route => {
    const path = new URL(route.request().url()).pathname
    if (status === "network") return route.abort("internetdisconnected")
    if (status === "denied") return route.fulfill({ status: 403, json: { message: "private detail" } })
    if (status === "limited") return route.fulfill({ status: 403, headers: {
      "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(Math.ceil(Date.now() / 1000) + 600),
      "access-control-expose-headers": "x-ratelimit-remaining,x-ratelimit-reset"
    }, json: { message: "private detail" } })
    if (path.endsWith("/other")) {
      retry++
      if (retry === 1) return route.fulfill({ status: 429, headers: {
        "retry-after": "90", "access-control-expose-headers": "retry-after"
      }, json: { message: "private detail" } })
      if (retry === 2) return route.abort("connectionfailed")
      if (retry === 3) return route.fulfill({ status: 404, json: {} })
    }
    if (path.includes("/blobs/")) return route.fulfill({ json: { content: "c2VlZA==" } })
    if (path.includes("/trees/")) return route.fulfill({ json: { tree: [
      { path: "README.md", type: "blob", size: 4, sha: "readme" },
      { path: "next.txt", type: "blob", size: 4, sha: "other" }
    ] } })
    return route.fulfill({ json: { default_branch: "main" } })
  })
  await page.goto("/app/")
  await page.locator(".advanced summary").click()
  await page.getByLabel("Public GitHub repository").fill("grove/check")
  const open = page.getByRole("button", { name: "Open repo" })
  for (const [value, text] of [["network", /connection/], ["denied", /denied access/], ["limited", /request limit.*after .*\d/]]) {
    status = value
    await open.click()
    await expect(page.locator(".desk [role=status]")).toHaveText(text)
    await expect(page.locator(".desk [role=status]")).toContainText("local folder")
    await expect(page.locator(".desk")).not.toContainText("private detail")
  }
  status = "ok"
  await open.click()
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  await editor.fill("my local changes")
  await page.getByRole("button", { name: "next.txt" }).click()
  for (const text of [/request limit.*after .*\d/, /connection/, /couldn’t find this file/]) {
    await expect(page.locator(".read-status")).toHaveText(text)
    await expect(page.locator(".read-status")).toContainText("edits remain")
    await expect(page.locator(".read-status")).not.toContainText("private detail")
    await page.getByRole("button", { name: "Try again" }).click()
  }
  await expect(editor).toHaveValue("seed")
  await page.getByRole("button", { name: "README.md" }).click()
  await expect(editor).toHaveValue("my local changes")
  expect(retry).toBe(4)
})

async function extractBranch(archive, folder, expected) {
  // Inspect with a reader independent of the browser's ZIP writer.
  const names = execFileSync("python3", ["-I", "-c",
    "import json, sys, zipfile; print(json.dumps(zipfile.ZipFile(sys.argv[1]).namelist()))", archive])
  expect(JSON.parse(names).sort()).toEqual(Object.keys(expected).sort())
  execFileSync("python3", ["-I", "-m", "zipfile", "-e", archive, folder])
  for (const [name, bytes] of Object.entries(expected)) {
    expect(await readFile(join(folder, name))).toEqual(Buffer.from(bytes))
  }
}

for (const width of [1280, 390]) {
  for (const action of ["paste", "type", "delete"]) {
    test(`offline mixed line endings survive whole-line ${action} in file and ZIP at ${width}px`, async ({ page, context }, info) => {
      const original = Buffer.from("\uFEFFone\r\ntwo\nthree\r\nfour")
      const sibling = Buffer.from([0, 255, 13, 10])
      const files = { "README.md": original, "docs/asset.bin": sibling }
      await page.setViewportSize({ width, height: 844 })
      await page.goto("/app/")
      await expect(page.getByRole("button", { name: "Choose a folder" })).toBeVisible()
      await context.setOffline(true)
      const root = await choose(page, info, files)
      const editor = page.getByLabel("File content")
      await expect(editor).toHaveValue("one\ntwo\nthree\nfour")
      await fork(page, "canopy")
      await expect(editor).toHaveValue("one\ntwo\nthree\nfour")
      await editor.focus()
      await editor.evaluate((el, end) => el.setSelectionRange(8, end), action === "delete" ? 14 : 8)
      if (action === "delete") await editor.press("Backspace")
      else if (action === "paste") await page.keyboard.insertText("new\n")
      else {
        await editor.pressSequentially("new")
        await editor.press("Enter")
      }
      const expected = Buffer.from(action === "delete"
        ? "\uFEFFone\r\ntwo\nfour" : "\uFEFFone\r\ntwo\nnew\r\nthree\r\nfour")
      await expect(editor).toHaveValue(action === "delete" ? "one\ntwo\nfour" : "one\ntwo\nnew\nthree\nfour")
      async function save(label, name) {
        const pending = page.waitForEvent("download")
        await page.getByRole("button", { name: label, exact: true }).click()
        await (await pending).saveAs(info.outputPath(name))
      }
      await save("Download file", "child.md")
      await save("Download branch ZIP", "child.zip")
      await page.getByLabel("Select branch").selectOption("main")
      await expect(editor).toHaveValue("one\ntwo\nthree\nfour")
      await save("Download file", "parent.md")
      expect(await readFile(info.outputPath("parent.md"))).toEqual(original)
      for (const [path, bytes] of Object.entries(files)) expect(await readFile(join(root, path))).toEqual(bytes)
      expect.soft(await readFile(info.outputPath("child.md"))).toEqual(expected)
      await extractBranch(info.outputPath("child.zip"), info.outputPath("extracted"), { ...files, "README.md": expected })
    })
  }
}

for (const width of [1280, 390]) {
  test(`offline branch ZIP reopens as a separate project for a second edit at ${width}px`, async ({ browser, baseURL }, info) => {
    const original = {
      "guide/README.md": "\uFEFFGuide\r\nKeep\r\n", "api/README.md": "API\nKeep\n",
      "NOTICE.txt": "Untouched\r\n", ".git/config": "local only", "api/.git/HEAD": "local only"
    }
    const first = { "guide/README.md": "\uFEFFGuide one\r\nKeep\r\n", "api/README.md": "API one\nKeep\n", "NOTICE.txt": original["NOTICE.txt"] }
    const second = { ...first, "api/README.md": "API two\nKeep\n" }
    let source
    for (const [round, expected] of [["one", first], ["two", second]]) {
      const page = await browser.newPage({ baseURL, viewport: { width, height: 780 }, reducedMotion: "reduce" })
      const archive = info.outputPath(round + ".zip")
      try {
        await page.goto("/app/")
        await checkWelcome(page)
        await page.context().setOffline(true)
        const requests = await guardLocalTraffic(page.context(), baseURL, ["README.md", "NOTICE.txt", "Untouched"])
        if (round === "one") source = await choose(page, info, original)
        else await openFolder(page, info.outputPath("one"))
        await fork(page, round)
        const editor = page.getByLabel("File content")
        for (const [dir, label] of [["guide", "Guide"], ["api", "API"]]) {
          await page.getByRole("button", { name: dir + "/README.md" }).click()
          await expect(editor).toHaveValue(label + (round === "one" ? "" : " one") + "\nKeep\n")
          if (round === "one" || dir === "api") await editor.fill(label + " " + round + "\nKeep\n")
        }
        await expect(page.getByRole("button", { name: "Download file" })).toBeEnabled()
        await expect(page.locator(".branch-export")).toContainText("3 files")
        await expect(page.locator(".branch-export")).toContainText(".git")
        const pending = page.waitForEvent("download")
        await page.getByRole("button", { name: "Download branch ZIP" }).press("Enter")
        const download = await pending
        expect(download.suggestedFilename()).toMatch(/\.zip$/)
        await download.saveAs(archive)
        await expect(page.locator(".branch-export")).toContainText("Check your downloads")
        for (const id of ["#grove-space", "#workspace"]) {
          expect(await page.locator(id).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        }
        expect(requests).toEqual([])
      } finally {
        await page.close()
      }
      await extractBranch(archive, info.outputPath(round), expected)
    }
    for (const [folder, files] of [[source, original], [info.outputPath("one"), first]]) {
      for (const [name, text] of Object.entries(files)) expect(await readFile(join(folder, name), "utf8")).toBe(text)
    }
  })
}

test("branch ZIP names distinguish colliding branches and stay stable on retry", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  await choose(page, info, { "note.txt": "seed" })
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  const branches = page.getByLabel("Select branch")
  const names = ["fix/api", "fix-api", "FIX-API", "fix-api-2", "x".repeat(96)]
  for (const name of names) {
    await fork(page, name)
    await editor.fill(name)
  }
  const downloads = new Map()
  for (const name of [...names].reverse().concat("fix-api")) {
    await branches.selectOption(name)
    await expect(editor).toHaveValue(name)
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download branch ZIP" }).click()
    const file = await pending
    const filename = file.suggestedFilename()
    await expect(page.locator(".branch-export [role=status]")).toContainText(filename)
    if (downloads.has(name)) expect(filename).toBe(downloads.get(name))
    else {
      const archive = info.outputPath(filename)
      await file.saveAs(archive)
      await extractBranch(archive, info.outputPath("saved-" + downloads.size), { "note.txt": name })
    }
    downloads.set(name, filename)
    expect(await page.locator("#workspace").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  }
  expect(new Set([...downloads.values()].map(name => name.toLowerCase())).size).toBe(names.length)
  expect(downloads.get("fix/api")).toBe("banian-fix-api.zip")
  expect(downloads.get("fix-api")).toBe("banian-fix-api~2.zip")
  expect(downloads.get("FIX-API")).toBe("banian-FIX-API~3.zip")
  expect(downloads.get("fix-api-2")).toBe("banian-fix-api-2.zip")
})

test("a failed branch ZIP keeps edits and retries without exporting a partial tree", async ({ page }, info) => {
  await page.goto("/app/")
  const files = { "README.md": "seed", "asset.bin": Buffer.from([0, 255, 123]), "empty.txt": "" }
  await choose(page, info, files)
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  await editor.fill("oak")
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== "asset.bin") return read.call(this)
      File.prototype.arrayBuffer = read
      return Promise.reject(new DOMException("private detail", "NotReadableError"))
    }
  })
  const downloads = []
  page.on("download", file => downloads.push(file))
  const button = page.getByRole("button", { name: "Download branch ZIP" })
  await button.click()
  const status = page.locator(".branch-export [role=status]")
  await expect(status).toContainText("try again")
  await expect(status).not.toContainText("private detail")
  await expect(editor).toHaveValue("oak")
  expect(downloads).toEqual([])
  const pending = page.waitForEvent("download")
  await button.click()
  const zip = info.outputPath("retry.zip")
  await (await pending).saveAs(zip)
  await expect(status).toContainText("Check your downloads")
  await extractBranch(zip, info.outputPath("retry"), { ...files, "README.md": "oak" })
  expect(downloads).toHaveLength(1)
})

test("canceling a ZIP preserves both exit warnings and the latest draft for retry", async ({ page, context }, info) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto("/app/")
  await checkWelcome(page)
  await context.setOffline(true)
  const files = { "README.md": "seed", "other.bin": Buffer.from([0, 255]) }
  const source = await choose(page, info, files)
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("seed")
  await fork(page, "canopy")
  await editor.fill("draft")

  const cdp = await context.newCDPSession(page)
  const { targetInfo: { browserContextId } } = await cdp.send("Target.getTargetInfo")
  const downloadPath = info.outputPath("downloads")
  await mkdir(downloadPath)
  async function save(behavior) {
    await cdp.send("Browser.setDownloadBehavior", { browserContextId, behavior, downloadPath, eventsEnabled: true })
    const pending = page.waitForEvent("download")
    await page.getByRole("button", { name: "Download branch ZIP" }).click()
    const download = await pending
    expect(download.suggestedFilename()).toBe("banian-canopy.zip")
    return download.failure()
  }
  expect(await save("deny")).toBe("canceled")
  expect(await readdir(downloadPath)).toEqual([])
  await expect(page.locator(".branch-export [role=status]")).toContainText("Check your downloads")
  const dialogs = []
  page.on("dialog", dialog => { dialogs.push(dialog.type()); return dialog.dismiss() })
  await page.getByRole("button", { name: "← Projects" }).click()
  expect(dialogs).toEqual(["confirm"])
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => dialogs).toEqual(["confirm", "beforeunload"])
  await expect(editor).toHaveValue("draft")
  await editor.fill("revised draft")
  expect(await save("allow")).toBeNull()
  expect(await readdir(downloadPath)).toEqual(["banian-canopy.zip"])
  await extractBranch(join(downloadPath, "banian-canopy.zip"), info.outputPath("retry"), {
    ...files, "README.md": "revised draft"
  })
  await page.getByLabel("Select branch").selectOption("main")
  await expect(editor).toHaveValue("seed")
  expect(await readFile(join(source, "README.md"), "utf8")).toBe("seed")
})

test("ZIP counts edited bytes at the 128 MiB limit and still offers a file one byte over", async ({ page }, info) => {
  test.slow()
  const root = info.outputPath("project")
  await mkdir(root)
  await writeFile(join(root, "README.md"), "seed")
  await writeFile(join(root, "asset.bin"), "")
  // A sparse file keeps fixture creation cheap. The last four bytes are a single UTF-8 character.
  await truncate(join(root, "asset.bin"), 128 * 1024 * 1024 - 4)
  await page.goto("/app/")
  await checkWelcome(page)
  await page.context().setOffline(true)
  await openFolder(page, root)
  const editor = page.getByLabel("File content")
  const zip = page.getByRole("button", { name: "Download branch ZIP" })
  const downloads = []
  page.on("download", file => downloads.push(file.suggestedFilename()))
  await expect(editor).toHaveValue("seed")
  await editor.fill("🌱!")
  await zip.click()
  await expect(page.locator(".branch-export [role=status]")).toContainText("exceeds the 128 MiB")
  await expect(editor).toHaveValue("🌱!")
  expect(downloads).toEqual([])
  const fallback = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).click()
  expect(await readFile(await (await fallback).path(), "utf8")).toBe("🌱!")

  await editor.fill("🌱")
  const pending = page.waitForEvent("download")
  await zip.click()
  const archive = await (await pending).path()
  expect(downloads).toEqual(["README.md", "banian-main.zip"])
  execFileSync("python3", ["-I", "-c", `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert sorted(archive.namelist()) == ["README.md", "asset.bin"]
    assert archive.read("README.md") == "🌱".encode()
    assert archive.getinfo("asset.bin").file_size == 128 * 1024 * 1024 - 4
    with archive.open("asset.bin") as stream:
        while chunk := stream.read(1024 * 1024):
            assert chunk == bytes(len(chunk))
`, archive])
  expect(await readFile(join(root, "README.md"), "utf8")).toBe("seed")
})

test("local read recovery separates permission failures, binary data and UTF-8", async ({ page }, info) => {
  await page.goto("/app/")
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer
    let once = true
    File.prototype.arrayBuffer = function () {
      if (once && this.name === "README.md") {
        once = false
        return Promise.reject(new DOMException("private details", "NotReadableError"))
      }
      return read.call(this)
    }
  })
  await choose(page, info, { "README.md": "ok", "invalid.txt": Buffer.from([255]), "valid.txt": "�" })
  await expect(page.locator(".read-status")).toHaveText(/local file.*readable/)
  await expect(page.locator(".read-status")).not.toContainText("private details")
  await page.getByRole("button", { name: "Try again" }).click()
  const editor = page.getByLabel("File content")
  await expect(editor).toHaveValue("ok")
  await editor.fill("retained")
  await page.getByRole("button", { name: "invalid.txt" }).click()
  await expect(page.locator(".read-status")).toHaveText(/isn’t valid UTF-8/)
  await expect(page.getByRole("button", { name: "Try again" })).toBeHidden()
  await page.getByRole("button", { name: "valid.txt", exact: true }).click()
  await expect(editor).toHaveValue("�")
  await page.getByRole("button", { name: "README.md" }).click()
  await expect(editor).toHaveValue("retained")
})

test("an edit that grows past the preview limit survives switching branches offline", async ({ page, context }, info) => {
  await page.goto("/app/")
  await expect(page.getByRole("button", { name: "Choose a folder" })).toBeVisible()
  await context.setOffline(true)
  const original = ("a".repeat(999) + "\n").repeat(1000).slice(3)
  const root = await choose(page, info, { "note.txt": original })
  const editor = page.getByLabel("File content")
  const branch = page.getByLabel("Select branch")
  await expect(editor).toBeEditable()
  await fork(page, "canopy")
  await expect(editor).toBeEditable()
  // One more character takes the branch from 999,997 to 1,000,001 UTF-8 bytes.
  await editor.press("ControlOrMeta+a")
  await editor.press("ArrowLeft")
  await page.keyboard.insertText("🌱")
  await branch.selectOption("main")
  await expect(editor).toBeEditable()
  expect(await editor.inputValue()).toBe(original)
  await branch.selectOption("canopy")
  await expect(editor).toBeEditable()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download file" }).click()
  const saved = info.outputPath("saved.txt")
  await (await download).saveAs(saved)
  await page.close()
  expect((await readFile(saved)).equals(Buffer.from("🌱" + original)), "saved branch bytes").toBe(true)
  expect((await readFile(join(root, "note.txt"))).equals(Buffer.from(original)), "original bytes").toBe(true)
})
