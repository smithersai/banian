# Develop Grove

Clone [Grove](https://github.com/smithersai/grove) and work from its root. No Smithers monorepo checkout is needed. The [web guide](web/README.md) describes pairing and the [desktop guide](desktop/README.md) covers the native build.

## Browser and website

Use Node 26 with npm, Python 3.10+, Git and Bun 1.4.1. CI pins Node in [.node-version](.node-version). Dependency installation and downloading Chromium require network access. The static build, local workspace and fixture tests require no Grove account.

```sh
npm ci --ignore-scripts
npm run build
python3 -m http.server 8080 --bind 127.0.0.1 --directory web/dist
```

Open [the workspace](http://127.0.0.1:8080/app/) and follow the [four-byte example](README.md#try-it). The [gallery](http://127.0.0.1:8080/components/) and [landing page](http://127.0.0.1:8080/) are part of the same build. Stop the server with Ctrl-C. A static server has no hosted pairing endpoint. Exercise that flow with the isolated Worker tests.

```sh
npx playwright install --only-shell chromium
npm test
```

If the browser executable is missing, repeat the Chromium install for the locked Playwright version. On Linux include `--with-deps` on a machine where you can install system packages. The tests use temporary repositories and synthetic credentials. `npm run test:live` explicitly tests the public site using disposable inputs. Keep that separate from normal CI.

## Mac

On Apple silicon with the [desktop prerequisites](desktop/README.md#build-and-verify), run these from the repository root.

```sh
cd desktop
./prepare-core.sh
cargo test --locked
./smoke.sh
./bundle.sh
```

The first command in the desktop directory fetches a public, [pinned Hub revision](desktop/hub-revision) and builds only its Grove CLI and static Zig library. No project data is sent to Hub. A clean existing checkout at the pin also works with `./prepare-core.sh /absolute/path/to/hub`. Cargo resolves dependencies in Cargo.lock. The packaged app opens local Git projects offline. It embeds its own UI and artwork. SFS is independently built and tested in [its repository](https://github.com/smithersai/sfs).

## Upgrading a checkout

The former Smithers site and Hub desktop paths have moved here. Make new UI edits here. Stop any preview, download unsaved browser work, and quit the Mac app before replacing the bundle. The Worker name, domains, storage identifiers, home directory and workspace format are unchanged by the move. Rebuild from a clean revision using the pinned versions. Never mix a CLI with a library from another revision. Keep the previous bundle and back up the private Grove home with all clients stopped before an upgrade. To revert this source move, restore the previous app bundle or web artifact. No database conversion is needed for this move.

For a core change, test the native UI against the candidate Hub library and CLI, land the backend in Hub, then update the full SHA in `desktop/hub-revision` and rerun the native tests here. Keep the backend compatibility job in Hub aligned with a tested Grove commit.

## Deployment

The public site is generated in `web/dist` and the Worker configuration lives in [web/alchemy.run.ts](web/alchemy.run.ts). Production deployments require the existing authorized Alchemy profile, deployment state and Cloudflare access. Build and run the full suite first. From `web`, use the existing stack and stage with `TREES_SITE_DOMAIN=grovefs.org ../node_modules/.bin/alchemy deploy --stage prod --profile ci-site`. Review the plan and stop on unexpected resource changes. Do not initialize a replacement stack. Verify the canonical, www and legacy domains, and run the public smoke tests from the repository root. A checkout or test never deploys.
