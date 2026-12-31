// Operational Git plumbing for the Banian repository only. No shell or client hooks.
import { execFile, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

export const project = "smithersai/banian"
export const downstream = "https://github.com/smithersai/banian.git"
const main = "refs/heads/main"
const exec = promisify(execFile)

export async function temp(use) {
  const dir = await mkdtemp(join(tmpdir(), "banian-host-"))
  try { return await use(dir) }
  finally { await rm(dir, { recursive: true, force: true }) }
}

export async function git(cwd, args, auth) {
  const env = {
    PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0", GIT_LFS_SKIP_SMUDGE: "1",
  }
  if (auth) {
    env.GIT_CONFIG_COUNT = "1"
    env.GIT_CONFIG_KEY_0 = "http.extraHeader"
    env.GIT_CONFIG_VALUE_0 = "Authorization: Basic " + Buffer.from(auth).toString("base64")
  }
  try {
    const { stdout } = await exec("git", ["-c", "http.followRedirects=false", "-c", "core.hooksPath=/dev/null",
      "-c", "pack.threads=1", "-c", "pack.windowMemory=8m", "-c", "gc.auto=0", ...args],
    { cwd, env, maxBuffer: 4 * 1024 * 1024, timeout: 120000 })
    return stdout.trim()
  } catch {
    throw Error("Git " + args[0] + " failed")
  }
}

export function parseRefs(text) {
  const refs = new Map()
  for (const line of text.split("\n")) {
    if (!line) continue
    const [oid, ref] = line.split("\t")
    if (!/^[a-f0-9]{40}$/.test(oid) || !ref?.startsWith("refs/heads/") || refs.has(ref)) {
      throw Error("unexpected ref, tag or object format")
    }
    refs.set(ref, oid)
  }
  return refs
}

export const same = (a, b) => a.size === b.size && [...a].every(([ref, id]) => b.get(ref) === id)
export async function tips(dir, url, auth) {
  return parseRefs(await git(dir, ["ls-remote", "--refs", url, "refs/heads/*", "refs/tags/*"], auth))
}

export async function clone(dir, url, auth, restore = false) {
  const repo = join(dir, "copy.git")
  // Bundles advertise HEAD by object ID. Multiple branches may share that
  // ID, so never infer the symbolic name when restoring a frozen snapshot.
  const options = restore ? ["--branch", "main"] : []
  await git(dir, ["clone", "-q", "--bare", "--no-local", ...options, url, repo], auth)
  const heads = parseRefs(await git(repo, ["for-each-ref", "--format=%(objectname)%09%(refname)"]))
  if (!heads.has(main) || await git(repo, ["symbolic-ref", "HEAD"]) !== main) throw Error("expected main")
  await git(repo, ["fsck", "--strict", "--no-dangling"])
  const commits = Number(await git(repo, ["rev-list", "--count", "--all"]))
  // Reject LFS pointer files anywhere in the history. This deployment only
  // transports Git objects and cannot reconstruct a separate LFS store.
  const objects = await git(repo, ["rev-list", "--objects", "--no-object-names", "--all", "--filter=blob:limit=1025"])
  if (objects) {
    const child = spawnSync("git", ["cat-file", "--batch"], {
      cwd: repo, input: objects + "\n", maxBuffer: 16 * 1024 * 1024, timeout: 30000,
      env: { PATH: process.env.PATH, HOME: repo, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    })
    if (child.status !== 0) throw Error("LFS inventory incomplete")
    if (child.stdout.includes(Buffer.from(" blob ")) &&
        /[0-9a-f]{40} blob \d+\nversion https:\/\/git-lfs\.github\.com\/spec\/v1/.test(child.stdout.toString("latin1"))) {
      throw Error("LFS migration requires a separate plan")
    }
  }
  return { repo, heads, commits }
}

export async function backup(source, filename) {
  await git(source.repo, ["bundle", "create", filename, "--branches", "HEAD"])
  await git(source.repo, ["bundle", "verify", filename])
  const refs = (await git(source.repo, ["bundle", "list-heads", filename])).split("\n")
  const head = source.heads.get(main) + " HEAD"
  if (!refs.includes(head) || !same(source.heads, parseRefs(refs.filter(line => line !== head)
    .join("\n").replaceAll(" ", "\t")))) throw Error("backup mismatch")
  await temp(async dir => {
    const restored = await clone(dir, filename, undefined, true)
    if (!same(restored.heads, source.heads) || restored.commits !== source.commits) throw Error("restore mismatch")
  })
  return createHash("sha256").update(await readFile(filename)).digest("hex")
}

export async function seed(source, url, credential) {
  const remote = await tips(source.repo, url, credential)
  if (same(source.heads, remote)) return "already published"
  if (remote.size) throw Error("refuse to import into a nonempty host")
  const specs = [...source.heads.keys()].map(ref => ref + ":" + ref)
  await git(source.repo, ["push", "--atomic", url, ...specs], credential)
  if (!same(source.heads, await tips(source.repo, url, credential))) throw Error("import differs")
  return "published"
}

// The S3 log is also the durable mirror queue. A remote with an extra ref,
// unrecorded commit, missing published branch or a mixture of generations stops sync.
export function publishedGeneration(snapshot, remote) {
  const refs = new Map()
  let generation = 0
  for (const entry of snapshot.entries) {
    generation++
    for (const { ref, new: next } of entry.updates) {
      if (!ref.startsWith("refs/heads/") || !next) throw Error("invalid mirror transaction")
      refs.set(ref, next)
    }
    if (same(refs, remote)) return generation
  }
  throw Error("downstream differs from every published generation")
}

export async function mirror(dir, snapshot, remote) {
  const current = await remote.read(dir)
  const before = publishedGeneration(snapshot, current)
  if (same(current, snapshot.refs)) return { before, after: before, outcome: "current" }
  const specs = []
  for (const [ref, next] of snapshot.refs) {
    const old = current.get(ref)
    if (old === next) continue
    if (old) await git(dir, ["merge-base", "--is-ancestor", old, next])
    specs.push(next + ":" + ref)
  }
  if ([...current.keys()].some(ref => !snapshot.refs.has(ref))) throw Error("ref deletion refused")
  let lost = false
  try { await remote.push(dir, specs) } catch { lost = true }
  if (!same(snapshot.refs, await remote.read(dir))) throw Error("mirror pending or divergent, compare refs before retry")
  return { before, after: snapshot.seq, outcome: lost ? "confirmed after lost reply" : "published" }
}

export function gitRemote(url, auth) {
  return {
    read: dir => tips(dir, url, auth),
    push: (dir, specs) => git(dir, ["push", "--atomic", url, ...specs], auth),
  }
}
