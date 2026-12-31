// Explicit operator entry point. No settings writes, credential issuance, or
// automatic creation of a new log when an existing one fails to load.
import { readFile, stat } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { setTimeout as sleep } from "node:timers/promises"
import { backup, clone, downstream, gitRemote, mirror, project, same, seed, temp, tips } from "./git.mjs"
import { loadHub } from "./hub.mjs"
import { checkGitHub, plan, verifyCI } from "./rules.mjs"

async function privateFile(path) {
  const file = await stat(path)
  if (!file.isFile() || (file.mode & 0o077) !== 0) throw Error("private file required")
  const value = (await readFile(path, "utf8")).trim()
  if (!value) throw Error("empty private file")
  return value
}

async function run() {
  const [command, file, output, ...extra] = process.argv.slice(2)
  if (command === "plan") return plan(Number(file))
  if (command === "ci") return verifyCI(file)
  if (!["seed", "inspect", "verify", "read-only", "serve", "sync"].includes(command) ||
      !file || extra.length || Boolean(output) !== (command === "seed")) {
    throw Error("usage: operate.mjs plan APP_ID or inspect|seed|read-only|serve|sync CONFIG [NEW_BACKUP_DIR]")
  }
  const config = JSON.parse(await readFile(file, "utf8"))
  if (config.repository !== project) throw Error("wrong project")
  const hub = await loadHub(config.hub)
  const storage = new hub.S3Storage({
    bucket: config.bucket, region: config.region,
    accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    sessionToken: process.env.AWS_SESSION_TOKEN,
  })
  const log = new hub.GitPushLog(storage, hub.gitProjectKey(project))
  const access = async frozen => {
    const token = await privateFile(config.installationTokenFile)
    const until = await checkGitHub(config, token, frozen, {
      receipt: JSON.parse(await readFile(config.auditFile, "utf8")),
      publicKey: await readFile(config.operatorPublicKeyFile),
    })
    return { auth: "x-access-token:" + token, until }
  }
  const inspect = () => hub.withGitSnapshot(log, async (_, state) => ({
    sequence: state.seq, heads: Object.fromEntries(state.refs),
  }))
  const sync = async () => {
    const { auth, until } = await access(false)
    const remote = gitRemote(downstream, auth)
    const result = await hub.withGitSnapshot(log, (dir, state) => mirror(dir, state, {
      read: remote.read,
      push: async (...args) => {
        if (Date.now() >= until) throw Error("audit expired")
        return remote.push(...args)
      },
    }))
    if (Date.now() >= until) throw Error("audit expired")
    return { ...result, until }
  }
  if (command === "inspect") return inspect()
  if (command === "sync") return sync()
  if (command === "verify") {
    const url = new URL(config.canonical)
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
        url.pathname !== "/v1/git/" + project + ".git") throw Error("invalid canonical address")
    const auth = "git:" + await privateFile(config.readerTokenFile)
    return temp(async dir => {
      const cold = await clone(dir, url.href, auth)
      const github = await tips(dir, downstream)
      const state = await inspect()
      if (!same(cold.heads, github) || !same(cold.heads, new Map(Object.entries(state.heads)))) {
        throw Error("host, mirror and log differ")
      }
      return { ...state, canonical: url.href, commits: cold.commits, ci: await verifyCI(state.heads["refs/heads/main"]) }
    })
  }
  const secret = await privateFile(config.keyFile)
  const policy = { repository: project, secret, readers: config.readers, maintainers: config.maintainers }
  if (![policy.maintainers, policy.readers].every(list => Array.isArray(list) &&
    list.every(a => typeof a === "string" && a.length)) || !policy.maintainers.length) {
    throw Error("explicit principal lists required")
  }
  if (command === "seed") {
    await access(true)
    const { mkdir, writeFile } = await import("node:fs/promises")
    const out = resolve(output)
    await mkdir(out, { mode: 0o700 })
    return temp(async dir => {
      const source = await clone(dir, downstream)
      const backupSha256 = await backup(source, resolve(out, "rollback.bundle"))
      const record = { ci: await verifyCI(source.heads.get("refs/heads/main")), heads: Object.fromEntries(source.heads), backupSha256, commits: source.commits }
      await writeFile(resolve(out, "source.json"), JSON.stringify(record, null, 2), { flag: "wx" })
      if (!same(source.heads, await tips(dir, downstream))) throw Error("source changed")
      await access(true)
      await log.create()
      const server = hub.gitHost(log, { ...policy, writable: true })
      try {
        await new Promise((ok, fail) => server.once("error", fail).listen(0, "127.0.0.1", ok))
        const remote = "http://127.0.0.1:" + server.address().port + "/v1/git/" + project + ".git"
        const auth = "git:" + await privateFile(config.seedTokenFile)
        await seed(source, remote, auth)
        await temp(async clean => {
          const cold = await clone(clean, remote, auth)
          if (!same(source.heads, cold.heads) || source.commits !== cold.commits) throw Error("cold clone mismatch")
        })
      } finally { server.close() }
      await access(true)
      if (!same(source.heads, await tips(dir, downstream))) throw Error("source changed during import")
      return record
    })
  }
  if (!Number.isInteger(config.port) || config.port < 1024 || config.port > 65535) throw Error("invalid port")
  const ready = await inspect()
  if (!ready.heads["refs/heads/main"]) throw Error("seed required")
  let writableUntil = 0
  const reconcile = async () => {
    const result = await sync()
    writableUntil = Math.min(result.until, Date.now() + 90000)
    return result
  }
  if (command === "serve") await reconcile()
  const server = hub.gitHost(log, { ...policy, get writable() { return Date.now() < writableUntil } })
  await new Promise((ok, fail) => server.once("error", fail).listen(config.port, "127.0.0.1", ok))
  console.log(JSON.stringify({ mode: command, port: config.port, ...ready }))
  if (command === "read-only") return
  // A crash can only lose a wakeup. Each pass reconciles from S3 and the
  // observed GitHub tips. Never retry an unverified mutation blindly.
  while (server.listening) {
    await sleep(60000)
    try { console.log(JSON.stringify(await reconcile())) }
    catch {
      writableUntil = 0
      console.error("Mirror pending. Writes paused. Inspect S3, GitHub refs and policy before resuming.")
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then(result => { if (result) console.log(JSON.stringify(result, null, 2)) }).catch(() => {
    console.error("Operation stopped. Check the configuration, Hub pin, service access and exact refs. Keep the current authority.")
    process.exitCode = 1
  })
}
