# Troubleshooting

## Browser downloads

**Keep the workspace tab open until you have checked your copy.** If a warning appears before then, choose to stay on the page. Banian can request a download but cannot confirm that your browser saved it.

### The file is missing or outdated

1. Check the selected branch, file path and latest edited line in Banian.
2. Open your browser’s downloads and reveal the new file on disk. Open that copy in a text editor and compare the edited line. Two versions can have the same name and size.
3. If the copy is missing or stale, choose **Download file** again. Save to a new location, keeping the original and any earlier download. Check the new copy before leaving.

If you already closed the tab, find the last completed download. Copy it into a new folder. Open a new workspace and select **Choose a folder** to open that copy. Banian cannot restore later edits from the closed tab.

### Two downloads have the same name

**Download file** saves only the open file. Both `guide/README.md` and `api/README.md` can arrive as `README.md`. Put each copy in its own matching subfolder outside the source folder. Check both files before using either. The download omits other project files and branch history.

### Unrelated lines appear changed

Check line endings and the UTF-8 byte order mark in your editor. Older browser builds can turn Windows line endings (CRLF) into LF or drop the byte order mark, even on an untouched download. Check the copy before replacing any file. If you see unexpected changes, keep the original intact. Make a separate copy of the original, apply only your intended edit in a local editor that preserves those settings and compare again.

## SFS on macOS

Run `sfs`. It lists each problem with the command that fixes it. A script reads the same list from `sfs --json` and runs `fix` only when `needsPerson` is `false`.

### `mkdir` says `File exists`

The branch exists, here or on `origin`. Open it with `cd`.

### `~/s` is empty or missing

Banian (`sfs`) is stopped, or it has no projects. Run `sfs`, or `sfs add <path>`.

### `~/s already has a project named app.`

Two repositories have the same name. Add the second under another one:

```sh
sfs add . --name app-2
```

### The folder has another branch checked out

Someone ran `git switch` in the folder. `sfs` prints the command that goes back.

### `sfs stop` says that a program is still using `~/s`

Close editors and terminals that are in `~/s`, then run it again. If it still does not stop, restart the Mac. Your files are in `~/.sfs` and come back with the next `sfs`.

### A `git status` shows a file named `._something`

macOS sometimes leaves one behind. Delete it.
