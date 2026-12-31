import { github, githubFiles, WorkspaceError } from "./github.mjs"
import { Storage } from "./storage.mjs"
import { button, disclosure, el, empty, fileRow, input, selector, setFileEdited, storageMeter, validation } from "./controls.mjs"

// A textarea exposes LF even when the file uses CRLF or CR. Keep the original
// separators outside the editor so editing a word doesn't rewrite other lines.
export function textVersion(bytes) {
  const decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
  const bom = decoded.startsWith("\uFEFF") ? "\uFEFF" : ""
  const text = decoded.slice(bom.length)
  const first = text.match(/\r\n?|\n/)?.[0] ?? "\n"
  const displayed = text.replace(/\r\n?/g, "\n")
  // Only mixed files need a separator per line. Retain the original convention
  // even when the user clears all text and starts typing again.
  const mixed = text.includes("\r") && /[\r\n]/.test(text.replaceAll(first, ""))
  let previous = displayed
  const initial = mixed ? text.match(/\r\n?|\n/g) : null
  let endings = initial
  // The textarea handles the text history. Keep only the separator changes
  // it cannot represent, scoped to this open file, never one copy per key.
  const undo = [], redo = []
  let prior
  function replace(line, remove, insert) {
    const removed = endings.slice(line, line + remove)
    if (remove || insert.length) endings = endings.slice(0, line).concat(insert, endings.slice(line + remove))
    return { line, remove: insert.length, insert: removed }
  }

  function replay(from, to, count, reset) {
    // A browser can group several line removals into a single undo event.
    // Confirm the whole group before changing any separator.
    let size = endings.length
    let i = from.length
    // Only reverting manually can change styles without changing line count.
    if (reset && i && from[i - 1].remove === from[i - 1].insert.length) i--
    while (size !== count && i) {
      const change = from[--i]
      size += change.insert.length - change.remove
    }
    if (size !== count) return false
    while (from.length > i) {
      const { line, remove, insert } = from.pop()
      to.push(replace(line, remove, insert))
    }
    return true
  }

  return {
    text: displayed,
    edit(value, caret = 0, inputType) {
      let raw = value
      if (endings) {
        const count = value.match(/\n/g)?.length ?? 0
        const delta = count - endings.length
        // Without InputEvent metadata only infer an immediate exact reversal.
        const backward = inputType === "historyUndo" || (!inputType && value === prior)
        const restored = backward ? replay(undo, redo, count, previous === displayed)
          : inputType === "historyRedo" && replay(redo, undo, count, value === displayed)
        if (!restored) redo.length = 0
        if (!restored && value === displayed) {
          // A manual revert must also restore the original separator styles.
          let start = 0, end = count
          while (start < end && initial[start] === endings[start]) start++
          while (end > start && end - delta > start && initial[end - 1] === endings[end - 1 - delta]) end--
          // Even an empty change marks which return to the original is undone.
          undo.push(replace(start, end - start - delta, initial.slice(start, end)))
        } else if (!restored && delta) {
          // Stop at the post-edit caret. A matching LF before it may belong
          // to the preceding line, even when the entire suffix looks identical.
          let line = endings.length
          for (let i = previous.length - 1, j = value.length - 1; i >= 0 && j >= caret && previous[i] === value[j]; i--, j--) {
            if (previous[i] === "\n") line--
          }
          undo.push(delta < 0 ? replace(line + delta, -delta, []) : replace(line, 0, Array(delta).fill(first)))
        }
        prior = !inputType && delta ? previous : undefined
        let index = 0
        raw = value.replace(/\n/g, (_, offset) => {
          const ending = endings[index++]
          // Adjacent CR and LF would otherwise reopen as a single line break.
          return ending === "\n" && value[offset - 1] === "\n" && endings[index - 2] === "\r" ? "\r\n" : ending
        })
        previous = value
      } else if (first !== "\n") {
        raw = value.replaceAll("\n", first)
      }
      return new Blob([bom, raw], { type: "text/plain" })
    }
  }
}

// A local browser workspace. File handles, edits and branches live only in this tab.
// WorkOS identity is never sent to GitHub or exchanged for a Cloud permission.
export function mount(root, branchExport) {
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
    el("p", "Banian requests the file list and selected files directly from GitHub."),
    el("p", "For offline Git review and commits, run this from a Banian checkout with your project path."),
    el("code", "python3 -I local_review/server.py --repo /path/to/project --open"))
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
      workspace(name, branch, githubFiles(name, data.tree), true)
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
      if (dir.toLowerCase() === ".git" || parts.some(part => part.toLowerCase() === ".git")) continue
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
    // File.size can synchronously consult the filesystem. Count large local
    // folders in short tasks, but always register a path before reading or
    // editing it so replacements and content matches see every owner.
    const batchSize = 64
    let counted = !git && files.size > batchSize ? new Set() : null
    if (!counted) storage.add(branch, files)
    function countPath(path) {
      if (!counted || counted.has(path)) return
      for (const [name, copy] of copies) storage.add(name, [copy.get(path)])
      counted.add(path)
    }
    async function countFolder() {
      let remaining = 0, deadline
      for (const path of files.keys()) {
        if (!remaining || performance.now() >= deadline) {
          await new Promise(resolve => setTimeout(resolve, 0))
          if (!desk.isConnected) return
          remaining = batchSize
          deadline = performance.now() + 5
        }
        countPath(path)
        remaining--
      }
      counted = null
      usage()
    }
    const list = el("div", "", "paths")
    const rows = el("div")
    const resultStatus = el("div")
    resultStatus.setAttribute("role", "status")
    list.append(rows, resultStatus)
    const search = input("Find a file", { type: "search" })
    const side = el("div", "", "tree-pane")
    side.append(search, list)
    const pane = el("div", "", "source-pane")
    const heading = el("div", "", "file-heading")
    const title = el("strong", "Select a file")
    title.id = "file-path"
    const branchLabel = el("span")
    branchLabel.id = "file-branch"
    heading.append(title, branchLabel)
    const editor = el("textarea", null, "g-input")
    editor.spellcheck = false
    editor.setAttribute("aria-label", "File content")
    editor.disabled = true
    // An edit or branch switch must not strand other branches if the source
    // changes on disk or goes offline. Share the loaded bytes by file identity.
    const snapshots = new WeakMap()
    let preview, version, current, pendingFile, reading = 0
    function pinPreview() {
      if (preview) snapshots.set(preview.file, preview.bytes)
    }
    const archive = git ? null : branchExport?.(files.size, () => {
      // Export the displayed version, including pinned fork bytes. Never
      // re-encode a file from the textarea or fetch a GitHub tree.
      const displayed = preview
      return {
        branch, branches: copies.keys(), files: copies.get(branch),
        read: file => displayed?.file === file ? displayed.bytes : snapshots.get(file) ?? file.arrayBuffer()
      }
    }, branchLabel.id)
    // Keep the original bytes and displayed text only for changed paths. A fork inherits any
    // edits, but reverting one branch must not clear another branch's warning.
    const originals = new Map([[branch, new Map()]])
    let original
    const saveStatus = el("span", "", "save-status")
    saveStatus.id = "file-guidance"
    saveStatus.setAttribute("role", "status")
    const saveHint = "Edits stay in this tab. Download this file to keep a copy."
    function warnBeforeLeaving(event) {
      event.preventDefault()
      event.returnValue = true
    }
    const readStatus = el("p", "", "read-status")
    readStatus.id = "file-read-status"
    readStatus.setAttribute("role", "status")
    const retry = button("Try again", event => readFile(current, event), "", { mark: "retry" })
    retry.setAttribute("aria-describedby", [title.id, branchLabel.id, readStatus.id].join(" "))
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
      copies.set(newName, new Map(copies.get(branch)))
      originals.set(newName, new Map(originals.get(branch)))
      // The pending paths will pick up this fork when their turn arrives.
      const copy = copies.get(newName)
      storage.add(newName, counted ? Array.from(counted, path => copy.get(path)) : copy)
      branch = newName
      field.value = ""
      fork.hidden = true
      refresh()
      branches.focus()
    }
    function usage() {
      if (desk.isConnected) showStorage(copies.size, counted ? null : storage.totals(), !!counted)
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
      const file = preview ? new Blob([preview.bytes], { type: "text/plain" }) : copies.get(branch).get(current)
      link.href = URL.createObjectURL(file)
      link.download = current.split("/").pop()
      link.click()
      // The browser doesn't tell us whether the user kept the download.
      saveStatus.textContent = "Check your downloads. If the file is missing, try again."
      setTimeout(() => URL.revokeObjectURL(link.href), 3000)
    })
    for (const control of [editor, download]) {
      control.setAttribute("aria-describedby", [title.id, branchLabel.id, saveStatus.id].join(" "))
    }
    download.disabled = true
    const downloadBar = el("div", "", "download-bar")
    downloadBar.append(saveStatus, download)
    function focusPath() {
      const target = rows.querySelector("[aria-current]") ?? search
      target.focus()
    }
    editor.onkeydown = event => {
      if (event.key !== "Escape" || event.isComposing) return
      event.preventDefault()
      focusPath()
    }
    async function readFile(path, event) {
      // Leave pointer focus alone, especially when opening the mobile keyboard would cover the file.
      const trigger = event?.detail === 0 ? event.currentTarget : null
      if (event?.currentTarget === retry && retry.hasAttribute("aria-disabled")) return
      pendingFile?.abort()
      preview = version = null
      const request = pendingFile = new AbortController()
      const index = ++reading
      retry.hidden = event?.currentTarget !== retry
      if (!retry.hidden) retry.setAttribute("aria-disabled", "true")
      saveStatus.textContent = ""
      readStatus.textContent = ""
      current = path
      for (const row of list.querySelectorAll("button")) {
        if (row.title === path) row.setAttribute("aria-current", "true")
        else row.removeAttribute("aria-current")
      }
      countPath(path)
      const file = copies.get(branch).get(path)
      editor.disabled = download.disabled = true
      title.textContent = path
      editor.value = ""
      function finish(retryable = false) {
        // A slow read must not pull the user back from another control.
        const stillFocused = trigger && document.activeElement === trigger
        retry.hidden = !retryable
        retry.removeAttribute("aria-disabled")
        if (!stillFocused) return
        if (retryable) retry.focus()
        else if (!editor.disabled) {
          // Native textarea focus can reveal just the caret on a short screen.
          editor.focus({ preventScroll: true })
          editor.scrollIntoView({ block: "nearest" })
        } else if (trigger === retry) focusPath()
      }
      function issue(message, retryable = false) {
        if (index !== reading) return
        readStatus.textContent = message
        finish(retryable)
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
        version = textVersion(bytes)
        const text = version.text
        if (text.includes("\x00")) return issue("This file contains binary data. Select a UTF-8 text file.")
        file.remember?.(bytes)
        readStatus.textContent = ""
        editor.value = text
        if (!edits.has(file)) preview = { file, bytes }
        const changed = originals.get(branch)
        original = changed.get(path) ?? { text, bytes }
        if (changed.has(path)) saveStatus.textContent = saveHint
        editor.disabled = download.disabled = false
        finish()
      } catch {
        issue("This file isn’t valid UTF-8. Select a UTF-8 text file.")
      }
    }
    editor.oninput = event => {
      archive?.reset()
      pinPreview()
      preview = null
      const changed = originals.get(branch)
      const wasEdited = changed.has(current)
      const reverted = editor.value === original.text
      if (reverted) {
        // A branch switch may have reopened an edit with fewer separators.
        if (version.text !== original.text) version = textVersion(original.bytes)
        saveStatus.textContent = ""
        if (changed.delete(current) && ![...originals.values()].some(paths => paths.size)) {
          window.removeEventListener("beforeunload", warnBeforeLeaving)
        }
      } else {
        if (!wasEdited) {
          changed.set(current, original)
          window.addEventListener("beforeunload", warnBeforeLeaving)
        }
        if (saveStatus.textContent !== saveHint) saveStatus.textContent = saveHint
      }
      if (wasEdited !== changed.has(current)) {
        const row = list.querySelector("[aria-current]")
        if (row) setFileEdited(row, !reverted)
      }
      const files = copies.get(branch)
      const next = version.edit(editor.value, editor.selectionEnd, event.inputType)
      edits.add(next)
      storage.replace(branch, files.get(current), next)
      files.set(current, next)
      void identify(next)
    }
    function paths() {
      const query = search.value.toLowerCase()
      let count = 0
      rows.replaceChildren()
      for (const path of copies.get(branch).keys()) {
        if (!path.toLowerCase().includes(query)) continue
        if (++count > 250) break
        const item = fileRow(path, event => readFile(path, event), originals.get(branch).has(path))
        if (path === current) item.setAttribute("aria-current", "true")
        rows.append(item)
      }
      const message = !count ? "No matching files." : count > 250 ? "Search to narrow these results." : ""
      if (message !== resultStatus.textContent) resultStatus.replaceChildren(message ? empty(message) : "")
    }
    function refresh() {
      archive?.reset()
      branches.replaceChildren(...Array.from(copies.keys(), value => new Option(value, value)))
      branches.value = branch
      branchLabel.textContent = "Branch " + branch
      usage()
      paths()
      if (current) {
        pinPreview()
        readFile(current)
      }
    }
    search.oninput = paths
    branches.onchange = () => { branch = branches.value; refresh() }
    bar.append(button("← Projects", () => {
      if (reading && !confirm("Close this workspace? Branches and edits in this tab will be discarded.")) return
      archive?.reset()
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
    pane.append(heading, readStatus, retry, editor, downloadBar)
    if (archive) bar.append(archive.bar)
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
    if (counted) void countFolder()
  }
}
