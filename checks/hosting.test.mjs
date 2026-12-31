import assert from "node:assert/strict"
import { join } from "node:path"
import test from "node:test"
import { backup, clone, git, gitRemote, mirror, parseRefs, project, publishedGeneration, same, temp } from "../ops/hosting/git.mjs"
import { checkGitHub, plan, requireRule, verifyCI } from "../ops/hosting/rules.mjs"

const main = "refs/heads/main"
const other = "refs/heads/team/demo"
const first = "a".repeat(40)
const second = "b".repeat(40)
const snapshot = (a, b) => ({
  refs: new Map([[main, b], [other, a]]), seq: 2,
  entries: [{ updates: [{ ref: main, new: a }, { ref: other, new: a }] }, { updates: [{ ref: main, new: b }] }],
})

test("only complete, recorded downstream generations can fast-forward", () => {
  const log = snapshot(first, second)
  assert.equal(publishedGeneration(log, new Map([[main, first], [other, first]])), 1)
  assert.equal(publishedGeneration(log, log.refs), 2)
  for (const refs of [new Map(), new Map([[main, first]]), new Map([[main, first], [other, second]]),
    new Map([...log.refs, ["refs/heads/extra", first]])]) {
    assert.throws(() => publishedGeneration(log, refs))
  }
  assert.throws(() => parseRefs(first + "\trefs/tags/v1"))
  assert.throws(() => parseRefs(first + "\t" + main + "\n" + first + "\t" + main))
})

test("atomic downstream push reconciles lost replies, rejects rewinds and restores a rollback bundle", () =>
  temp(async dir => {
    const source = join(dir, "source")
    await git(dir, ["init", "-q", "-b", "main", source])
    const commit = async () => {
      await git(source, ["-c", "user.name=Fixture", "-c", "user.email=test@example.invalid",
        "commit", "-qm", "fixture", "--allow-empty"])
      return git(source, ["rev-parse", "HEAD"])
    }
    const a = await commit()
    await git(source, ["branch", "team/demo"])
    const frozen = await clone(dir, source)
    const bundle = join(dir, "backup.bundle")
    assert.match(await backup(frozen, bundle), /^[a-f0-9]{64}$/)
    const dest = join(dir, "restored.git")
    assert.equal(await git(dir, ["bundle", "list-heads", bundle, "HEAD"]), a + " HEAD")
    await git(dir, ["-c", "init.defaultBranch=master", "clone", "--bare", "--branch", "main", bundle, dest])
    assert.equal(await git(dest, ["symbolic-ref", "HEAD"]), main)
    assert.equal(await git(dest, ["rev-parse", "HEAD"]), a)
    const remote = gitRemote(dest)
    assert.ok(same(await remote.read(dir), frozen.heads))
    const b = await commit()
    const log = snapshot(a, b)
    await assert.rejects(mirror(source, log, { read: remote.read, push: async () => { throw Error() } }), /pending/)
    let count = 0
    const dropped = {
      read: remote.read,
      push: async (repo, specs) => {
        count++
        assert.deepEqual(specs, [b + ":" + main])
        await remote.push(repo, specs)
        throw Error("lost response")
      },
    }
    assert.equal((await mirror(source, log, dropped)).outcome, "confirmed after lost reply")
    assert.equal((await mirror(source, log, dropped)).outcome, "current")
    assert.equal(count, 1)
    const rewind = { ...snapshot(b, a), refs: frozen.heads, entries: [
      { updates: [{ ref: main, new: b }, { ref: other, new: a }] }, { updates: [{ ref: main, new: a }] },
    ] }
    await assert.rejects(mirror(source, rewind, dropped), /merge-base/)
    assert.equal(count, 1)
    assert.ok(same(await remote.read(dir), log.refs))
  }))

test("the mirror app cannot bypass deletion or non-fast-forward protection", async () => {
  const rules = plan(42)
  const config = { app: 42, rules: { history: 1, writer: 2, tags: 3, freeze: 4 } }
  const actual = rule => ({ ...rule, source_type: "Repository", source: project })
  const rows = [null, actual(rules.history), actual(rules.writer), actual(rules.tags), actual(rules.freeze)]
  const get = async url => Response.json(url.includes("/installation/") ?
    { total_count: 1, repositories: [{ full_name: project }] } : rows[Number(url.split("/").pop())])
  await checkGitHub(config, "fixture", true, get)
  await assert.rejects(checkGitHub(config, "fixture", false, get), /freeze/)
  rows[4].enforcement = "disabled"
  await checkGitHub(config, "fixture", false, get)
  await assert.rejects(checkGitHub(config, "fixture", true, get), /freeze/)
  for (const change of [{ bypass_actors: rules.writer.bypass_actors }, { bypass_actors: undefined },
    { enforcement: "evaluate" }, { rules: [{ type: "deletion" }] }, { source: "team/elsewhere" },
    { conditions: { ref_name: { include: ["~ALL"], exclude: [main] } } }]) {
    assert.throws(() => requireRule({ ...rows[1], ...change }, rules.history))
  }
  rows[2].bypass_actors[0].actor_id = 17
  await assert.rejects(checkGitHub(config, "fixture", false, get), /mirror only/)
})

test("web and Mac success must both refer to the exact mirrored main", async () => {
  const run = { id: 12, head_sha: first, head_branch: "main", event: "push",
    status: "completed", conclusion: "success", html_url: "fixture" }
  const jobs = ["Website, workspace, MCP and galleries", "Banian with zgpui and the pinned Hub core"]
    .map(name => ({ ...run, name }))
  const get = async url => Response.json(url.includes("/jobs?") ? { jobs } : { workflow_runs: [run] })
  assert.equal(await verifyCI(first, get), "fixture")
  await assert.rejects(verifyCI(second, get))
  jobs[1].head_sha = second
  await assert.rejects(verifyCI(first, get), /missing exact job/)
  jobs[1].head_sha = first
  jobs[1].conclusion = "cancelled"
  await assert.rejects(verifyCI(first, get), /missing exact job/)
})
