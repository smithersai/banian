# Local review

Use a trusted local Git checkout on macOS or Linux with a named branch, an initial commit and a Git author configured. Have the full project and required tools on disk before disconnecting. Use Python 3.9+ and Git 2.31+.

* **Browser** — From the Banian source directory run `python3 -I local_review/server.py --repo /path/to/project --open`. Keep the terminal running. Only the loopback interface is used. Keep the temporary link private. Stop with Control-C. Restart with the same command to resume. Hosted browser tabs and downloaded ZIPs are separate.
* **Mac** — Install Xcode Command Line Tools once. Open the checkout in the [built app](../desktop/README.md), select the checked-out branch and choose **Changes → Local review**. The bundled WebKit window uses the Mac’s Python and Git directly.

Neither path needs a login, Docker, a hosted service or a network connection. Each client has separate private history under `~/.grove/reviews` or an absolute, owner-only `GROVE_HOME` outside the project. History includes file contents, issue titles, commands and check output. Use a trusted device.

## Keep one change

1. In **Files**, open an existing tracked UTF-8 text file up to 1 MiB. The browser starts with its working copy. Choose **Include working file** to take all existing edits in that file, or edit the text before saving. Mac imports saved private changes on first use and otherwise starts from the Git parent. Save drafts explicitly before closing. Only saved files are included over that parent.
2. In **Review**, save an issue title and inspect the entire Git diff. Approve the version you want. Expand the branch heading to see the parent, tree and revision.
3. In **Checks**, run a check. The default `git diff --check` checks whitespace only. To check one exact line, use a command such as `grep -Fxq 'Retries: 3' api/README.md`. Choose an appropriate project test for functional coverage.
4. In **Commit**, enter a new branch and message. Compare the receipt with `git rev-parse new-branch^{tree}`. This creates one ordinary local commit with the reviewed parent. The checkout, staged files, other branches and Mac private changes stay in place. No push, merge or automatic sharing occurs.

Edits and restores create new revisions and clear approval and results. A failed or superseded check cannot authorize a commit. Use **History** to restore a prior version, then review and check it again. If the source branch or Mac edits move, the original review is retained. Reopen Local review on the current branch, compare the changes, then choose **History → Start new review**. This also starts your next task after a commit. Older versions with different parents remain available as read-only diffs. The Mac imports the current saved private changes each time you start a new review.

## Project tests

Set `BANIAN_REVIEW_CHECK` when launching the helper or Mac app, then select **Use configured check**. For example, set it to `python3 -m unittest discover` for a Python project with local tests. The engine parses the command into arguments and runs it without a shell. Only configure trusted code. A project test runs as you and can use your device’s network and files. Choose a self-contained test for offline use.

The check receives a temporary copy of the exact Git blobs, paths and executable modes, a fresh home and the local executable search path. It receives no Git directory, ignored dependencies, staged changes or untracked files. No checkout filters or archive rules apply. Project tests support regular files only, up to 25,000 files and 128 MiB in total. The timeout is two minutes. The first 8 KiB of output is retained.

## Verify

Run `python3 -I -B local_review/test_engine.py` and `python3 -I -B local_review/test_server.py`. With the web test dependencies installed, run `npx playwright test --config web/playwright.config.mjs '/review\.spec\.mjs$'`. After bundling on Mac, run `desktop/review-smoke.sh`. The fixtures use disposable repositories and independent homes.
