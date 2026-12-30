import { github, WorkspaceError } from "./github.mjs"
import { Storage } from "./storage.mjs"
import { button, disclosure, el, empty, fileRow, input, selector, storageMeter, validation } from "./controls.mjs"

// A local browser workspace. File handles, edits and branches live only in this tab.
// WorkOS identity is never sent to GitHub or exchanged for a Cloud permission.
export function mount(root) {
  const home = el("div", "", "desk")
  const welcome = el("h2", "Your workspace")
  const local = el("input")
  local.type = "file"
  local.multiple = true
  local.setAttribute("webkitdirectory", "")
  local.hidden = true
  const form = el("form")
  const repo = input("Public GitHub repository", { placeholder: "owner/repository", required: true })
  const open = button("Open repo", null, "", { type: "submit" })
  form.append(repo, open)
  const notice = el("p")
  notice.setAttribute("role", "status")
  const advanced = disclosure("Advanced")
  advanced.classList.add("advanced")
  const githubLabel = el("label", "Public GitHub repository")
  repo.id = githubLabel.htmlFor = "github-repo"
  advanced.append(githubLabel, form,
    el("p", "Banian requests the file list and selected files directly from GitHub."))
  const choose = button("Choose a folder", () => local.click(), "choose-folder", { variant: "primary" })
  home.append(welcome, choose, local, advanced, notice)
  root.replaceChildren(home)

  const meter = document.querySelector("#storage")
  // An already-open page can lazy-load a newer editor after deployment.
  const status = meter?.querySelector('[role="status"]') ?? el("p")
  const showStorage = storageMeter(meter, status)

  let pendingRepo
  repo.oninput = () => {
    pendingRepo?.abort()
    validation(repo, "", notice)
  }
  form.onsubmit = async event => {
    event.preventDefault()
    if (open.disabled) return
    const name = repo.value.trim().replace(/^https:\/\/github\.com\//, "").replace(/\/$/, "").replace(/\.git$/, "")
    if (!/^[\w.-]+\/[\w.-]+$/.test(name) || name.split("/").some(s => /^\.{1,2}$/.test(s))) {
      validation(repo, "Enter a public repo as owner/repository.", notice)
      repo.focus()
      return
    }
    notice.textContent = "Reading the file tree…"
    open.disabled = true
    open.setAttribute("aria-busy", "true")
    const request = new AbortController()
    pendingRepo = request
    try {
      const info = await github(name, request.signal)
      const branch = info?.default_branch
      if (!branch || typeof branch !== "string") throw new WorkspaceError("GitHub didn’t return a default branch. Check the repository or choose a local folder.")
      const data = await github(name + "/git/trees/" + encodeURIComponent(branch) + "?recursive=1", request.signal)
      if (request.signal.aborted) return
      if (data?.truncated) throw new WorkspaceError("This tree exceeds GitHub’s limit. Choose its local folder instead.")
      if (!Array.isArray(data?.tree)) throw new WorkspaceError("GitHub didn’t return a file list. Retry the import or choose a local folder.")
      const files = new Map()
      for (const entry of data.tree) {
        if (entry.type !== "blob") continue
        files.set(entry.path, {
          size: entry.size, sha: entry.sha,
          async arrayBuffer(signal) {
            const blob = await github(name + "/git/blobs/" + encodeURIComponent(entry.sha), signal, true)
            if (typeof blob?.content !== "string" || (blob.encoding && blob.encoding !== "base64")) {
              throw new WorkspaceError("GitHub didn’t return the file bytes. Try again. Your edits remain in this tab.")
            }
            return Uint8Array.from(atob(blob.content), c => c.charCodeAt(0)).buffer
          }
        })
      }
      workspace(name, branch, files, true)
    } catch (error) {
      if (!request.signal.aborted) notice.textContent = error instanceof WorkspaceError ? error.message :
        "Banian couldn’t read the repository details. Retry the import or choose a local folder."
    } finally {
      pendingRepo = null
      open.disabled = false
      open.removeAttribute("aria-busy")
    }
  }
  local.onchange = () => {
    const files = new Map()
    let name
    for (const file of local.files) {
      const [dir, ...parts] = file.webkitRelativePath.split("/")
      if (parts.includes(".git")) continue
      name = dir
      files.set(parts.join("/"), file)
    }
    // A later folder selection owns the editor, even if GitHub is still loading.
    pendingRepo?.abort()
    validation(repo, "", notice)
    workspace(name, "main", files)
    local.value = ""
  }

  function workspace(name, branch, files, git = false) {
    if (!files.size) {
      notice.textContent = git ? "This repository has no files to open. Try another repository or choose a folder." :
        "No files in this project. Choose a folder with files outside .git."
      return
    }
    notice.textContent = ""
    const copies = new Map([[branch, files]])
    const edits = new WeakSet()
    const desk = el("div", "", "worktree-desk")
    const bar = el("div", "", "branch-bar")
    const branches = selector("Select branch")
    const storage = new Storage()
    storage.add(branch, files)
    const list = el("div", "", "paths")
    const search = input("Find a file", { type: "search" })
    const side = el("div", "", "tree-pane")
    side.append(search, list)
    const pane = el("div", "", "source-pane")
    const title = el("strong", "Select a file")
    const editor = el("textarea", null, "g-input")
    editor.spellcheck = false
    editor.setAttribute("aria-label", "File content")
    editor.disabled = true
    // Pin only the source being previewed at fork time. Other files stay lazy
    // and all branches sharing this version reuse the same bytes.
    const snapshots = new WeakMap()
    let preview, current, pendingFile, reading = 0
    // Keep the starting text only for changed paths. A fork inherits any
    // edits, but reverting one branch must not clear another branch's warning.
    const originals = new Map([[branch, new Map()]])
    let originalText
    const saveStatus = el("span", "", "save-status")
    saveStatus.setAttribute("role", "status")
    const saveHint = "Edits stay in this tab. Download this file to keep a copy."
    function warnBeforeLeaving(event) {
      event.preventDefault()
      event.returnValue = true
    }
    const readStatus = el("p", "", "read-status")
    readStatus.setAttribute("role", "status")
    const retry = button("Try again", () => readFile(current), "", { mark: "retry" })
    retry.hidden = true
    const fork = el("form")
    const field = input("New branch name", { required: true })
    field.maxLength = 96
    fork.append(field, button("Create branch", null, "", { type: "submit" }))
    fork.hidden = true
    field.oninput = () => field.setCustomValidity("")
    fork.onsubmit = event => {
      event.preventDefault()
      const newName = field.value.trim()
      if (!newName || copies.has(newName)) {
        field.setCustomValidity("Choose a unique branch name.")
        field.reportValidity()
        return
      }
      if (preview) snapshots.set(preview.file, preview.bytes)
      copies.set(newName, new Map(copies.get(branch)))
      originals.set(newName, new Map(originals.get(branch)))
      storage.add(newName, copies.get(newName))
      branch = newName
      field.value = ""
      fork.hidden = true
      refresh()
      branches.focus()
    }
    function usage() {
      if (desk.isConnected) showStorage(copies.size, storage.totals())
    }
    async function identify(file, bytes) {
      try {
        await storage.identify(file, bytes ?? await file.arrayBuffer(), git)
      } catch {
        // If hashing is unavailable, keep separate source identities.
      }
      usage()
    }
    const download = button("Download file", () => {
      const link = el("a")
      link.href = URL.createObjectURL(new Blob([editor.value], { type: "text/plain" }))
      link.download = current.split("/").pop()
      link.click()
      // The browser doesn't tell us whether the user kept the download.
      saveStatus.textContent = "Check your downloads. If the file is missing, try again."
      setTimeout(() => URL.revokeObjectURL(link.href), 3000)
    })
    download.disabled = true
    const downloadBar = el("div", "", "download-bar")
    downloadBar.append(saveStatus, download)
    async function readFile(path) {
      pendingFile?.abort()
      preview = null
      const request = pendingFile = new AbortController()
      const index = ++reading
      retry.hidden = true
      saveStatus.textContent = ""
      readStatus.textContent = ""
      current = path
      for (const row of list.querySelectorAll("button")) {
        if (row.title === path) row.setAttribute("aria-current", "true")
        else row.removeAttribute("aria-current")
      }
      const file = copies.get(branch).get(path)
      editor.disabled = download.disabled = true
      title.textContent = path
      editor.value = ""
      function issue(message, retryable = false) {
        if (index !== reading) return
        readStatus.textContent = message
        retry.hidden = !retryable
      }
      const large = "Preview supports files up to 1 MB. Select a smaller file."
      // Limit imported previews, never a version the user already edited in this tab.
      const limit = edits.has(file) ? Infinity : 1_000_000
      if (file.size > limit) return issue(large)
      readStatus.textContent = "Opening file…"
      let bytes
      try {
        bytes = snapshots.get(file) ?? await file.arrayBuffer(request.signal)
      } catch (error) {
        const message = error instanceof WorkspaceError ? error.message : git
          ? "Banian couldn’t read the file data. Try again. Your edits remain in this tab."
          : "Banian couldn’t read this local file. Check that it’s still available and readable, then try again. Your edits remain in this tab."
        return issue(message, true)
      }
      if (index !== reading) return
      if (bytes.byteLength > limit) return issue(large)
      if (!git) void identify(file, bytes)
      try {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes)
        if (text.includes("\x00")) return issue("This file contains binary data. Select a UTF-8 text file.")
        readStatus.textContent = ""
        editor.value = text
        if (!edits.has(file)) preview = { file, bytes }
        const changed = originals.get(branch)
        originalText = changed.get(path) ?? editor.value
        if (changed.has(path)) saveStatus.textContent = saveHint
        editor.disabled = download.disabled = false
      } catch {
        issue("This file isn’t valid UTF-8. Select a UTF-8 text file.")
      }
    }
    editor.oninput = () => {
      preview = null
      const changed = originals.get(branch)
      const reverted = editor.value === originalText
      if (reverted) {
        saveStatus.textContent = ""
        if (changed.delete(current) && ![...originals.values()].some(paths => paths.size)) {
          window.removeEventListener("beforeunload", warnBeforeLeaving)
        }
      } else {
        if (!changed.has(current)) {
          changed.set(current, originalText)
          window.addEventListener("beforeunload", warnBeforeLeaving)
        }
        if (saveStatus.textContent !== saveHint) saveStatus.textContent = saveHint
      }
      const files = copies.get(branch)
      const next = new Blob([editor.value])
      edits.add(next)
      storage.replace(branch, files.get(current), next)
      files.set(current, next)
      void identify(next)
    }
    function paths() {
      const query = search.value.toLowerCase()
      let count = 0
      list.replaceChildren()
      for (const path of copies.get(branch).keys()) {
        if (!path.toLowerCase().includes(query)) continue
        if (++count > 250) {
          list.append(empty("Search to narrow these results."))
          break
        }
        const item = fileRow(path, () => readFile(path))
        if (path === current) item.setAttribute("aria-current", "true")
        list.append(item)
      }
      if (!count) list.append(empty("No matching files."))
    }
    function refresh() {
      branches.replaceChildren(...Array.from(copies.keys(), value => new Option(value, value)))
      branches.value = branch
      usage()
      paths()
      if (current) readFile(current)
    }
    search.oninput = paths
    branches.onchange = () => { branch = branches.value; refresh() }
    bar.append(button("← Projects", () => {
      if (reading && !confirm("Close this workspace? Branches and edits in this tab will be discarded.")) return
      window.removeEventListener("beforeunload", warnBeforeLeaving)
      pendingFile?.abort()
      reading++
      showStorage(0, null)
      advanced.open = false
      root.replaceChildren(home)
      choose.focus()
    }), el("strong", name), branches, button("Fork branch", () => {
      fork.hidden = !fork.hidden
      if (!fork.hidden) field.focus()
    }))
    pane.append(title, readStatus, retry, editor, downloadBar)
    desk.append(bar, fork)
    if (!meter) {
      status.setAttribute("role", "status")
      status.style.gridColumn = "1 / -1"
      desk.append(status)
    }
    desk.append(side, pane)
    root.replaceChildren(desk)
    refresh()
    branches.focus()
    readFile([...files.keys()].find(n => /^readme\.md$/i.test(n)) || files.keys().next().value)
  }
}
