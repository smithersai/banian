# <img src="web/art/banian.png" width="40" height="40" alt="" align="middle"> Banian

[banian.ai](https://banian.ai/) · [Workspace](https://banian.ai/app/) · [Guides](https://banian.ai/docs/)

Banian gives developers and coding agents separate workspaces that share unchanged files.

## Try it

1. Make a new folder containing just `note.txt`. Put `seed` in it, with no trailing newline. If you cloned Banian, you can use [examples/seed](examples/seed) instead.
2. Open [Banian](https://banian.ai/app/) in a new desktop browser tab. Click **Choose a folder** and select that folder. Your folder stays local. No account or install needed.
3. Click **Fork branch**, enter `canopy`, then click **Create branch**. You should see **4 B used · 4 B saved**. Two branches share one file.
4. Replace `seed` with `oak`. Now you have **7 B used · 0 B saved**. Click **Download file** and save `note.txt` in a new folder outside the original.
5. Keep the tab open. Open both files in a text editor. Check for `oak` in the download and `seed` in the original.
6. Switch to `main` to see `seed`. Open the downloaded folder in a second workspace tab to see `oak` on a fresh `main`.

**Browser edits live only in this tab.** If the download was canceled, check that `canopy` still shows `oak` and try **Download file** again. This saves one file. For a local project with several edits, see how to [keep a whole branch](docs/troubleshooting.md#keep-a-local-branch).

The meter counts logical file bytes across both branches. “Saved” means bytes you avoid copying. If the numbers differ, check for extra files or a trailing newline.

## Review and commit offline

From a Banian checkout, open a local review in your browser for a local Git project with Python 3 and Git installed.

```sh
python3 -I local_review/server.py --repo /path/to/project --open
```

On Mac, open the project in the built app and choose **Changes → Local review**. Save the changes and issue title, review the full diff, approve it and run a check. Commit to an unused local branch. The original checkout and staging area stay in place. Nothing is pushed.

Read the [local review guide](local_review/README.md) for prerequisites, custom tests, history and recovery.

## Source

- [Web](web) holds the website, browser workspace, [components](web/CONTROLS.md), pairing Worker and [public guides](docs).
- [Desktop](desktop) is the native macOS client in Zig and zgpui. Both clients use the artwork in [web](web/art).
- [Hub](https://github.com/smithersai/hub) provides the Git backend and the Zig core linked into the Mac app. [SFS](https://github.com/smithersai/sfs) is a standalone filesystem library. Neither UI requires a running Hub service or an SFS mount to open local files.

See [development](DEVELOPMENT.md) for builds, checks and upgrades. [MIT](LICENSE) covers Banian. See [notices](NOTICES.md) for source and font licenses.
