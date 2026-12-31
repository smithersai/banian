# Banian web workspace and site

[Banian’s browser workspace](https://banian.ai/app/) ships to users and defines the product UX and behavior. This includes the onboarding experience the Mac app should match. The [homepage](https://banian.ai/) is a separate introduction and guided tour.

## Two interfaces, web first

Design and review changes on the web first. The web target is a standard TypeScript app. Today's implementation uses JavaScript modules and CSS. Start at [portal.js](portal.js), [workspace.mjs](workspace.mjs) and [browser.mjs](browser.mjs). The native app is a separate, optimized Zig and zgpui client over the Zig core. Its views are not the browser implementation. Parity is a goal to verify for each change.

From the repository root, follow the [preview setup](../DEVELOPMENT.md#preview-a-local-edit) or use an existing full install.

```sh
npm run preview
```

Open the printed **Workspace** link and choose [examples/seed](../examples/seed) for a disposable edit. The static server exercises unpaired onboarding and file editing. Run the [automated checks](#testing) for the local Worker, WebSocket and pairing paths. Use the shipping URL for final web review.

### Offline Git review

Run `npm run review -- --repo /path/to/project --open` from the repository root. This separate local browser workspace uses Git and Python. The hosted folder picker has no access to this helper. See [Local review](../local_review/README.md) for offline setup and checks.

### Example handoff to native

1. Capture the empty workspace at 1280 × 780 and 390 × 780 logical pixels. Use **Choose a folder** with keyboard and pointer. Expand **Advanced**, check public GitHub import, then collapse it. Capture both states. Check invalid input, recovery and focus. Repeat with an agent connected when relevant.
2. Open a disposable folder containing only README.md with the four UTF-8 bytes “seed” and no newline. Fork a branch and observe 4 B used and 4 B saved. Replace its text with “oak”. Expect 7 B used and 0 B saved. Switch back and confirm the original contents. Expand the meter and compare the breakdown.
3. After deployment, hand off the exact web commit and URL, screenshots, dimensions, inputs and outcomes to the [native owner](../desktop/README.md). Repeat the scenario at comparable window sizes. Compare layout, wording, controls, transitions, focus, errors and state changes side by side. Report unsupported steps as gaps.
4. Record the reason for each intentional difference, such as a native folder picker, persistent local work, Git permissions or a different storage scope. Keep native performance and OS integration. Differences in capability do not justify unrelated design drift.

## Public project

The homepage star and documentation header lead to [smithersai/banian](https://github.com/smithersai/banian). Its README contains the first browser exercise and links to the implementations. Keep the four-byte example aligned with the browser workspace. Verify the public README and links without signing in before changing the destination. SFS installation, implementation and benchmark links belong to [smithersai/sfs](https://github.com/smithersai/sfs).

## Site files

| To change | Edit |
| --- | --- |
| Words and numbers | [content.mjs](content.mjs) |
| The prompt | [prompt.txt](prompt.txt) |
| The docs | [../docs](../docs) |

The numbers come from [`bench/results.md`](https://github.com/smithersai/sfs/blob/main/bench/results.md) in that repository. Change both together. The page says what Banian costs in time beside what it saves in disk. Keep it that way.

Only the manual quickstart installs the pinned revision in `content.mjs`. Before changing that revision, check that its `macOS workspace` workflow passed. The hosted connection prompt requests only the project’s remote MCP configuration and browser OAuth. It never contains executable code or private credentials.

The docs share the [local theme](./theme) shell and typography. Screenshots go to `screenshots/`, which is not committed.

Give each new guide a distinct title and description in `guidePreviews` in [content.mjs](content.mjs).
The static build uses them for the page and its Open Graph preview. It lists the canonical homepage
and guides in `web/dist/sitemap.xml` and writes the sitemap address to `web/dist/robots.txt`.
After `npm run build`, check both files locally. The workspace and component gallery stay out of
the sitemap. Generation needs no network, account or visitor data.

[Banian](https://banian.ai) deploys via [alchemy.run.ts](alchemy.run.ts) with
`TREES_SITE_DOMAIN=banian.ai`. The same Worker serves www.banian.ai, grovefs.org, www.grovefs.org
and trees.smithers.sh. Keep the Worker and stack IDs stable. Preserve the original
origins for open tabs and invitations. The local helper must explicitly allow
each production origin. Re-download it before pairing on the new site.

Run `node web/cards.mjs` after changing the lead, tree mark or forest art.
Commit the generated social card, touch icon and 1024 px Mac icon in `art/`. Banian serves the link preview and home screen icon itself.

## Testing

Run the same checks as the Banian workflow from the repository root after
installing the dependencies with `npm ci --ignore-scripts`. Install Chromium once per Playwright version.

```sh
npx playwright install --only-shell chromium
bash web/check.sh
```

The check builds the site, requires 100% line, branch and function coverage in
`agent.mjs`, `oauth.mjs` and `storage.mjs`, and exercises the comparison script in temporary Git
repositories. Chromium tests cover the homepage, pairing and browser workspace.
They use a local Worker, temporary signing keys and disposable files. The workspace
tests control GitHub responses to reproduce delays and errors without network access.

The signed-out test follows **Connect agent** → **Open workspace without an agent**
and exports a local edit while online. The direct workspace test goes offline after
loading and reconnects for a reload. Both check for unexpected HTTP requests and
WebSockets, including same-origin account, billing and pairing calls. The live
checks allow Cloudflare performance reporting and check it for fixture markers.

The offline download recovery test runs at 1280 and 390 px. Chromium denies the
first download and must report cancellation with an empty export folder. The test
then allows a retry without retyping, closes the tab and reopens both folders in
fresh browser sessions. The exported `note.txt` must contain exactly `oak` and
the original exactly `seed`. To check the operating system's save dialog on a
release candidate, enable prompting for a download location and repeat the
[four-byte example](../README.md#try-it) offline after loading the app. Cancel
the first prompt, verify the edit is still present, then save to a separate
folder and repeat the file checks. Keep the tab open if the save fails.

[repeat-use.spec.mjs](repeat-use.spec.mjs) selects the same disposable project
in two fresh browser profiles. Each visit goes offline after loading the app,
edits a different file on a fork and saves it outside the project. After each
visit the test checks the originals on disk and reopens every export in a fresh
profile. These individual downloads use distinct filenames. Whole-project
recovery requires a separate check for the complete tree and duplicate filenames.

After a build, the first command runs the local Playwright suite. The second
checks the public workspace, gallery and local helper with disposable inputs.
Neither command needs a live account. The byte preservation checks go offline before
selecting a folder. Require exact bytes for the original, parent, edited and
reverted files, including the UTF-8 byte order mark and mixed line endings.
Hold rollout if any comparison fails.

```sh
npx playwright test --config web/playwright.config.mjs
npm run test:live
```

## Forest homepage

The Effect UI shell renders all five chapters and the agent picker at build time.
[story.mjs](story.mjs) holds the chapter text and controls. [forest.js](forest.js)
draws windblown seeds and a branching mask over the paintings in [art](art/).
[shoal.js](shoal.js) draws fish, moving light and bubbles in the first chapter.
[forest.css](forest.css) sets the layout, including a separate portrait composition.
Newsreader and its license come from [the bundled font directory](./theme/newsreader).
[diagrams.mjs](diagrams.mjs) draws the SVG stems, moving highlights, folders
and fern fronds around the painted sprites. The frond lengths use the measured
bytes in [content.mjs](content.mjs). All assets are served locally. The page is silent.

Open the **Home** link printed by `npm run preview`. Watch seeds reach the banks and the
forest grow. Click or tap the painting to scatter seeds. Scroll partway down and
back up to see the pond blend into the underwater scene. Follow **Scroll to explore**
to see file systems bloom on a laptop, in the cloud and in a browser. Scroll on
for shared files, the three-agent disk comparison and native Git worktrees. Move the pointer through a school of
fish or tap the water. Ripples spread, bubbles rise and nearby fish dart away
before returning to the school. The pause button in the water stops motion
throughout the page.

Choose **Edit utils.ts** to split the roots, then **Undo edit** to share the
file again. This changes the illustration only. The last forest scene has the quickstart and another
**Connect agent** button. With reduced motion, the finished painting and text
appear immediately. Without JavaScript, the agent guide and chapters still work.

## Agent pairing

**Connect agent** shows two explicit options. Opening the picker starts neither a local connection nor a new hosted session. The public [setup guide](../docs/mcp.md) covers prerequisites, consent and recovery.

### Agent on this computer

Download the helper or use your existing copy. Paste the instructions into your agent, enter its port and compare the code before approval. If your agent already has an invitation, choose **I have a port number** to skip setup. Use **Back** to revisit instructions. A local model is needed for offline inference.

[grove-local.mjs](grove-local.mjs) is a single reviewed file, served unchanged. Use Bun 1.4.1 and a client with stdio MCP support. Invoke it in a trusted directory. The helper has no imports, subprocesses or file APIs. The OS still grants the Bun process ordinary user privileges. Local pairing is a limited presentation channel, separate from a native file agent. Only the MCP client has the subprocess's stdio pipe. No private header, OAuth credential or file selection is needed.

Only start_local_pairing binds an ephemeral port on 127.0.0.1. One request from an allowed Banian origin with the exact host, path and WebSocket subprotocol can claim that listener. Origin validation protects browser use. The trust boundary includes the local computer and agent process. The short public code lets the user compare both ends. It cannot be presented to obtain a grant. Approval is bound to that socket. A declined, expired or closed socket needs a new invitation. The server checks expiry at each action. The browser independently restricts messages to known sections and short plain captions. No storage, file, branch, repo or account context is included. A local model is needed to keep the agent's own traffic offline.

### Banian Cloud

**Banian Cloud** offers the [hosted prompt](prompt.txt). The agent adds
[the remote server](https://grovefs.org/mcp) to the project and opens its
built-in browser login. See the [setup guide](../docs/mcp.md). The public
[agent guide](https://banian.ai/llms.txt) works without an account.

WorkOS Connect issues access tokens for the exact resource
`https://grovefs.org/mcp`. In Banian production, enable Client ID Metadata
Documents and Dynamic Client Registration. Use that URI as the default resource
for clients that omit the resource parameter. [oauth.mjs](oauth.mjs) serves
protected resource metadata at the root and MCP path and verifies each request
against the pinned AuthKit issuer and JWKS. The client manages OAuth credentials.
Login alone grants no control over a tab or its files.

1. The browser keeps a tab credential in session storage. The invitation in
   the prompt identifies this tab and grants no access. For a new tab the
   authenticated `create_grove_session` tool returns a single-use browser link
   that must be claimed within three minutes.
2. The agent requests approval with `connect_grove` for an existing invitation.
   Either direction returns a tab ID and comparison code. The user compares
   the codes and selects **Approve match**. Requests expire in three minutes.
3. The agent passes `tab` to `get_grove_state` and subsequent tools. The panel
   closes when the pairing is confirmed. **Agent connected** reopens controls.
   The Worker binds the tab to a digest of the OAuth user, client, organization
   and consent. A renewed access token for that grant keeps working.
4. **New invite** revokes existing approval. **Disconnect** ends the tab
   session. Sessions expire after 24 hours. To revoke OAuth separately, use the
   MCP client's logout control. Refresh tabs using older prompts before pairing.

Run the integration test locally after building the site. Miniflare uses an
ephemeral test signing key and intercepts only the verification key request.
No live account or application credentials are needed.

```sh
node --test web/pairing.browser.mjs
```

Ship the Worker and generated assets together. The build uses the agent marks
in `apps/patterns-site/site` alongside the shared fonts and site shell.

## Browser storage

Read [Storage and sharing](../docs/storage.md) before changing workspace behavior. Keep the tab meter, optional agent estimate and Hono disk benchmark separate. [storage.mjs](storage.mjs) counts references on import, fork and replacement. Only the selected preview and edits supply bytes for local identity matching. Never send file identities, paths, contents or tab totals with connection state. Exercise offline, paired and unpaired flows with disposable projects.

## Optional repo estimate

After hosted pairing, the agent may offer a read-only comparison. Approval covers running
the reviewed [compare.py](compare.py) in the chosen Git repo and sending the
result to that tab. Run with Python 3.9+ and Git. Use `--anonymous` for numbered
labels. The script uses local Git metadata, never switches branches and makes
no network requests.

The check uses the current branch, then recent local checkouts, then recently
committed local branches, up to three. One branch models three agents starting
from the same snapshot. `fullBytes` sums committed blob sizes across those
snapshots. `sharedBytes` counts each distinct blob once. The difference estimates
the potential savings in file content. Physical disk allocation, Git storage,
uncommitted changes, dependency installs and build outputs are outside this
comparison. The original Hono result is a separate benchmark.

Only hosted, paired agents can call `show_repo_estimate`. The Worker validates and
relays up to three labels and the two byte counts to the live browser. The
results stay out of durable and browser storage. **Clear result**, reloading,
creating a new invite or disconnecting restores the Hono example.

Run `python3 -I web/compare.test.py` for a disposable Git fixture.
The browser tests cover display and reset. The integration test also checks
permission and input bounds using synthetic data.

## Browser workspace

After pairing, either **Enter Banian** button or the paired `enter_grove` tool opens
`/app/`. The camera passes through the canopy. Reduced motion skips the transition.
Use the small **Agent connected** control to manage the session. A paired guide
can scroll to a chapter, add a temporary plain-text caption with
`show_subtitle`, or dismiss it with `clear_subtitle`. Captions are capped at 180
characters. Account data and file contents do not cross the pairing channel.

Open [/app/](https://banian.ai/app/) directly, or select **Open workspace
without an agent** in the connection panel. The browser workspace starts without
a login or a paired agent. **Connect agent** is also available inside it.

The browser workspace loads without calling an identity provider. GitHub and
email login appear during the agent's OAuth flow, outside the workspace.

The browser preview reads local files selected by the user or a public repo
from GitHub. Forks share unchanged file objects in memory. Edits replace a
single object in the active branch and can be downloaded. Closing or refreshing
the tab discards the workspace. **Choose a folder** opens the local picker immediately.
**Advanced** reveals the optional public GitHub import. Cloud access remains separate from this preview.

### Keep a browser edit

For each version you want to keep, select its branch and file. Choose **Download file**,
save it outside the original folder and open the copy to verify it. If you cancel or
the file is missing, leave the tab open and try again. The browser doesn’t tell
Banian whether a download finished.

Try this offline after loading the workspace. Edit a file on a fork, start a download,
then try reloading. In browsers that show a warning, choose to stay and check the
edit is intact. The warning applies across branches until you revert every edit or
confirm discarding the workspace in **Projects**. Some browsers can close a tab
without warning. Banian keeps no recovery copy after the tab closes.

**Download file** exports the selected version. An unedited download keeps the
original bytes. UTF-8 edits keep the byte order mark, if present, and the line
endings on unchanged lines. Extra lines use the first line ending in the file,
or LF for a single line with no ending. To check, fork a file containing
`Nte\r\nKeep\r\n` (11 bytes), insert `o` after `N`, and download to a separate
folder. Expect `Note\r\nKeep\r\n` (12 bytes) and the original 11 bytes on disk.

For a partial undo check, open a UTF-8 file with a byte order mark and
`Code\r\nOne\nTwo\rThree`. Insert `!` after `Code`, remove the whole `One` line
including its line break, then undo just the deletion. Both the file and the
extracted ZIP entry should be 23 bytes with the original LF after `One`.
The browser handles undo while editing. Switching files or closing the tab
does not save an undo history.

### Keep a local branch as a project

Open **Choose a folder**. On the branch you want to keep, choose **Download branch ZIP**.
The ZIP contains every file the picker supplied for this branch, including hidden
and ignored files, except `.git`. Check the folder for private files before sharing
any copy. Search filters don’t limit the export. The archive keeps relative paths
and file bytes, including binary files. It omits empty folders, permissions, Git
history, other branches and Mac workspace state.

Check the suggested ZIP name in the download message. Within one workspace,
branches that would share a filename get distinct names in creation order.
For example, `fix/api` and `fix-api` become `banian-fix-api.zip` and
`banian-fix-api~2.zip`. Retrying the same branch suggests the same name.
Your browser may add a number if the file already exists.

Extract the ZIP into a new folder outside the source. Open that folder in a fresh
browser workspace and verify the files before closing your edited tab. It starts
as a new `main` branch. Canceling a download leaves the edits in the first tab.
Retry there. If any file is unreadable, check that the source is still available.
The browser builds the ZIP in memory for up to 128 MiB of file content. For larger
projects, use **Download file** for each edit you need to keep.

If names differ only by letter case or Unicode normalization, extraction can
merge files or folders even when the ZIP contains both. Banian warns about
common conflicts without renaming entries. Keep the ZIP, extract to a new
folder on a filesystem that supports both names and check each path and its
contents before closing the tab. A matching file count alone can miss merged
folders. Identical filenames in unrelated folders are fine.

The loaded workspace works offline without an account or uploads. This action is
unavailable for GitHub previews. To check it, edit `guide/README.md` and
`api/README.md` differently on a fork, leaving `NOTICE.txt` alone. Verify all
three paths in the extracted copy, make another change there, then verify the
second copy and both earlier folders independently.

## Shared productivity controls

Browse [Banian components](https://banian.ai/components/) without an account. See [usage, tokens and inventory](CONTROLS.md). After building the site, the same server as /app/ also serves /components/. Use the real application for workflow review. The example gallery is self-contained.

Web-first review applies to shared productivity experiences. The homepage illustrations are web artwork. The future multiplayer 3D world is native-only. In engine research compare native hardware coverage, frame times, visual fidelity, memory, download size, tooling and integration with the native app. No browser target or in-browser switch is planned. No engine decision is recorded here.

### Import and read recovery

The 1 MB preview limit applies to imported files. If an edit grows beyond 1,000,000 bytes, you can still switch branches, return to that edit and download it offline in the same tab. Save the download separately and open it in a local editor before closing the tab. Importing that larger file again is subject to the same preview limit.

When you fork, switch branches or edit an open text file, Banian keeps its loaded source bytes in this tab. Other branches using that version can still open it if the local file changes or GitHub goes offline. Unread files still need their source. Save downloads before closing the workspace.

To check, fork with `guide/README.md` open. Edit `api/README.md` on the fork, then change the same file outside Banian. The parent should show the original API text and the fork should show your edit. Extract each branch ZIP separately and check both README paths. The outside change should remain on disk.

**Choose a folder** reads previews locally. **Advanced** sends the public repository name and requests the tree and selected files directly from GitHub without credentials. Banian never pushes your edits.

An open GitHub workspace keeps the 16 most recently previewed text versions in memory. Two paths pointing to the same Git blob share one copy until edited. You can switch back to either path offline. Unread or evicted versions need a connection unless an edit or branch snapshot already holds the bytes. Closing the project or reloading drops the previews. Download your edits first.

If the returned version or byte count disagrees with GitHub’s metadata, editing and download stay disabled for that file. Select **Try again** without reimporting. To verify, run `npx playwright test --config web/playwright.config.mjs github-preview.spec.mjs` after building. This uses simulated responses and requires no GitHub account.

[github.mjs](github.mjs) distinguishes network, request limits, public visibility and service errors. Display only known causes. GitHub may return a 404 for a repository unavailable to anonymous users. Show the later applicable reset or retry time in local time when exposed. Never copy a response body into the page. The tests in github.test.mjs and workspace.spec.mjs simulate failed public requests and lost local access, then check retry, privacy and intact edits.

## Local-first checklist

For every feature, explain connectivity and data use before opt-in. Document the mode, prerequisites, transfer, offline behavior and recovery test. Keep shared productivity UX web first and preserve the native client's platform capabilities.

| Feature and prerequisites | What leaves the device | Offline and verification |
| --- | --- | --- |
| Browser shell and component gallery | Static page and asset requests on first load. Production hosting may also collect page performance metrics. | Load /app/ first. No offline cold start is promised. Run components.spec.mjs and workspace.spec.mjs. |
| User-selected folder, edits, forks, storage meter and individual downloads | No selected files, edits, paths or totals sent by Banian | Work in the loaded tab without login or pairing. Check folder selection, failed local reads and edits offline. Save downloads before reloading. |
| Optional public GitHub import | Anonymous owner, repository, tree and selected blob requests directly to GitHub. No edits or Banian credential. | Network needed for new reads. Check offline reuse, retry and import isolation in github-preview.spec.mjs and access failures in workspace.spec.mjs. |
| Agent on this computer | After downloading the helper, the only Banian pairing traffic is between the same machine's tab and stdio helper. No model is bundled. | Requires a trusted desktop, Bun, a local MCP client and browser loopback permission. Test with local.spec.mjs. No cloud fallback. |
| Banian Cloud pairing | Banian handles hosted invitations, OAuth, tab state and guide actions. Repo estimate labels and sizes require separate permission. | Needs the relay and sign-in. The open workspace remains usable when disconnected. Run pairing.browser.mjs and pairing.spec.mjs with local credentials. |
| Agent or model provider | An external provider may receive conversation and tool context under the client's settings. | Choose a fully local agent and model for offline inference. Pairing tests use a local client without a model. |
| Remote Git, collaboration and sync | Optional network operations use the selected remote or authorized service. The browser preview has no branch publishing or team sync. | Local forks never require a remote. Verify isolation and the absence of uploads with disposable fixtures. See [Storage](../docs/storage.md) for other clients. |

Use the built [helper](grove-local.mjs) with a supported desktop browser at a production HTTPS origin. This version accepts banian.ai, www.banian.ai, grovefs.org, www.grovefs.org and trees.smithers.sh. The plain HTTP development server is for workspace work. The local MCP tests serve the build at the exact HTTPS origin inside an isolated browser context. Do not relax the origin check for testing. Run from the repo root with Bun on PATH.

```sh
node web/build.mjs
npx playwright test --config web/playwright.config.mjs local.spec.mjs
GROVE_LIVE=1 npx playwright test --config web/playwright.config.mjs local.spec.mjs
```

The second test run loads public assets into a new browser context and uses the local reviewed helper. Both runs deny hosted session and auth requests, use normal browser permission handling and exercise real loopback traffic. The loaded workspace works without cloud services. A first transition from the marketing page may still require fetching the workspace assets. Chromium is covered. Test other browsers before claiming support.
