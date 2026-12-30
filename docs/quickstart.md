# SFS quickstart for macOS

Use SFS for Git branch folders under `~/s`. For a first edit without installing anything, [try the browser workspace](README.md#keep-a-copy-of-your-first-edit).

You need a Mac, Git, the Xcode command line tools and Zig 0.17.1. Check `zig version` before building this revision from source.

## 1. Install

```sh
git clone https://github.com/smithersai/sfs ~/.sfs-src
cd ~/.sfs-src
git checkout 163ec0ac143a5d42fafadbe1744bb5b99c493934
zig build -Doptimize=ReleaseFast -p ~/.local
```

The first build takes about three minutes. It puts `sfs` and `sfsd` in `~/.local/bin`. Make sure that folder is on your `PATH`.

## 2. Add a repository

Run this inside a Git checkout with an `origin` and a `main` branch. SFS uses your Git credentials to fetch from `origin`, even without a Hub login. Use a disposable project for your first try.

```sh
sfs add .
```

It prints the project folder, such as `/Users/you/s/app`. Substitute your project name for `app` below. If prompted, press **Return** to leave your checkout unchanged. Answering yes creates or appends to `AGENTS.md` in that checkout with [instructions for agents](https://github.com/smithersai/sfs/blob/main/src/ws/agents.md).

## 3. Make a branch for each agent

```sh
mkdir ~/s/app/fix-login ~/s/app/agent-review
```

Each new branch starts from the latest known `main`. It can be behind `origin` when offline. Check `git log -1` in each folder before starting work. Edits in your original checkout stay there.

## 4. Commit and open a pull request

Work inside the new folder. For example, after editing `src/login.ts` there, review the changes and commit them locally.

```sh
cd ~/s/app/fix-login
git add src/login.ts
git diff --cached
git commit -m "Fix login"
```

Only publish when authorized. The following commands send the branch to `origin` and open a pull request using the GitHub CLI.

```sh
git push -u origin HEAD
gh pr create
```

## 5. See what is not committed

```sh
sfs
```

```text
/Users/you/s  not signed in  412 MB used  no issues
app
  main          committed on this machine
  agent-review  2 unsaved edits (src/auth.ts, src/session.ts)
  fix-login     committed on this machine
```

## 6. Remove a branch folder

You can leave both folders in place. Before [removing a folder](how-it-works.md#removing-a-folder), back up uncommitted files, staged changes and unpushed commits outside SFS. Verify the backup. Already removed one? Run `sfs` now and follow the restore command it prints if the edits are still available.

## Uninstall

To stop using SFS, close programs using `~/s` and leave the mount before unmounting it.

```sh
cd ~
sfs stop
```

This keeps your work on disk. Run `sfs` to resume. If uninstalling, remove only the `sfs` and `sfsd` binaries you installed in `~/.local/bin`. Keep `~/.sfs` intact. It can contain your only copy of local commits and edits.
