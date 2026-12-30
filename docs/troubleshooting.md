# Troubleshooting

## Browser downloads

**Keep the workspace tab open until you have checked your copy.** If a warning appears before then, choose to stay on the page. Banian can request a download but cannot confirm that your browser saved it.

### The file is missing or outdated

1. Check the selected branch, file path and latest edited line in Banian.
2. Open your browser’s downloads and reveal the new file on disk. Open that copy in a text editor and compare the edited line. Two versions can have the same name and size.
3. If the copy is missing or stale, choose **Download file** again. Save to a new location, keeping the original and any earlier download. Check the new copy before leaving.

If you already closed the tab, find the last completed download. Copy it into a new folder. Open a new workspace and select **Choose a folder** to open that copy. Banian cannot restore later edits from the closed tab.

### Keep a local branch

**Download branch ZIP** works with local folders. The loaded workspace can build the ZIP offline. If the button is missing or you opened a GitHub preview, use **Download file** for each edit. Keep your current tab open.

1. Check the branch and file count. The ZIP includes every file the picker supplied except `.git`, even when a search hides files. Check for hidden and ignored files such as `.env` before sharing.
2. Select **Download branch ZIP**. Extract the download into a new folder outside the source. The ZIP keeps relative paths and binary files. It omits empty folders, permissions, Git history, other branches and Mac private edits.
3. Open a second workspace tab and select **Choose a folder**. Open the extracted folder. Check the edits on a fresh `main` before closing the first tab.

For example, edit `guide/README.md` and `api/README.md` differently. After extraction check both paths and an unchanged file such as `NOTICE.txt`. Make your next edit there and extract the next ZIP into another new folder. You can now compare both versions with the original.

**Names may merge on extraction.** If files or folders differ only in capitalization or Unicode spelling, keep the ZIP. Extract it on a filesystem that supports both names. Check each path and its contents, even if the file count looks right.

### The ZIP did not arrive

- **Canceled or changed branches.** Check the selected branch and retry in the original tab.
- **Couldn’t read a file.** Check that the original folder and files are still accessible. Retry there.
- **Unsupported path or over 128 MiB of file content.** Download the edited files individually. Preserve their paths as described below.

### Two downloads have the same name

**Download file** saves only the open file. Both `guide/README.md` and `api/README.md` can arrive as `README.md`. Put each copy in its own matching subfolder outside the source folder. Check both files before using either. The download omits other project files and branch history.

### My saved file is too large to preview

Imported files have a 1,000,000-byte preview limit. If your edit grows beyond that, download it while it’s open, before changing files or branches. Verify it in a local editor. You can keep working there even if the new tab can’t preview the file.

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

macOS can store file metadata in a companion file named `._something`. Check the matching file and back up both before cleanup. If you are unsure what the companion contains, keep it.
