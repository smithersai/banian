// Run on the independent operator host only. Reads GitHub settings, never edits them.
import { execFile } from "node:child_process"
import { createPrivateKey, sign } from "node:crypto"
import { readFile, stat } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { project } from "./git.mjs"
import { policyStamp } from "./rules.mjs"

const exec = promisify(execFile)
async function read(id) {
  const { stdout } = await exec("gh", ["api", "--hostname", "github.com", "--method", "GET",
    "repos/" + project + "/rulesets/" + id], { timeout: 10000 })
  return JSON.parse(stdout)
}

export async function audit(config, frozen, key, inspect = read) {
  if (config.repository !== project || key.type !== "private" || key.asymmetricKeyType !== "ed25519") {
    throw Error("wrong project or signing key")
  }
  const issued = Date.now()
  const message = await policyStamp(config, frozen, inspect, false, issued)
  return { issued, signature: sign(null, Buffer.from(message), key).toString("base64") }
}

async function main() {
  const [mode, path, keyPath, ...extra] = process.argv.slice(2)
  if (!["frozen", "active"].includes(mode) || !path || !keyPath || extra.length) throw Error("usage")
  const file = await stat(keyPath)
  if (!file.isFile() || (file.mode & 0o077)) throw Error("private signing key required")
  return audit(JSON.parse(await readFile(path, "utf8")), mode === "frozen", createPrivateKey(await readFile(keyPath)))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(result => console.log(JSON.stringify(result))).catch(() => {
    console.error("No receipt issued. Check the operator identity, full rules, mode and private signing key.")
    process.exitCode = 1
  })
}
