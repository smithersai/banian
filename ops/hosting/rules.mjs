// Generate rules for operator review. This module never changes repository settings.
import { project } from "./git.mjs"

export function plan(app) {
  if (!Number.isSafeInteger(app) || app < 1) throw Error("expected the dedicated GitHub App ID")
  const rule = (name, target, types, bypass_actors = []) => ({
    name: "Banian " + name, target, enforcement: "active", bypass_actors,
    conditions: { ref_name: { include: ["~ALL"], exclude: [] } },
    rules: types.map(type => ({ type })),
  })
  return {
    history: rule("history", "branch", ["deletion", "non_fast_forward"]),
    tags: rule("no tags", "tag", ["creation", "update", "deletion"]),
    writer: rule("mirror only", "branch", ["creation", "update"],
      [{ actor_type: "Integration", actor_id: app, bypass_mode: "always" }]),
    freeze: rule("import freeze", "branch", ["creation", "update"]),
  }
}

export function requireRule(actual, expected) {
  const scope = actual.conditions?.ref_name
  if (actual.enforcement !== "active" || actual.target !== expected.target ||
      actual.source_type !== "Repository" || actual.source !== project ||
      Object.keys(actual.conditions ?? {}).length !== 1 ||
      scope?.include?.length !== 1 || scope.include[0] !== "~ALL" || scope.exclude?.length !== 0 ||
      !Array.isArray(actual.rules) || !expected.rules.every(r => actual.rules.some(a => a.type === r.type)) ||
      !Array.isArray(actual.bypass_actors) || actual.bypass_actors.length !== expected.bypass_actors.length ||
      expected.bypass_actors.some((b, i) => Object.entries(b).some(([k, v]) => actual.bypass_actors[i]?.[k] !== v))) {
    throw Error("missing or unsafe GitHub policy: " + expected.name)
  }
}

export async function checkGitHub(config, token, frozen, request = fetch) {
  if (!token) throw Error("a repository-only installation token is required")
  const api = async path => {
    const response = await request("https://api.github.com" + path, {
      headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + token, "User-Agent": "banian-host" },
      redirect: "error", signal: AbortSignal.timeout(10000),
    })
    if (!response.ok) throw Error("GitHub policy check failed")
    return response.json()
  }
  const access = await api("/installation/repositories?per_page=2")
  if (access.total_count !== 1 || access.repositories?.[0]?.full_name !== project) {
    throw Error("dedicated installation must be scoped to Banian only")
  }
  const rules = plan(config.app)
  for (const key of ["history", "tags", "writer", ...(frozen ? ["freeze"] : [])]) {
    const id = config.rules?.[key]
    if (!Number.isSafeInteger(id) || id < 1) throw Error("missing ruleset ID for " + key)
    requireRule(await api("/repos/" + project + "/rulesets/" + id), rules[key])
  }
  if (!frozen) {
    const freeze = config.rules?.freeze
    if (!Number.isSafeInteger(freeze) || freeze < 1) throw Error("missing import freeze ID")
    const status = await api("/repos/" + project + "/rulesets/" + freeze)
    if (status.enforcement !== "disabled") throw Error("import freeze must be explicitly disabled")
  }
}

export async function verifyCI(sha, request = fetch) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw Error("invalid main commit")
  const api = async path => {
    const response = await request("https://api.github.com/repos/" + project + "/actions/" + path, {
      headers: { "User-Agent": "banian-host" }, signal: AbortSignal.timeout(10000), redirect: "error",
    })
    if (!response.ok) throw Error("GitHub Actions evidence unavailable")
    return response.json()
  }
  const { workflow_runs: runs } = await api("workflows/grove.yml/runs?branch=main&event=push&head_sha=" + sha)
  const run = runs.find(r => r.head_sha === sha && r.head_branch === "main" && r.event === "push")
  if (run?.conclusion !== "success" || run.status !== "completed") throw Error("exact main CI is not green")
  const { jobs } = await api("runs/" + run.id + "/jobs?filter=latest")
  for (const name of ["Website, workspace, MCP and galleries", "Banian with zgpui and the pinned Hub core"]) {
    if (!jobs.some(j => j.name === name && j.head_sha === sha && j.conclusion === "success" && j.status === "completed")) {
      throw Error("missing exact job: " + name)
    }
  }
  return run.html_url
}
