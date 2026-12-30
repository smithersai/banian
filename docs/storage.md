# Storage and sharing

Banian uses the CitC (Client in the Cloud) design. A workspace can share a snapshot with other workspaces while each person or agent edits a private view. Sharing file content gives nobody permission to read another project.

## What a fork does

1. **Pin a tree.** A manifest names a specific version of each file. The source must keep those versions available. A new commit elsewhere cannot silently move this baseline.
2. **Read on demand.** The filesystem can list paths before downloading their contents. It fetches and caches bytes when a reader asks for them.
3. **Edit privately.** Writes replace content in the workspace’s own layer. A deletion hides a path in that view. Neither operation changes the shared tree.
4. **Fork and export.** A child starts with the parent’s current view, including existing edits. Later changes stay separate. An SFS copy exports the net changes since its own creation. Forking and exporting a copy create no Git branches or commits.

This describes the [SFS core](https://github.com/smithersai/sfs). The [macOS quickstart](quickstart.md) uses a pinned branch-folder release. [Native worktrees](worktrees.md) instead use Git and the host filesystem. Their physical sharing depends on disk support.

## Opening the same folder on web and Mac

In a disposable Git project, commit `seed` in `note.txt`, stage `bud`, then save `sprout` to disk without staging it. Once the browser workspace has loaded, you can check both views offline without an account.

- **Browser.** Choose the folder and open `note.txt`. You see `sprout`. The initial `main` label names a branch in this tab even if Git has a different branch checked out. **Fork branch** makes another copy in the tab.
- **Mac.** Open the Git root on that same branch. You see the committed `seed` unless you have a private edit in that view. Choose **Edit**, change it to `elm`, save with ⌘S and verify `elm` in **Changes**. To resume, reopen the same checkout and branch with the same Banian data folder. If saving fails, copy your draft somewhere private before refreshing.

The checkout should still contain `sprout` and the staged version should still read `bud`. Before closing a browser tab, [verify your download](troubleshooting.md#browser-downloads) outside the checkout. Opening the project on Mac won’t import the download. An extracted branch ZIP contains files without a Git repository.

## Which version did a run test?

Each job in **Runs** uses the recorded Git commit. A run on the example commit gets `seed`. It excludes staged `bud`, working file `sprout`, private save `elm` and any browser edits.

A branch can move after a run starts. Open the job and use **Copy commit ID** if available. You can also match the run ID to `head` in the CLI or API result. If the commit is unknown, you can’t tell which version passed.

To test `elm` without disturbing unfinished work, start a separate checkout at the same commit, apply the private edit there, review the diff and run your project’s tests in that copy.

## Read the browser meter

Open a folder or public repository in the browser workspace. Expand **Tab files** in the header to inspect all branches of that one project. The meter uses logical file bytes. It cannot measure allocated disk blocks, memory, metadata, caches or compression.

| Number | What counts |
| --- | --- |
| Independent full copies | Every file at every path in every branch, as if copied separately |
| Used | Each known file version once across that same set of branches |
| Shared | The part of used content referenced by at least two branches |
| Private | The rest of used content, including unchanged files on just one branch |
| Saved | Full copies minus used. A version referenced three times saves two copies |

For example, fork a 10 MB project twice. Three identical branches represent 30 MB in full copies, 10 MB used and 20 MB saved. Replace a 2 MB file on just one branch with 3 MB of new content. Now full copies total 31 MB, used is 13 MB and saved is 18 MB. The other two branches still need the old version.

A local folder selection supplies file references, excluding Git metadata under `.git`. In large folders, **Counting file sizes…** means you can open files, edit and fork while Banian checks sizes in batches on this device. Totals appear after the count finishes and include changes made during the count. Forks reuse those references. Banian matches equal bytes as you open or edit files. Unmatched sources count separately, so savings can increase when you open another file. No background scan reads the remaining contents. A public GitHub import uses the selected tree’s blob IDs and sizes. Banian requests file bodies from GitHub for preview. Edits count their UTF-8 bytes.

**0 B** means a known zero. A closed project has no totals. Missing sizes make totals unavailable. The summary rounds in decimal units. Expand it for exact bytes. These numbers describe the current tab’s file versions, including referenced files that have never been downloaded.

## What stays private and what syncs

- **Browser.** Fork branch creates an in-memory snapshot. Edits, file identities and totals stay in the tab, including while an agent is connected. Download each edit or [keep a local branch](troubleshooting.md#keep-a-local-branch) before closing or reloading. There is no automatic sync, commit, upload or SFS change export here.
- **Mac.** The [desktop app](https://github.com/smithersai/banian/tree/main/desktop) keeps private edits locally. Optional branch sync exchanges committed Git history with a configured remote. It can fast-forward a clean branch. Divergent changes need a decision. Sync does not publish uncommitted edits or another tab’s contents.
- **Teams.** Teams can collaborate through repositories and branches they have access to. Share a reviewed change through the authorized project workflow. A shared base, an agent invite or a storage total grants no team access. The browser shows no organization-wide usage and does not mirror other people’s workspaces.

## Compare the right numbers

The homepage **disk benchmark** measured distinct physical extents on a Mac for three Hono branches after installs, builds and tests. One [published run](https://github.com/smithersai/sfs/blob/main/bench/results.md) measured 3,413 MB for Git worktrees and 1,013 MB for SFS. The 2,400 MB difference belongs to that run.

The optional [agent comparison](mcp.md) estimates sharing from committed Git blobs. With permission, it compares up to three branch tips, modeling three copies when there is only one tip. It excludes uncommitted edits, dependency installs, generated files outside Git and physical allocation. Its result appears in the walkthrough and never replaces the live browser meter.
