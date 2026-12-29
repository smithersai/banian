# Grove

Grove gives developers and coding agents separate workspaces that share unchanged files.

## Try it

1. Make a new folder containing just `note.txt`. Put `seed` in it, with no trailing newline.
2. Open [Grove](https://grovefs.org/app/) in a desktop browser. Click **Choose a folder** and select that folder. Your folder stays local. No account or install needed.
3. Click **Fork branch**, enter `canopy`, then click **Create branch**. You should see **4 B used · 4 B saved**. Two branches share one file.
4. Replace `seed` with `oak`. Now you have **7 B used · 0 B saved**. Switch to `main` and you’ll still see `seed`.

The meter counts logical file bytes across both branches. If the numbers differ, check for extra files or a trailing newline.

Browser edits stay in this tab. To keep `oak`, switch back to `canopy` and click **Download file** before closing or reloading. The original file stays untouched.

## Source

[Web](https://github.com/smithersai/smithers/tree/main/packages/fs/site) · [Mac](https://github.com/smithersai/hub/tree/main/grove/desktop) · [SFS](https://github.com/smithersai/sfs/tree/main/src) · [Docs](https://grovefs.org/docs/)

[MIT](LICENSE) covers this repository. Each linked project keeps its own license.
