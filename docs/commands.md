# Commands

In an SFS project, `mkdir` makes a branch, `cd` opens one and `git commit` records staged changes. Use `sfs stop` to unmount without deleting work.

## Commands

### `sfs`

Starts the SFS service if it is stopped. Shows the disk used, what is not committed, and any problem with the command that fixes it.

### `sfs add <path or URL>`

Adds a repository and prints its folder. `--name` picks another folder name. SFS fetches from the Git remote. If asked to update the checkout’s `AGENTS.md`, press Return to decline.

```sh
sfs add .
sfs add https://github.com/acme/app --name acme-app
```

### `sfs restore <project>/<branch>`

Run `sfs` to list recoverable folders and use the restore command shown for yours. [Removed edits](how-it-works.md#removing-a-folder) stay in the trash for up to seven days. The disk budget can shorten that window.

### `sfs stop`

Unmounts `~/s`. Everything stays on disk, and `sfs` starts it again.

### `sfs login --hub <address>`

Saves commits to a [Smithers Hub](https://github.com/smithersai/hub) that you run, so another Mac can open the same branches. There is no hosted Hub for this yet. It reads the token from `SFS_TOKEN` or asks for it.

### `sfs logout`

Forgets the sign-in. Local work stays.

## Scripts

- `--json` prints `{"ok": true, "data": ...}` or `{"ok": false, "error": {"code", "message", "fix"}}`.
- `sfs --json` lists problems in `data.issues`, each with `branch`, `code`, `message`, `fix` and `needsPerson`. Run `fix` only when `needsPerson` is `false`.
- Exit codes: `0` done, `1` failed, `2` wrong usage, `3` offline, `4` needs a person.

## Variables

| Variable | Meaning | Default |
| --- | --- | --- |
| `SFS_HOME` | Where contents are kept | `~/.sfs` |
| `SFS_MOUNT` | The folder with your branches | `~/s` |
| `SFS_BUDGET` | Disk for contents that can be rebuilt, such as `20G` | 1/20 of the disk, from 5 to 50 GiB |
