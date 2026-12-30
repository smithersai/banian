# How Banian works

See [Storage and sharing](storage.md) for the CitC model, browser meter and team access.

## macOS branch folders

In the quickstart version of `sfs`, every branch is a folder at `~/s/<project>/<branch>/`.

```text
~/s/app/
├── main/          (follows origin while you leave it alone)
├── agent-review/  (shares node_modules/ with fix-login/)
└── fix-login/
```

## Branches and folders

| You do | What happens |
| --- | --- |
| `mkdir ~/s/app/fix-login` | Makes a branch from the latest known `main`. Fails with `File exists` if the branch exists |
| `cd ~/s/app/fix-login` | Opens a branch that exists here or on `origin` |
| `mkdir -p ~/s/app/fix-login` | Opens the branch, or makes it |
| `ls ~/s/app` | Lists the project's branches |

A project is named after its repository. [`sfs add`](commands.md#sfs-add-path-or-url) takes `--name` for another name. A `/` in a branch name is a `-` in the folder name, so `feat/x` is `feat-x`.

`main/` moves to the newest `main` of `origin` while it has no edits or commits of its own. `sfs` reads `origin` every 5 minutes with your own Git credentials.

Go to another branch with `cd`, not `git switch`. Switching changes the branch but not the folder's name, and `sfs` reports the mismatch.

## Disk

- **A shared file is stored once.** Two seconds after its last write, a file is compared with every other. Files with the same contents then share the same disk blocks, in `node_modules` and build output too.
- **A committed file is not kept twice.** Git already has its contents, so the extra copy goes once the folder has been quiet for 30 seconds.
- **There is a budget.** Over it, or with less than 10 GiB free on the disk, `sfs` clears what can be rebuilt. It never clears your edits to make room. Set the budget with [`SFS_BUDGET`](commands.md#variables).

## Removing a folder

Before removing a branch folder, back up your work outside SFS. After a complete removal, `cd` can reopen the branch at its last commit. Files in rebuildable tool directories may be gone for good.

**Missing edits?** Run `sfs` promptly. If it lists your removed folder, use the command it shows, for example `sfs restore app/fix-login`. Check your files and `git status` afterward. Staged and uncommitted edits can stay in the trash for up to seven days. When SFS exceeds its disk budget, it can clear the oldest entries early.

## Generated files

When space is short, `sfs` clears only folders that a tool can rebuild, and only in branches unused for 15 minutes: `node_modules`, `.next`, `.turbo`, `.parcel-cache`, `.zig-cache`, `zig-out`, a Rust `target` and `__pycache__`. Everything else that Git ignores stays, `.env` included.
