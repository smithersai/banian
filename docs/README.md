# Banian

Banian gives people and agents separate workspaces that share unchanged files. Try a local folder in a desktop browser without installing anything or signing in.

## Keep a copy of your first edit

Your folder stays on this device. Browser branches and edits last only in this tab. **Download the edited file before you close or reload the workspace.**

1. Make a new folder with one plain text file, `note.txt`. Type `seed` and save it without a trailing newline.
2. Open [the workspace](/app/) in a new tab. Once it loads, you can work offline. Select **Choose a folder** and open your new folder.
3. Select **Fork branch**, enter `canopy` and select **Create branch**. Replace `seed` with `oak`.
4. Switch to `main` in the branch menu. You should see `seed`. Switch back to `canopy` and check for `oak`.
5. Select **Download file**. The download uses the same name, `note.txt`, so save it outside the original folder. Download each file you want to keep separately.
6. Open both files in a text editor. The download should read `oak` and the original should still read `seed`.

**Missing the download?** Keep the tab open. Check your browser’s downloads, then select `canopy`, confirm you see `oak` and try **Download file** again. See how to [check a download](troubleshooting.md#browser-downloads) if you have multiple copies or need to preserve exact formatting.

## What does “saved” mean?

In **Tab files**, “saved” means bytes you avoid copying across branches. When both branches share `seed`, the meter shows **4 B used · 4 B saved**. After the edit it shows **7 B used · 0 B saved**. Downloading a file leaves those numbers unchanged. See [Storage and sharing](storage.md) for the full breakdown.

## Open a public repository

In the workspace, expand **Advanced**. Importing a public repository requests the file tree and previews from GitHub over the network.

## Pages

- [SFS quickstart](quickstart.md) for installing `sfs` and making branch folders on macOS.
- [Connect an agent](mcp.md) on this computer or through Banian Cloud.
- [How it works](how-it-works.md) covers branches, disk sharing, removal and generated files.
- [Worktrees CLI](worktrees.md) explains how to use `smthrs worktrees` on macOS and Linux without a daemon.
- [Commands](commands.md) lists `sfs` commands, `--json`, exit codes and variables.
- [Limits](limits.md) covers performance, compatibility and privacy.
- [Troubleshooting](troubleshooting.md) explains common messages and what to do.
