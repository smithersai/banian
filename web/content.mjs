// The page's words and numbers. Every statement here has to be true of smithersai/sfs at `commit`.
import { readFileSync } from "node:fs"

export const read = file => readFileSync(new URL(file, import.meta.url), "utf8").trim()

// The revision documented in the manual quickstart. Change it only to one whose macOS workflow passed.
export const commit = "163ec0ac143a5d42fafadbe1744bb5b99c493934"
export const prompt = read("prompt.txt")

export const title = "Banian | A filesystem for every agent"
export const description = "Give each agent its own file system locally, in the cloud or in the browser. Unchanged files share storage. Free and open source."
export const lead = "Give every agent a filesystem without copying the filesystem"

// Titles and summaries for search results and link previews. Keep the shorter labels in the docs navigation.
export const guidePreviews = {
  "README.md": {
    title: "Try your first edit in a browser workspace",
    description: "Fork a local file in your desktop browser without signing in. Download the edited copy before closing the tab and check that the original is unchanged."
  },
  "storage.md": {
    title: "Storage sharing and private edits",
    description: "See how forks share unchanged files, what the browser counts as saved bytes and which changes can sync across devices."
  },
  "quickstart.md": {
    title: "Build and run SFS on macOS",
    description: "Build SFS from source with Zig, add a Git repository and create a separate branch folder for each coding agent on your Mac."
  },
  "mcp.md": {
    title: "Connect a coding agent with MCP",
    description: "Pair a local agent or use Banian Cloud to guide a browser tab. Check what the agent can access and how to disconnect it."
  },
  "how-it-works.md": {
    title: "How SFS branch folders work on macOS",
    description: "Learn where a new branch starts, how identical files share disk space and what happens to uncommitted edits when you remove a folder."
  },
  "worktrees.md": {
    title: "Git worktrees for parallel coding agents",
    description: "Use smthrs worktrees on macOS or Linux to create a worktree per agent, compare edits and check for unsaved work before cleanup."
  },
  "commands.md": {
    title: "SFS commands and environment variables",
    description: "Look up SFS commands to add repositories, restore edits and check disk use. Find JSON output, exit codes and configuration variables."
  },
  "limits.md": {
    title: "SFS performance and platform limits",
    description: "Compare SFS with Git worktrees for installs and builds. Check platform support, file restrictions and what leaves your Mac."
  },
  "troubleshooting.md": {
    title: "Troubleshoot browser downloads and SFS on macOS",
    description: "Check a missing or outdated download, distinguish files with the same name and spot changed line endings. Find fixes for SFS branch folders on macOS."
  }
}

// From smithersai/sfs, bench/results.md. Disk is in megabytes of distinct blocks for all three agents.
export const proof = {
  rows: [
    { label: "Git worktrees", megabytes: 3413 },
    { label: "Banian (sfs)", megabytes: 1013 }
  ],
  note: "Three Hono branches after install, build and test.",
  cost: "Installs took about twice as long with sfs.",
  source: ["How we measured", "https://github.com/smithersai/sfs/blob/main/bench/results.md"]
}
