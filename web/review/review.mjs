// Same interface in a local browser and an embedded Mac view. Repository data
// stays with the local engine. Only the launch capability lives in this tab.
(() => {
  "use strict"
  const $ = id => document.getElementById(id)
  const bridge = window.webkit?.messageHandlers?.review
  const client = bridge ? "mac" : "web"
  const defaultCheck = $("command").defaultValue
  const sessionKey = "banian.local-review"
  let token = location.hash.slice(1)
  if (!bridge) {
    try {
      if (token) sessionStorage.setItem(sessionKey, token)
      else token = sessionStorage.getItem(sessionKey)
    } catch { /* With storage disabled the launch link works for this visit. */ }
    if (location.hash) history.replaceState(null, "", location.pathname)
  }

  class ReviewError extends Error {}
  async function request(action, fields = {}) {
    const payload = { client, action, ...fields }
    if (action !== "state") payload.revision = state.revision
    let data
    if (bridge) {
      data = await bridge.postMessage(payload)
    } else {
      if (!token || location.hostname !== "127.0.0.1") {
        throw new ReviewError("Open the current local link printed by Banian.")
      }
      const response = await fetch("/api", {
        method: "POST", mode: "same-origin", redirect: "error", credentials: "omit", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Banian-Token": token },
        body: JSON.stringify(payload)
      })
      data = await response.json()
      if (!response.ok && !data?.error) throw new Error()
    }
    if (data?.error) throw new ReviewError(data.error)
    if (action === "read") {
      if (data?.path !== fields.path || typeof data.text !== "string" || !data.blob) throw new Error()
    } else if (!data?.revision || !data.tree || typeof data.diff !== "string") throw new Error()
    return data
  }

  let state, file, busy = false, running = null, syncNeeded = false
  const dirtyFile = () => Boolean(file && $("source").value !== file.text)
  const dirtyIssue = () => Boolean(state && $("issue").value.trim() !== state.issue)
  const command = () => $("command").value.trim()
  const matches = (check, version) => check?.tree === version.tree && check.revision === version.revision
  const count = n => n + (n === 1 ? " changed file" : " changed files")
  const short = id => id.slice(0, 10)
  function node(tag, text, className) {
    const el = document.createElement(tag)
    if (text !== undefined) el.textContent = text
    if (className) el.className = className
    return el
  }
  function describe(el, entries) {
    el.replaceChildren()
    for (const [term, value] of entries) el.append(node("dt", term), node("dd", value))
    return el
  }
  function status(id, text, style = "") {
    $(id).textContent = text
    $(id).className = style
  }
  function alertUser(text) {
    $("alert").textContent = text
    $("alert").hidden = !text
  }
  function report(error) {
    status("activity", "")
    alertUser(error instanceof ReviewError ? error.message :
      "Couldn’t confirm the operation. Check the local helper and reload the workspace before retrying. Your input is still here.")
  }

  // A skip link must not replace the launch capability on the next reload.
  document.querySelector(".skip").onclick = event => {
    event.preventDefault()
    $("workspace").focus()
  }
  const tabs = Array.from(document.querySelectorAll("[role=tab]"))
  function show(id) {
    for (const tab of tabs) {
      const target = tab.getAttribute("aria-controls")
      const active = id === target
      $(target).hidden = !active
      tab.setAttribute("aria-selected", String(active))
      tab.tabIndex = active ? 0 : -1
    }
    $(id + "Tab").focus()
  }
  tabs.forEach((tab, index) => {
    tab.onclick = () => show(tab.getAttribute("aria-controls"))
    tab.onkeydown = event => {
      const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key]
      if (target === undefined) return
      event.preventDefault()
      tabs[(target + tabs.length) % tabs.length].click()
    }
  })
  for (const button of document.querySelectorAll("[data-go]")) button.onclick = () => show(button.dataset.go)

  function paths() {
    if (!state) return
    const query = $("search").value.toLowerCase()
    const found = state.paths.filter(path => path.toLowerCase().includes(query))
    const changed = new Set(state.changed)
    $("count").textContent = query ? found.length + " / " + state.paths.length : state.paths.length
    const list = document.createDocumentFragment()
    for (const path of found.slice(0, 300)) {
      const button = node("button")
      button.setAttribute("aria-label", path)
      button.append(node("bdi", path))
      if (changed.has(path)) button.append(node("span", "Edited", "mark"))
      if (file?.path === path) button.setAttribute("aria-current", "true")
      button.onclick = () => openFile(path)
      list.append(button)
    }
    if (found.length > 300) list.append(node("p", "Showing 300 files. Refine the search for more."))
    if (!found.length) list.append(node("p", query ? "No matches. Try a shorter path." : "No tracked files."))
    $("paths").replaceChildren(list)
  }

  function cursor() {
    const input = $("source")
    const before = input.value.slice(0, input.selectionStart)
    const line = 1 + (before.match(/\n/g)?.length ?? 0)
    $("position").textContent = "Ln " + line + " · Col " + (before.length - before.lastIndexOf("\n"))
  }
  function setFile(data) {
    file = data ? { ...data, text: data.text.replace(/\r\n?/g, "\n") } : null
    $("filename").textContent = file?.path || ""
    $("source").value = file?.text || ""
    $("source").setSelectionRange(0, 0)
    $("edit").hidden = !file
    $("welcome").hidden = Boolean(file)
    cursor()
    paths()
  }

  // Preserve every line and separator from the engine. Render Git output as text.
  function renderDiff(diff) {
    const fragment = document.createDocumentFragment()
    for (const line of diff.match(/[^\n]*\n|[^\n]+$/g) || []) {
      const style = /^(diff --git |index |--- |\+\+\+ )/.test(line) ? "file" :
        line.startsWith("@@") ? "hunk" : line.startsWith("+") ? "plus" : line.startsWith("-") ? "minus" : ""
      fragment.append(style ? node("span", line, style) : document.createTextNode(line))
    }
    $("diff").replaceChildren(fragment)
    if (!diff) $("diff").textContent = "No changes against the Git parent."
    $("diff").scrollTop = 0
    $("diff").scrollLeft = 0
  }

  function result(target, check) {
    target.append(describe(node("dl"), [
      ["Checked tree", check.tree], ["Revision", check.revision], ["Command", check.command], ["Exit", check.exit]
    ]))
    const output = node("pre", check.output || "No output.")
    output.setAttribute("aria-label", "Check output")
    output.tabIndex = 0
    target.append(output)
  }

  function historyList() {
    const entries = document.createDocumentFragment()
    for (const version of [state, ...state.history]) {
      const current = version === state
      const item = node("article", undefined, "version")
      const heading = node("div", undefined, "row")
      heading.append(node("h3", version.issue || "Untitled draft"),
        node("span", current ? "Current version" : "Previous version", current ? "good" : ""))
      const info = [["Git parent", version.base], ["Revision", version.revision], ["Tree", version.tree],
        ["Approval", version.approved ? "Approved for this version" : "Needs review"]]
      if (version.kept) info.push(["Branch", version.kept.branch], ["Commit", version.kept.commit])
      item.append(heading, describe(node("dl"), info), node("p", version.changed.join("\n") || "No changed files"))
      if (version.check) {
        const details = node("details")
        const label = current && matches(version.check, version) ? "Saved check" : "Stale check"
        details.append(node("summary", label + " · " + (version.check.exit === 0 ? "Passed" : "Failed") +
          " · Exit " + version.check.exit))
        result(details, version.check)
        item.append(details)
      } else item.append(node("p", "No check result"))
      if (!current && version.base !== state.base) {
        const compare = node("button", "View earlier diff")
        compare.onclick = () => operation("compare", { target: version.revision }, data => {
          if (data.tree !== version.tree || data.revision !== version.revision) throw new Error()
          const diff = node("pre", data.diff || "No changes against the earlier parent.")
          diff.tabIndex = 0
          compare.replaceWith(diff)
          diff.focus()
        })
        item.append(node("p", "This version belongs to a different parent."), compare)
      } else if (!current) {
        const restore = node("button", "Restore version")
        restore.onclick = () => restoreVersion(version)
        item.append(restore)
      }
      entries.append(item)
    }
    $("versions").replaceChildren(entries)
  }

  function apply(next, action) {
    // A refresh may arrive while a file or the title is being edited. Never
    // quietly attach an old buffer to the blob of a newer revision.
    const changed = state?.revision !== next.revision
    const external = changed && state && action === "state"
    if (!state || !dirtyIssue() || action === "issue") $("issue").value = next.issue
    if (!state && next.check) $("command").value = next.check.command
    if (action === "start" || action === "restore" || external && !dirtyFile()) setFile(null)
    else if (external && file) file.conflict = true
    if (changed || state.diff !== next.diff) renderDiff(next.diff)
    state = next
    $("app").hidden = false
    $("branch").textContent = state.branch
    $("startHint").textContent = "Keep this version in History and start from " + state.branch + " at " +
      short(state.head) + (bridge ? " with the current private Mac edits." : ".")
    $("treeLabel").textContent = "Tree " + short(state.tree)
    describe($("ids"), [["Client", client === "mac" ? "Mac" : "Web"], ["Branch", state.branch],
      ["Git parent", state.base], ["Tree", state.tree], ["Revision", state.revision]])
    $("intro").textContent = (bridge ? "Start from the Git parent and private Mac edits." :
      "Open a working file from disk.") + " Save edits privately on this device before reviewing them."
    $("origin").textContent = "Only saved edits change the proposed Git tree. No sync or upload. Reopen this repository with the local helper to resume."
    $("customCheck").hidden = !state.customCheck
    $("changeCount").textContent = count(state.changed.length) + " against the Git parent"
    $("diffTitle").textContent = "Git parent diff · " + count(state.changed.length)
    describe($("comparison"), [["Git parent", state.base], ["Proposed tree", state.tree]])
    $("result").replaceChildren()
    if (state.check) result($("result"), state.check)
    $("receipt").hidden = !state.kept
    if (state.kept) describe($("kept"), [["Branch", state.kept.branch], ["Commit", state.kept.commit], ["Tree", state.kept.tree]])
    describe($("summary"), [["Issue", state.issue || "No title"], ["Git parent", state.base],
      ["Tree", state.tree], ["Revision", state.revision], ["Checked with", state.check?.command || "No result"]])
    paths()
    historyList()
    update()
  }

  // A successful exit is meaningful only for this saved revision, its tree
  // and the exact command. Never keep the previous pass during a rerun.
  function update() {
    $("reload").disabled = busy
    if (!state) return
    const dirty = dirtyFile()
    const unsaved = dirty || dirtyIssue()
    const stale = state.stale
    const locked = busy || stale
    const issue = $("issue").value.trim()
    const unfinished = stale ? "Source changed. Compare your draft, then start a new review in History." :
      dirty ? "Save or discard your file edits in Files." : dirtyIssue() ? "Save the issue title in Review." : ""
    const reason = unfinished || (state.kept ? "This version already has a local commit." :
      !state.changed.length ? "Save a change to a tracked file first." : !state.issue ? "Save the issue title first." : "")
    const checked = matches(state.check, state) && state.check.command === command()
    const passed = checked && state.check.exit === 0
    const blocked = reason || (!state.approved ? "Approve the saved changes in Review." :
      running ? "Wait for the check to finish." : !checked ? "Run a check on this version in Checks." :
        !passed ? "The check must pass before committing." : "")
    $("pending").hidden = !unfinished
    $("pending").textContent = unfinished
    $("source").readOnly = busy || stale
    $("issue").readOnly = locked
    $("destination").readOnly = $("message").readOnly = busy
    $("command").readOnly = busy || Boolean(running)
    const include = file?.workingChange && !dirty
    $("save").textContent = include ? "Include working file" : "Save draft"
    $("save").disabled = locked || !(dirty || include) || !file?.blob || Boolean(file.conflict)
    $("discard").hidden = !dirty && !file?.conflict
    $("discard").disabled = busy
    $("saveIssue").disabled = locked || !issue || state.issue === issue
    $("approve").disabled = busy || Boolean(reason) || state.approved
    $("nextCheck").hidden = !state.approved || Boolean(reason)
    $("run").disabled = busy || Boolean(reason || running) || !command()
    $("run").setAttribute("aria-busy", String(Boolean(running)))
    $("customCheck").disabled = $("defaultCheck").disabled = $("command").readOnly
    $("nextCommit").disabled = Boolean(blocked) || busy
    $("keep").disabled = busy || Boolean(blocked) || !$("destination").value.trim() || !$("message").value.trim()
    $("start").disabled = busy || unsaved || Boolean(running)
    for (const button of $("versions").querySelectorAll("button")) button.disabled = locked || unsaved
    for (const button of $("paths").querySelectorAll("button")) button.disabled = busy
    const saved = file?.pinned
    status("saveStatus", file?.conflict ? "Source changed · Reopen before saving" : dirty ? "Unsaved in this tab" :
      saved ? "Private draft" : include ? "Working changes · Not yet included" : bridge ? "Git parent" : "Working file",
      dirty || include ? "waiting" : "")
    const approved = state.approved && !unfinished
    status("approval", approved ? "Approved" : "Needs review", approved ? "good" : "waiting")
    status("reviewHint", reason || (approved ? "Approval recorded for this version." : "Approve the complete diff above."))
    const checkStatus = running ? "Checking…" : !state.check ? "No result" :
      unfinished || !checked ? "Stale result" : passed ? "Passed" : "Failed"
    status("checkLabel", checkStatus, checkStatus === "Passed" ? "good" : checkStatus === "Failed" ? "bad" : "waiting")
    status("checkHint", blocked || "The approved version passed this check.")
    status("commitHint", blocked || "Ready to commit the checked tree.")
    $("running").textContent = running ? "Running on tree " + running.tree + ". You can keep editing." : ""
  }

  // Serialize short operations. A check deliberately runs outside that queue.
  // If a check races a save, fetch the engine's current view after the save.
  async function operation(action, fields = {}, done) {
    if (busy) return
    busy = true
    alertUser("")
    status("activity", "")
    update()
    try {
      const data = await request(action, fields)
      if (action !== "read" && action !== "compare") apply(data, action)
      await done?.(data)
    } catch (error) {
      if (action === "edit" && error instanceof ReviewError && /file changed/i.test(error.message)) file.conflict = true
      if (action !== "state" && error instanceof ReviewError && /revision changed|source branch or Mac edits changed/i.test(error.message)) {
        try { apply(await request("state"), "state") } catch { /* Retain the last view and original error. */ }
      }
      report(error)
    } finally {
      busy = false
      update()
      if (syncNeeded) {
        syncNeeded = false
        void operation("state")
      }
    }
  }
  function openFile(path, discard = false) {
    if (!discard && dirtyFile()) {
      alertUser("Save or discard the unsaved edits before opening another file.")
      return
    }
    return operation("read", { path }, data => {
      setFile(data)
      $("source").focus({ preventScroll: true })
      $("source").scrollIntoView({ block: "nearest" })
    })
  }
  function restoreVersion(version) {
    if (dirtyFile() || dirtyIssue() || state.stale) return
    void operation("restore", { target: version.revision }, () => {
      show("review")
      status("activity", "Restored as a new version. Review and check it again.")
    })
  }
  function submit(id, button, run) {
    $(id).onsubmit = event => {
      event.preventDefault()
      if (!$(button).disabled) run()
    }
  }
  submit("edit", "save", () => {
    const path = file.path
    const text = $("source").value
    void operation("edit", { path, text, blob: file.blob }, async () => {
      // The engine handles BOM and line endings. Obtain the new byte identity
      // from it instead of hashing the textarea's normalized string.
      file.text = text
      file.blob = null
      try {
        const saved = await request("read", { path })
        if (saved.text.replace(/\r\n?/g, "\n") !== text) throw new Error()
        file.blob = saved.blob
        file.pinned = saved.pinned
        file.workingChange = saved.workingChange
      } catch {
        file.conflict = true
        throw new ReviewError("Draft saved, but the file could not be verified. Keep your text and reopen the file.")
      }
      status("activity", "Draft saved privately on this device.")
    })
  })
  submit("issueForm", "saveIssue", () => {
    void operation("issue", { issue: $("issue").value.trim() }, () => status("activity", "Issue title saved."))
  })
  $("approve").onclick = () => {
    void operation("approve", { tree: state.tree }, () => {
      status("activity", "Approved the complete Git parent diff.")
      $("nextCheck").focus()
    })
  }
  submit("checkForm", "run", async () => {
    const target = { tree: state.tree, revision: state.revision }
    const fields = { tree: target.tree, command: command() }
    running = target
    alertUser("")
    status("activity", "")
    apply({ ...state, check: null }, "check")
    let problem
    try {
      const data = await request("check", fields)
      if (busy || !matches(target, state) || !matches(target, data)) {
        syncNeeded = true
      } else {
        apply(data, "check")
        if (matches(data.check, target)) {
          status("activity", data.check.exit === 0 ? "Check passed on the saved version." :
            "Check failed with exit " + data.check.exit + ". Review the output in Checks.")
        }
      }
    } catch (error) {
      syncNeeded = true
      if (matches(target, state)) problem = error
    } finally {
      running = null
      update()
      if (syncNeeded && !busy) {
        syncNeeded = false
        await operation("state")
      }
      if (problem) report(problem)
    }
  })
  submit("commitForm", "keep", () => {
    void operation("commit", {
      tree: state.tree, command: command(), destination: $("destination").value.trim(), message: $("message").value.trim()
    }, () => {
      $("destination").value = $("message").value = ""
      status("activity", "Committed to a new local branch.")
      $("receipt").scrollIntoView({ block: "nearest" })
    })
  })

  $("reload").onclick = () => operation("state", {}, () => status("activity", "Reloaded the saved workspace."))
  $("start").onclick = () => operation("start", { source: state.source }, () => {
    show("files")
    status("activity", "Started a new review. Approval and checks stayed with the previous version.")
  })
  $("discard").onclick = () => openFile(file.path, true)
  $("search").oninput = () => { paths(); update() }
  $("wrap").onchange = () => $("diff").classList.toggle("nowrap", !$("wrap").checked)
  $("defaultCheck").onclick = () => { $("command").value = defaultCheck; update() }
  $("customCheck").onclick = () => { $("command").value = state.customCheck; update() }
  for (const id of ["source", "issue", "command", "destination", "message"]) {
    $(id).oninput = () => {
      status("activity", "")
      if (id === "source") cursor()
      update()
    }
  }
  for (const event of ["keyup", "click", "select"]) $("source").addEventListener(event, cursor)
  $("source").onkeydown = event => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault()
      if (!$("save").disabled) $("edit").requestSubmit()
    }
  }
  window.addEventListener("beforeunload", event => {
    if (!dirtyFile() && !dirtyIssue() && !$("destination").value && !$("message").value) return
    event.preventDefault()
    event.returnValue = true
  })
  void operation("state")
})()
