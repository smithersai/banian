# Develop Banian

Clone [Banian](https://github.com/smithersai/banian) and work from its root. No Smithers monorepo checkout is needed. The [web guide](web/README.md) describes pairing and the [desktop guide](desktop/README.md) covers the native build.

## Browser and website

### Preview a local edit

Use Node 26.5+ with npm (CI uses [.node-version](.node-version)) and Python 3.10+. In a fresh checkout, install just the runtime dependencies. This needs network access once. Skip the install if you already have the full dependencies.

```sh
npm ci --ignore-scripts --omit=dev
npm run preview
```

Open the printed **Workspace** link. Click **Choose a folder** and select [examples/seed](examples/seed). Follow the [four-byte example](README.md#try-it) from step 3. Download the edited file to a separate folder before closing the tab. Reopen both files on disk. The download should read `oak` and the original should still read `seed`.

The preview rebuilds the site, serves only `web/dist` on an available loopback port and prints gallery and home links too. Local editing works offline without a Banian account. Stop with Ctrl-C and rerun after changes. For a build without a server, run `npm run build`. Hosted pairing requires the Worker.

Run `npm run check:preview` for a quick offline check with the same dependencies. It rebuilds the site, checks the local server and exercises failed builds and recovery in temporary folders. Expect zero failures. No browser installation is required.

If a rebuild fails while generating pages or copying assets, the previous build stays in `web/dist`. An open preview can still show that older version. Save edits before reloading. If a dependency is missing after pulling changes, repeat the install above or the full install below, then rerun the check. For a disk space error, allow room for both the current site and its replacement.

### Run the full suite

The [Banian workflow](.github/workflows/grove.yml) queues web and Mac checks independently. Before release, verify both jobs passed on the same candidate commit. If a newer push superseded a pending job, check that the new commit contains the change and verify both jobs there.

Use Git and Bun 1.4.1 as well. Restore the full dependencies before running tests, including after a preview-only install. Downloading Chromium also requires network access.

```sh
npm ci --ignore-scripts
npx playwright install --only-shell chromium
npm test
```

If the browser executable is missing, repeat the Chromium install for the locked Playwright version. On Linux include `--with-deps` on a machine where you can install system packages. The tests use temporary repositories and synthetic credentials. `npm run test:live` explicitly tests the public site using disposable inputs. Keep that separate from normal CI.

## Mac

On Apple silicon with the [desktop prerequisites](desktop/README.md#build-and-verify), run these from the repository root.

```sh
cd desktop
./prepare-core.sh
python3 -I ../checks/local-source.py
zig build test
./smoke.sh
./bundle.sh
GROVE_TEST_BUNDLE=1 python3 -I ../checks/local-source.py MacAgent
```

The first command in the desktop directory fetches a public, [pinned Hub revision](desktop/hub-revision) and builds only its `grove` CLI and static Zig library. No project data is sent to Hub. A clean existing checkout at the pin also works with `./prepare-core.sh /absolute/path/to/hub`. Zig verifies the public [zgpui archive and content hash](desktop/build.zig.zon) on first build. To prepare an offline build, fetch both pins in advance and run `zig build --fetch` in `desktop`. Keep the Zig package cache, SDK, CLI and static library together for subsequent builds. The packaged app opens local Git projects offline. It embeds its own UI and artwork. SFS is independently built and tested in [its repository](https://github.com/smithersai/sfs).

The [Mac core check](checks/local-source.py) and [browser test](web/local-source.spec.mjs) use disposable projects with different committed, staged and working text. The Mac opens the commit and retains private edits across processes. The browser opens the working file. Both must leave all three Git states intact. The Python check runs offline without a window. Use `./smoke.sh` for the native UI.

### Verify which revision a check covers

Run `python3 -I checks/local-source.py -v` from the root after preparing the core. The test applies the Mac Changes patch to its Git parent through a temporary index and compares every file with the private export and the expected bytes. It checks two paths named `README.md`, a UTF-8 marker, CRLF endings and an untouched notice. The committed retry count is 2, the staged value is 7 and the working file says 9.

The test uses Git to look for `Retries: 3` in each captured tree. The first draft passes even after a second draft changes the count back to 2. The second draft fails. A different tree with an unrelated notice edit also passes, so retain the exact tree and parent alongside any result. Moving the branch to a new commit with identical files still invalidates a save against the old parent. The original private edit remains exportable.

This is an independent check of the pinned core. The Runs tab checks an archive of the selected commit and excludes private edits. The test needs no Docker, account, network or existing project and creates no review, check result or commit in your own repository.

For the [offline review and commit flow](local_review/README.md), use **Local review → Checks**. Both clients bind the approval, check and new Git branch to a private tree over a pinned parent. The ordinary Runs tab cannot approve a draft. The browser test starts and stops the local server twice. The Mac test exercises the bundled resources and CLI in a hidden WebKit window. Run `./review-smoke.sh` from `desktop` after bundling. The Mac CI bundle step also runs this test.

### Verify Mac agent access

The [Mac agent check](checks/local-source.py) runs against the pinned CLI in CI. The final command above repeats it against the signed helper inside the finished bundle. It simulates the owner's decisions in a temporary home and keeps the same MCP process open before approval, through a private edit and after disconnect. On the next visit after disconnect, the client needs fresh approval to continue from the saved edit. No account, network, model or GUI is needed. Check the [actual Mac controls](desktop/PAIRING.md) separately in a disposable project.

## Upgrading a checkout

For a clone of the former Grove UI repository, update the remote with `git remote set-url origin https://github.com/smithersai/banian.git`. No new checkout is required.

The former Smithers site and Hub desktop paths have moved here. Make new UI edits here. Stop any preview, download unsaved browser work, and quit the Mac app before replacing the bundle. The Banian.app bundle replaces Grove.app. The bundle ID, Worker name, storage identifiers, home directory and workspace format are unchanged. Download edits from old tabs before opening banian.ai. Browser state stays with its original origin. Rebuild from a clean revision using the pinned versions. Never mix a CLI with a library from another revision. Keep the previous bundle and back up the private Banian home with all clients stopped before an upgrade. To revert this source move, restore the previous app bundle or web artifact. No database conversion is needed for this move.

For a core change, test the native UI against the candidate Hub library and CLI, land the backend in Hub, then update the full SHA in `desktop/hub-revision` and rerun the native tests here. Keep the backend compatibility job in Hub aligned with a tested Banian commit.

## Deployment

### Verify the candidate and public files

Keep the full candidate commit and **Workspace SHA-256** from its successful GitHub Actions summary with the release record. Keep the same evidence for the rollback target. Build the exact revision with the locked dependencies. From the repository root, compare `node checks/release.mjs --digest` with the recorded value before switching traffic.

After an approved deployment or rollback, use the corresponding tested build and paste the 64-character digest from CI in place of `DIGEST`.

```sh
npm run verify:release -- DIGEST && npm run test:live
```

The first command checks the local digest before making any requests. It then compares the homepage, workspace entry page, workspace modules and CSS, and downloadable helper on all five production domains. It sends only public GET requests, follows no redirects and runs no downloaded code. Hold on a mismatch or a failed request. Check the reported URL against the release record. Keep tabs open and preserve unsaved edits.

The digest covers these static files. Check the Worker version and traffic assignment separately. The live browser suite uses disposable inputs and starts its local helper from the checkout.

### Publish with Alchemy

The public site is generated in `web/dist` and the Worker configuration lives in [web/alchemy.run.ts](web/alchemy.run.ts). Production deployments require the existing authorized Alchemy profile, deployment state and Cloudflare access. Build and run the full suite first. From `web`, use the existing stack and stage with `TREES_SITE_DOMAIN=banian.ai ../node_modules/.bin/alchemy deploy --stage prod --profile ci-site`. Review the plan and stop on unexpected resource changes. Do not initialize a replacement stack. Verify the canonical, www and legacy domains, and run the public smoke tests from the repository root. A checkout or test never deploys.
