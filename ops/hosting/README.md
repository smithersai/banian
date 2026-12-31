# Hosting smithersai/banian

This is an opt-in deployment for this repository only. The current write remote is in [Contributing](../../CONTRIBUTING.md). Application startup, desktop builds and website releases never run these tools. GitHub Actions stays downstream. The Git service needs its own HTTPS origin and its own resources.

## Rehearse before changing anything

Use the Node release in [the version file](../../.node-version), Git with smart HTTP, and a clean [Hub checkout](https://github.com/smithersai/hub/commit/22570f1e8ca8a6ad577f7a9c84723699782cb9e1) at the revision in [hub.mjs](hub.mjs). Use Jujutsu for the Hub checkout. Run `npm ci --ignore-scripts` in its `grove/cloud` directory. Five source and lockfile hashes are checked on load. Keep the checkout and locked dependencies read-only to the service.

From the Banian root, set HUB to that checkout and BACKUP to a new directory on protected storage.

```sh
node --test checks/hosting.test.mjs
node ops/hosting/rehearse.mjs "$HUB" "$BACKUP"
```

The first check works offline. The rehearsal reads the public GitHub remote, checks default branch, objects, tags and LFS pointers, and writes a bundle and receipt. Only a loopback Hub and a disposable bare mirror receive pushes. The actual S3 client signs requests to an in-memory simulator using fixture credentials. It loses an index reply. A second host with no cache must clone every branch at its exact ID. A subsequent fixture push exercises an atomic mirror update, lost reply, retry and downstream drift. The public source must remain unchanged. If it advanced, take a new snapshot. The bundle preserves Git history, not permissions or settings.

## Live prerequisites

- A persistent, supervised Node process on approved infrastructure. Bind the adapter to loopback behind TLS. Pass only the exact Git path, Basic authorization and Git protocol headers. Disable request retries and caching at the proxy. Apply request, time, disk, process, memory and connection limits. Do not use the disposable Worker, a laptop, or the native SQLite cache as authority.
- One dedicated Amazon S3 general purpose bucket or scoped prefix. Hub uses `v1/<SHA-256 of smithersai/banian>/`. Grant GetObject and PutObject on its objects and ListBucket for missing-key detection. Require conditional writes as described in [Hub's storage decision](https://github.com/smithersai/hub/blob/22570f1e8ca8a6ad577f7a9c84723699782cb9e1/docs/s3-push-log.md). Keep policy, roles, keys, backup and audit receipts outside temporary storage. Use an approved role to supply AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_SESSION_TOKEN, and arrange a controlled restart before expiry. The read-only instance needs no write permissions.
- A trusted issuer of short-lived signed Hub tokens scoped to `smithersai/banian`. Reader and maintainer lists are explicit. Use a dedicated signing key and project-specific trust boundary. Supply private files readable only by the service. Rotate the installation token file atomically before expiry. Never put secrets in this repository, arguments or logs.
- One verified repository-only writer. This implementation supports a GitHub App installation limited to smithersai/banian with Contents write, Workflows write for workflow changes, and sufficient settings read access to inspect bypass lists. Prove it triggers both Actions jobs on a disposable target before cutover. An equivalent identity needs independent proof of exclusivity, scoped permissions and CI behavior plus a matching guard. A shared administrator, personal login or exemption covering every deploy key cannot establish this.
- Complete a separate trial against the approved provider and TLS path, including an interrupted index PUT, lost push reply, cache deletion, independent fresh clone, restore from the bundle and downstream failure. The local simulation alone cannot establish live durability. Stop if a required capability or limit is missing.

## One writer

1. Run `node ops/hosting/operate.mjs plan APP_ID` with the numeric GitHub App ID. Review the four GitHub rulesets. The command prints JSON only. Preserve existing protections and their IDs. The permanent history guard blocks deletion and force pushes for everyone. Only the App bypasses the all-branch creation and update restriction. The tag guard has no bypass. The separate temporary freeze also denies the App.
2. Prepare the destination and rollback path before changing live rules. Quiesce contributors, activate the freeze first, then the three permanent rules. Keep public Hub writes disabled. Verify that no previous writer, token, automation or queued push can write. Record the IDs. Check the exact frozen GitHub main has both successful Actions jobs.
3. Supply a private JSON config outside this checkout. Use absolute paths. The fields are `repository` (smithersai/banian), `hub`, `bucket`, `region`, `port`, `canonical` (the HTTPS Git URL), arrays `readers` and `maintainers`, `keyFile`, `seedTokenFile`, `readerTokenFile`, `installationTokenFile`, integer `app`, and `rules` with integer IDs `freeze`, `history`, `tags`, `writer`. Keep this file under change control. Never print the file contents.
4. Set CONFIG to this file. Run `node ops/hosting/operate.mjs seed "$CONFIG" "$NEW_BACKUP"` once on a fresh approved prefix. This verifies protections, takes another GitHub snapshot, records the rollback bundle, imports branches atomically through a private listener and independently clones them. Review the receipt. Reconcile interrupted operations with `inspect` and the saved source manifest. Never initialize over a lost index.
5. Run `node ops/hosting/operate.mjs read-only "$CONFIG"` behind the final TLS endpoint. Restart with an empty cache. Run `node ops/hosting/operate.mjs verify "$CONFIG"` from the trusted environment. It compares the authenticated cold clone, log and GitHub, then verifies the exact main's push workflow and both jobs. Stop and investigate any mismatch.
6. Keep Hub read-only while disabling just the temporary GitHub freeze. Confirm only the mirror identity can write, history rewrites remain blocked and direct writes are denied. Stop the read-only listener. Start exactly one supervised `node ops/hosting/operate.mjs serve "$CONFIG"` instance. It reconciles before accepting writes and once per minute thereafter. The S3 index is the durable mirror queue. The mirror can only advance from a complete recorded generation using an atomic fast-forward push. On uncertainty it rereads every ref. A failed pass stops new writes until successful reconciliation. Alert on process failure, paused writes or mirror lag.
7. Run `verify` again. Publish the exact verified address in [Contributing](../../CONTRIBUTING.md) through Hub as the first normal change. Confirm that the GitHub mirror matches, the direct GitHub write path remains blocked and both Actions jobs pass for that exact update before reopening contributor writes. Keep the original GitHub remote for read-only comparisons. Never change any other repository.

## Failure and rollback

Block and drain Hub writes first. Preserve the current S3 objects, configuration, GitHub refs and all receipts. Compare `inspect` with the mirror. If GitHub is a recorded prefix, use `sync` with the exclusive writer rules active. If history differs, stop and reconcile with a reviewed forward commit. Do not overwrite either side. A lost response is not proof that a push failed.

To return to GitHub, first verify it contains every acknowledged commit. Reapply the temporary freeze, stop both the host and mirror, revoke the mirror grant, and restore the recorded pre-cutover write policy while still frozen. Lift the freeze last. Announce one write remote. If S3 cannot be verified, keep both sides frozen. Restore a bundle in an empty location for comparison only. It cannot recover pushes made after its snapshot.

The host currently replays the entire log per request. Monitor cold clone latency, total history, memory and disk headroom. Hub limits individual packs to 32 MiB by default and the index to 8 MiB or 10,000 entries. Freeze before reaching those limits. No compaction or multi-project hosting is provided by this procedure.
