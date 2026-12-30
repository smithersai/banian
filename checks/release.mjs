// Compare the tested workspace with what each public origin actually serves.
// Only the explicit verification command makes requests. Never execute a remote helper.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

export const hosts = ["banian.ai", "www.banian.ai", "grovefs.org", "www.grovefs.org", "trees.smithers.sh"]
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex")

export function readBuild(dist) {
  // Both HTML shells contain inline workspace code. Include every module and
  // stylesheet in the build, even when verifying an older rollback candidate.
  const app = readdirSync(join(dist, "app")).filter(file => file !== "index.html").sort()
  for (const file of app) {
    if (!/^[\w-]+\.(mjs|css)$/.test(file)) throw Error("Review unexpected file in web/dist/app before release.")
  }
  for (const required of ["browser.mjs", "workspace.mjs", "workspace.css"]) {
    if (!app.includes(required)) throw Error(`Missing workspace asset: ${required}`)
  }
  const paths = ["/", "/app/", "/grove-local.mjs", ...app.map(file => "/app/" + file)]
  const files = paths.map(path => {
    const file = path.endsWith("/") ? path + "index.html" : path
    const bytes = readFileSync(join(dist, file))
    if (!bytes.length) throw Error(`Empty workspace asset: ${file}`)
    return [path, sha256(bytes)]
  })
  return { files, digest: sha256(JSON.stringify(files)) }
}

async function compare(url, expected, request) {
  try {
    const response = await request(url, { redirect: "manual", signal: AbortSignal.timeout(10000) })
    if (response.status !== 200) {
      await response.body?.cancel()
      return `${url} HTTP ${response.status}`
    }
    const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase()
    const allowed = url.endsWith("/") ? ["text/html"] : url.endsWith(".css") ? ["text/css"]
      : ["text/javascript", "application/javascript"]
    if (!allowed.includes(type)) {
      await response.body?.cancel()
      return `${url} wrong content type`
    }
    const hash = createHash("sha256")
    for await (const chunk of response.body) hash.update(chunk)
    const actual = hash.digest("hex")
    if (actual !== expected) return `${url} SHA-256 expected ${expected}, received ${actual}`
  } catch (error) {
    return `${url} ${error.name === "TimeoutError" ? "timed out" : "request failed"}`
  }
}

export async function verifyRelease(build, expected, request = fetch) {
  if (expected !== build.digest) throw Error("Local build differs from the CI digest. Check the candidate before contacting production.")
  // One outstanding request per origin. Report all mismatches in one pass.
  const results = await Promise.all(hosts.map(async host => {
    const failures = []
    for (const [path, hash] of build.files) {
      const issue = await compare("https://" + host + path, hash, request)
      if (issue) failures.push(issue)
    }
    return failures
  }))
  return results.flat()
}

if (import.meta.main) {
  try {
    const [expected, ...extra] = process.argv.slice(2)
    if (extra.length || (expected !== "--digest" && !/^[\da-f]{64}$/.test(expected))) {
      throw Error("Use npm run verify:release -- <workspace SHA-256 from the successful web job>.")
    }
    const build = readBuild("web/dist")
    if (expected === "--digest") {
      console.log(`Workspace SHA-256: \`${build.digest}\``)
    } else {
      const failures = await verifyRelease(build, expected)
      if (failures.length) {
        for (const failure of failures) console.error(failure)
        throw Error(`Hold rollout. ${failures.length} public workspace checks failed.`)
      }
      console.log(`Verified ${build.files.length} workspace files on ${hosts.length} domains against ${build.digest}`)
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
