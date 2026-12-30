import { zipSync } from "./fflate.mjs"
import { button, el } from "./controls.mjs"

function archiveName(branch, branches = [branch]) {
  const stem = name => name.replace(/[^a-zA-Z0-9._-]+/g, "-")
  const label = stem(branch)
  // Count earlier branches in creation order so retries and later forks never
  // rename an existing download. The stem cannot contain our ~ separator.
  let number = 1
  for (const name of branches) {
    if (name === branch) break
    if (stem(name).toLowerCase() === label.toLowerCase()) number++
  }
  return "banian-" + label + (number === 1 ? "" : "~" + number) + ".zip"
}

// ZIP preserves the exact names. A destination can fold case or Unicode
// variants together, even for parent folders containing different files.
function namesMayMerge(files) {
  const names = new Map()
  for (const path of files.keys()) {
    let parent = ""
    for (const part of path.split("/")) {
      const key = parent + part.normalize("NFC").toLowerCase()
      const previous = names.get(key)
      if (previous !== undefined && previous !== part) return true
      names.set(key, part)
      parent += part + "/"
    }
  }
  return false
}

// Keep the archive separate from the editor and never download a partial tree.
// A stored ZIP needs room for both the input bytes and the resulting archive.
export function branchExport(count, selected, branchLabel) {
  const bar = el("div", "", "branch-export")
  const scope = el("span", `${count} ${count === 1 ? "file" : "files"} in this branch. Includes hidden files except .git.`)
  scope.id = "branch-scope"
  const status = el("span")
  status.setAttribute("role", "status")
  const download = button("Download branch ZIP", start)
  download.setAttribute("aria-describedby", [branchLabel, scope.id].filter(Boolean).join(" "))
  bar.append(download, scope, status)

  let generation = 0
  function idle() {
    download.removeAttribute("aria-disabled")
    download.removeAttribute("aria-busy")
  }
  function reset() {
    generation++
    if (status.textContent) status.textContent = download.hasAttribute("aria-busy")
      ? "The branch changed. Start a new ZIP download." : ""
    idle()
  }
  async function start() {
    if (download.hasAttribute("aria-busy")) return
    const current = ++generation
    const { branch, branches, files, read } = selected()
    download.setAttribute("aria-disabled", "true")
    download.setAttribute("aria-busy", "true")
    status.textContent = "Preparing ZIP…"
    let reading = false
    try {
      const entries = Object.create(null)
      let total = 0
      for (const [path, file] of files) {
        // Preserve relative names exactly or refuse the entire export.
        if (path.includes("\\") || path.includes(":") || path.split("/").some(part =>
          !part || part === "." || part === ".." || part.toLowerCase() === ".git")) {
          status.textContent = "A path can’t be preserved in this ZIP. Your edits remain in this tab. Download individual files."
          return
        }
        total += file.size
        if (total > 128 * 1024 * 1024) {
          status.textContent = "This branch exceeds the 128 MiB ZIP limit. Your edits remain in this tab. Download individual files."
          return
        }
      }
      const warn = namesMayMerge(files)
      reading = true
      for (const [path, file] of files) {
        const bytes = await read(file)
        if (current !== generation) return
        entries[path] = new Uint8Array(bytes)
      }
      reading = false
      const zip = new Blob([zipSync(entries, { level: 0 })], { type: "application/zip" })
      const link = el("a")
      link.download = archiveName(branch, branches)
      link.href = URL.createObjectURL(zip)
      setTimeout(() => URL.revokeObjectURL(link.href), 3000)
      link.click()
      const guidance = warn
        ? "Similar names may merge during extraction. Keep the ZIP. Verify every path on a disk that preserves both names before closing."
        : "Extract the ZIP into a new folder and verify it before closing."
      status.textContent = "Check your downloads for " + link.download + ". " + guidance
    } catch {
      if (current === generation) status.textContent = reading
        ? "Couldn’t read a file. Your edits remain in this tab. Check the original folder and try again."
        : "Couldn’t prepare the ZIP. Your edits remain in this tab. Download individual files or try again."
    } finally {
      if (current === generation) idle()
    }
  }
  return { bar, reset }
}
