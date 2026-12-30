# <img src="web/art/banian.png" width="40" height="40" alt="" align="middle"> Banian

[banian.ai](https://banian.ai/) · [Workspace](https://banian.ai/app/) · [Guides](https://banian.ai/docs/)

Banian gives developers and coding agents separate workspaces that share unchanged files.

## Try it

1. Make a new folder containing just `note.txt`. Put `seed` in it, with no trailing newline.
2. Open [Banian](https://banian.ai/app/) in a desktop browser. Click **Choose a folder** and select that folder. Your folder stays local. No account or install needed.
3. Click **Fork branch**, enter `canopy`, then click **Create branch**. You should see **4 B used · 4 B saved**. Two branches share one file.
4. Replace `seed` with `oak`. Now you have **7 B used · 0 B saved**. Switch to `main` and you’ll still see `seed`.

The meter counts logical file bytes across both branches. If the numbers differ, check for extra files or a trailing newline.

Browser edits stay in this tab. To keep `oak`, switch back to `canopy` and click **Download file** before closing or reloading. The original file stays untouched.

## Source

- [Web](web) holds the website, browser workspace, [components](web/CONTROLS.md), pairing Worker and [public guides](docs).
- [Desktop](desktop) is the native macOS client in Rust and GPUI. Both clients use the artwork in [web](web/art).
- [Hub](https://github.com/smithersai/hub) provides the Git backend and the Zig core linked into the Mac app. [SFS](https://github.com/smithersai/sfs) is a standalone filesystem library. Neither UI requires a running Hub service or an SFS mount to open local files.

See [development](DEVELOPMENT.md) for builds, checks and upgrades. [MIT](LICENSE) covers Banian. See [notices](NOTICES.md) for source and font licenses.
