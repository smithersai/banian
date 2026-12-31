import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs"
import { join } from "node:path"

// Build beside the destination so the final renames stay on one filesystem.
// The preview keeps serving the previous site while pages and assets are written.
export function replaceOutput(destination, write) {
  const staging = mkdtempSync(destination + ".build-")
  const next = join(staging, "next")
  const previous = join(staging, "previous")
  let restore = false
  try {
    mkdirSync(next)
    write(next)
    if (existsSync(destination)) {
      renameSync(destination, previous)
      restore = true
    }
    renameSync(next, destination)
    restore = false
  } finally {
    // If restoration itself fails, leave the backup at the path in the error.
    if (restore) renameSync(previous, destination)
    rmSync(staging, { recursive: true, force: true })
  }
}
