// Reads the public source only. All writes go to a private loopback host,
// temporary repositories, in-memory object storage or the chosen new backup.
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"
import { mkdir, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { backup, clone, downstream, git, gitRemote, mirror, project, same, seed, temp, tips } from "./git.mjs"
import { loadHub, revision } from "./hub.mjs"

function disposableS3() {
  const objects = new Map()
  let lost = 0
  return {
    lost: () => lost,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      const record = objects.get(pathname)
      assert.ok(request.headers.has("authorization"))
      if (request.method === "GET") {
        if (!record) return new Response("<Error><Code>NoSuchKey</Code></Error>", { status: 404 })
        return new Response(record.bytes, { headers: { etag: record.etag } })
      }
      assert.equal(request.method, "PUT")
      if (record ? record.etag !== request.headers.get("if-match") : request.headers.get("if-none-match") !== "*") {
        return new Response(null, { status: 412 })
      }
      const bytes = new Uint8Array(await request.arrayBuffer())
      const hash = createHash("sha256").update(bytes).digest("hex")
      assert.equal(hash, request.headers.get("x-amz-content-sha256"))
      const etag = '"' + hash + '"'
      objects.set(pathname, { bytes, etag })
      if (pathname.endsWith("index.json") && record && !lost) {
        lost++
        throw Error("simulated loss of the publication reply")
      }
      return new Response(null, { headers: { etag } })
    },
  }
}

async function listen(server) {
  await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok))
  return "http://127.0.0.1:" + server.address().port + "/v1/git/" + project + ".git"
}

export async function rehearse(root, sourceURL, out) {
  const hub = await loadHub(root)
  const bucket = disposableS3()
  const open = () => new hub.GitPushLog(new hub.S3Storage({
    bucket: "banian-rehearsal", region: "us-east-1", accessKeyId: "fixture",
    secretAccessKey: randomBytes(32).toString("hex"), fetch: bucket.fetch,
  }), hub.gitProjectKey(project))
  const secret = randomBytes(32).toString("hex")
  const policy = { repository: project, readers: [], maintainers: ["fixture"], secret, writable: true }
  const auth = "git:" + hub.signAuthToken(secret, {
    actor: "fixture", iatMs: Date.now(), expMs: Date.now() + 300000, repos: [project],
  })
  await mkdir(out, { mode: 0o700 })
  return await temp(async dir => {
    const source = await clone(dir, sourceURL)
    const bundle = join(out, "rollback.bundle")
    const digest = await backup(source, bundle)
    const log = open()
    await log.create()
    const first = hub.gitHost(log, policy)
    try {
      const url = await listen(first)
      await assert.rejects(tips(dir, url))
      await seed(source, url, auth)
      assert.equal(bucket.lost(), 1)
      assert.equal((await log.read()).seq, 1)
    } finally { first.close() }

    const second = hub.gitHost(open(), policy)
    try {
      const url = await listen(second)
      assert.equal(await seed(source, url, auth), "already published")
      await temp(async scratch => {
        const cold = await clone(scratch, url, auth)
        assert.ok(same(cold.heads, source.heads))
        assert.equal(cold.commits, source.commits)
      })
      // Restore the GitHub stand-in solely from the backup. Write a new
      // synthetic commit only to the isolated Hub and this stand-in.
      const copy = join(dir, "mirror.git")
      await git(dir, ["clone", "--quiet", "--bare", "--branch", "main", bundle, copy])
      assert.equal(await git(copy, ["symbolic-ref", "HEAD"]), "refs/heads/main")
      assert.equal(await git(copy, ["rev-parse", "HEAD"]), source.heads.get("refs/heads/main"))
      const remote = gitRemote(copy)
      assert.ok(same(await remote.read(dir), source.heads))
      const parent = source.heads.get("refs/heads/main")
      const tree = await git(source.repo, ["rev-parse", parent + "^{tree}"])
      const next = await git(source.repo, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
        "commit-tree", tree, "-p", parent, "-m", "Disposable fast-forward"])
      await git(source.repo, ["push", url, next + ":refs/heads/main"], auth)
      const sync = target => hub.withGitSnapshot(open(), (repo, snapshot) => mirror(repo, snapshot, target))
      let writes = 0
      const lost = await sync({ read: remote.read, push: async (repo, specs) => {
        writes++
        assert.ok(specs.every(s => !s.startsWith("+")))
        await remote.push(repo, specs)
        throw Error("simulated lost downstream reply")
      } })
      assert.equal(lost.outcome, "confirmed after lost reply")
      assert.equal((await sync(remote)).outcome, "current")
      assert.equal(writes, 1)
      assert.equal((await remote.read(dir)).get("refs/heads/main"), next)
      await git(copy, ["update-ref", "refs/heads/unexpected", parent])
      await assert.rejects(sync(remote), /downstream differs/)
      assert.equal((await remote.read(dir)).get("refs/heads/unexpected"), parent)
      assert.equal((await open().read()).seq, 2)
      assert.ok(same(source.heads, await tips(dir, sourceURL)))
      const receipt = {
        timestamp: new Date(), hub: revision, branches: Object.fromEntries(source.heads), commits: source.commits,
        backupSha256: digest, restoredHead: "refs/heads/main", storage: "Hub S3 adapter with simulated conditional object store",
        mirror: "disposable bare repository", coldCloneExact: true, unsignedReadDenied: true,
        lostIndexReply: bucket.lost(), mirrorOutcome: lost.outcome, mirrorReplay: "current",
        downstreamDrift: "blocked", upstreamUnchanged: true,
      }
      await writeFile(join(out, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" })
      return receipt
    } finally { second.close() }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, out, ...extra] = process.argv.slice(2)
  if (!root || !out || extra.length) throw Error("usage: node rehearse.mjs HUB NEW_BACKUP_DIRECTORY")
  console.log(JSON.stringify(await rehearse(root, downstream, resolve(out)), null, 2))
}
