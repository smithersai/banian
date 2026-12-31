# Banian for macOS

Open **Banian.app**, use **Choose a folder**, and select the root of an existing Git working tree. The Code tab shows the selected commit, directories and README. Branch selection changes the view while your checkout stays put. Open a text file, choose **Edit**, save with ⌘S, then open **Changes** to review the private edit. Reopen the same repository to recover your view and saved work.

If your editor has uncommitted changes on disk, Banian still starts from the Git commit. ⌘S saves a private edit in Banian. To find it again, reopen the same checkout and branch with the same Banian data folder. Your working file keeps its own contents.

You can work without an agent. Before [connecting a local agent](PAIRING.md), review what it can read and change across the project and how to end access.

The app links the Zig core and includes a local CLI. There is no server to start. It reads Git commits and stores workspace state under `~/.grove` by default. Use a private absolute directory for `GROVE_HOME` when testing. An error about the data folder means Banian could not verify that it is private and belongs to you.

### Local review

In the built app, open the checked-out branch and choose **Changes → Local review**. This separate Mac window uses the bundled review interface, WebKit, system Git and `/usr/bin/python3` from the Xcode command line tools. It works offline without an account, browser, web server or Docker. The built-in checks and Git operations run on this Mac. A custom check configured at launch runs your own code with your permissions.

On first open, the review starts from the Git parent and imports saved private edits for that branch. Save later drafts in the review window. Its history lives under `GROVE_HOME/reviews` separately from the Changes editor. To return, reopen Local review with the same home, checkout and branch. If the branch or original edits change, reopen Local review and compare the versions. **History → Start new review** imports the current changes and preserves the earlier history.

Save an issue title, review the diff, approve it and run a check. **Commit to new branch** creates a local Git branch from the reviewed parent. Your checked-out branch, index and working files stay in place. Nothing is pushed. Save any pending text before closing the window.

After `./bundle.sh`, run `./review-smoke.sh` in a graphical Mac session to verify the bundled files and native bridge in a disposable checkout and private home.

## Product reference

Browse the [interactive component library](COMPONENTS.md) with `open -n target/Banian.app --args --components`. All seven sections work offline with in-memory examples. The preview leaves the current project and normal launch unchanged.

Use the shipping [web workspace](https://banian.ai/app/) as the official UX reference. Design and validate there first, then compare the native app at matching sizes with screenshots and interaction checks. The browser product is moving toward TypeScript and currently ships JavaScript modules. Banian for Mac uses its own Zig views built with [zgpui](https://github.com/roninjin10/zgpui). Keep controls, copy, layout, states and behavior aligned except where capabilities differ. See the [Banian agent guide](../AGENTS.md).

On Mac, open a Git repository with the system picker. The app keeps saved private changes on this Mac. The browser works with tab data and offers a public repository option. A local Mac session has no sign-in or hosted dependency. Local agent pairing is optional. An agent's own model service may need a network and receive project context. Optional HTTPS Git sync sends committed changes to the selected origin. Private edits and local discussions stay in the workspace. Review the [feature matrix](https://github.com/smithersai/hub/blob/main/grove/README.md#local-first-acceptance-criteria) before enabling remote features.

The [storage indicator](https://github.com/smithersai/hub/blob/main/grove/README.md#storage-used-and-saved) compares file contents in this checkout's local branch views with equivalent full copies. Open it for exact bytes, the shared and single-view split and saved edit sizes. It estimates logical duplication avoided, without measuring physical disk. The app reads local Git and a private text overlay. It does not measure separate SFS copies. Use **Refresh** after outside Git changes.

Compare shared productivity flows with web. The future multiplayer 3D world is native-only and remains subject to local-first design. No browser game or browser-capable game engine is required. This build has no game or mode switch.

## Build and verify

The reference environment is an Apple silicon Mac with a graphical session, Metal, Xcode command line tools, Git and the [Hub Zig toolchain](https://github.com/smithersai/hub/blob/main/docs/zig.md). The native library and UI must target the same architecture. Use Zig 0.17.1. From the Banian repository root run

```sh
cd desktop
./prepare-core.sh
zig build test
./smoke.sh
./bundle.sh
open target/Banian.app
```

The smoke test needs Python 3 and Git. It creates a disposable repository whose committed, staged and working README contents all differ. It verifies typing through a hidden AppKit window. Offscreen it sends zgpui mouse and keyboard events, saves a private edit and creates an issue, then reopens the project in a new app process. The CLI checks the full saved text and issue in the original home and the committed text alone in a second home. The test checks that the Git branch, commit, index and working README stayed intact. Both homes are temporary.

If Zig reports a missing library, rerun `./prepare-core.sh` here. The [build guide](../DEVELOPMENT.md) explains the pinned dependency, offline checkout option and upgrades. The app is locally ad-hoc signed. For a custom build, set `GROVE_LIB_DIR` to the directory containing `libgrove.a` and `GROVE_CLI` to the corresponding CLI executable. Pass a prebuilt desktop executable to `./bundle.sh` to skip the Zig build. Launch the executable directly to open a particular repository or inspect timings.

```sh
GROVE_TRACE=1 target/Banian.app/Contents/MacOS/Banian --repo "$(cd .. && pwd -P)"
```

Trace events report milliseconds from dispatch to the UI receiving an action result. They exclude presentation time, paths, text and credentials.

## Workspace controls

Launch without arguments for **Your workspace**. Choose a local Git root with the primary action or ⌘O. The browser also offers a public GitHub import inside **Advanced**. The Mac picker accepts only an existing local checkout, so it has no disclosure for other import methods. An explicit `--repo /absolute/path` skips the welcome screen. Native pairing becomes available after choosing a project because access is scoped to that project.

Choose the local file totals or press ⇧⌘U outside a text field for the storage breakdown. An empty project and an unknown size look different. When sizes are unavailable the project can still work. The **Refresh** control checks Git again after changes outside Banian.

### Recovery

**Keep editing** returns you to your text. Press Escape or Return on the initially focused button to choose it. Banian asks before closing a changed file or issue draft, leaving an unsent comment or message, or closing a window with unsaved work. **Discard draft** continues the requested navigation. A previously saved private edit stays intact. Removing that saved edit is a separate action.

If a save fails or another client changes the draft, copy any text you want to keep somewhere private. Choose **Reload…** or press ⌘R. **Reload anyway** replaces your text with the latest workspace state. Check the current revision before saving again. Export existing saved changes before resolving a stale base. Banian never automatically resubmits a rejected edit.

The confirmation runs locally and works offline. It requires no account, pairing or cloud service. No draft is copied to the clipboard or sent over the network by the prompt. Approved local clients can still share workspace drafts. The prompt adds no backup or recovery after a forced quit. Save a file with ⌘S to keep a private edit.

Run `./smoke.sh` to exercise both choices, a window close request, a competing local client and a rejected save in a temporary repository. The test checks that cancelling returns the draft and that a confirmed discard cannot erase a newer workspace version.

A local database failure affects workspace operations independently of the size comparison. Check free space, permissions or drive availability when the message identifies that cause. Keep the data directory intact. When a background read fails in an open workspace, Banian attempts up to five fresh reads with increasing delays.

After running `./prepare-core.sh` with no arguments, run this from `desktop` to test database access failure, damage, rollback and recovery on disposable fixtures.

```sh
GROVE_BIN="$PWD/target/core/bin/grove" python3 -Bu target/hub/zig/check_grove_storage.py recovery
```

If you supplied a Hub checkout to `./prepare-core.sh`, replace `target/hub` with that checkout's path. The Mac smoke test substitutes a folder selection in capture builds only. A normal build uses the OS picker.

### Shortcuts

Use ⌘O for another repository, ⌘F to filter a directory, ⌘R to refresh Git, Tab and Shift-Tab for focus, Escape to close a dialog and ⌘Return to submit a discussion. The README preview renders a subset of Markdown for up to 125 lines. Open the file for its source. Source and diff rows are virtualized. Large or binary files may have no text preview.

**Connect agent** opens the panel. Choose **Create invitation** to start pairing. Escape closes the panel and leaves the invitation active. Use **Cancel invitation** to end a pending request or **Disconnect** to revoke an approved client. The Mac folder picker, clipboard and approval decisions stay with the human. See [what approval shares](PAIRING.md).

### What a run checked

**Runs** shows jobs started from the CLI or API. Each job uses an archive of the recorded Git commit. A pass excludes private edits, staged changes and other uncommitted files. The branch can advance while an older result still refers to its original commit.

Open a row and use **Copy commit ID** to compare that exact revision with your work. If the record lacks a valid full ID, both views show **Commit unavailable**. Viewing saved results works offline. Copying writes only to the local clipboard. Neither action starts a job or publishes changes.

### Updating the app

To update this development build, quit Banian and replace the app bundle with a build from the same revision as its core. Keep your Banian home when replacing or removing the app. Saved private edits and discussions live there. There is no automated migration or recovery from a deleted data folder.

The forest painting, tree mark and app icon come from the [Banian site](../web). They are bundled and available offline.
Native primary actions match the [gold web button](../web/primary.css). zgpui draws the gradient and bevel locally, using two color stops and alternating corner radii. Hover, press and keyboard focus keep the hit area fixed. The Mac folder button shows ⌘O in place of the web arrow.

Newsreader regular and italic come from the [same web fonts](../web/theme/newsreader). To regenerate the embedded TrueType files, decompress the two Latin standard WOFF2 files with FontTools, preserving timestamps and variation axes. Keep [the license](assets/Newsreader-OFL.txt) in the bundle. The app registers the fonts in process, with system font fallback. Native controls use the macOS system font and code uses Menlo. The web uses Geist and Geist Mono.

The hidden smoke test also drives the gallery with no repository, verifies that no Banian data directory is created, then checks a rejected subfolder followed by a successful root selection in a separate process. It substitutes the picker result only in capture builds. The test pairs a disposable local client, approves and revokes it, and checks that a stale save preserves the typed draft. It also exercises a failed background read followed by a fresh read without replaying the write.

## Native stack

[main.zig](src/main.zig) owns the window, focus and command queue. [core.zig](src/core.zig) owns each request, its response and background dispatch through Hub’s stable C ABI. [views.zig](src/views.zig) renders with [zgpui](https://github.com/roninjin10/zgpui) using AppKit, Metal and system text services. SQLite and system Git are still required. No Rust toolchain is needed. The existing local database and workspace protocol are unchanged.

Use `zig build run` for development or `zig build run -- --components` for the gallery. To test an alternate Hub build use `zig build test -Dcore=/absolute/path/to/libgrove.a`. Use matching library and CLI paths for both shell scripts. Only a capture build includes test input, screenshot and hidden-window options.

### Building for an earlier macOS version

A native build can inherit the build Mac’s OS version. When sharing with another Apple silicon Mac, target the older OS for **both** executables and the library. For example, to target macOS 26 from a newer Mac, run these commands in `desktop` after `./prepare-core.sh` has fetched the pinned checkout.

```sh
sdk="$(xcrun --sdk macosx --show-sdk-path)"
dest="$PWD/target/macos26"
args=(--sysroot "$sdk" --search-prefix /usr -Dtarget=aarch64-macos.26.0 -Doptimize=ReleaseSafe)
(cd target/hub && zig build grove "${args[@]}" --prefix "$dest/core")
zig build "${args[@]}" -Dcore="$dest/core/lib/libgrove.a" --prefix "$dest/ui"
GROVE_CLI="$dest/core/bin/grove" ./bundle.sh "$dest/ui/bin/Banian"
```

Check the `minos` entry with `otool -l` for both `target/Banian.app/Contents/MacOS/Banian` and `target/Banian.app/Contents/Helpers/grove`. The bundle is signed locally for testing.
