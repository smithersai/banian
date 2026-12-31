import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

// Keep the separately deployed Git host independent of the desktop ABI pin.
export const revision = "22570f1e8ca8a6ad577f7a9c84723699782cb9e1"
const sources = {
  "src/Auth.ts": "c14a3a426bc791cf930b402366cfa65464881394c236d33f576b6bd4039ad8a1",
  "grove/cloud/host.ts": "6fa0e86836f933bc4a3906828bf8bcf28dcc9f1ba9743a0fd25501bc5bf60e06",
  "grove/cloud/log.ts": "061d92720f7c31570d0b92f81c43ef613260eaa516cb3d51b89c71b03f7a3d6d",
  "grove/cloud/s3.ts": "3c1c27a6cc57a5ba6aac08a723c66ec27278fd395338301e386404550ccd5319",
  "grove/cloud/package-lock.json": "daa17ed08da6a69caed38cdd41c63c107e06105c7afe03d15275f637063ffa48",
}

export async function loadHub(root) {
  if (!root) throw Error("provide the pinned Hub directory")
  for (const [file, expected] of Object.entries(sources)) {
    const bytes = await readFile(resolve(root, file))
    if (createHash("sha256").update(bytes).digest("hex") !== expected) throw Error("Hub pin mismatch: " + file)
  }
  const load = file => import(pathToFileURL(resolve(root, file)).href)
  return { ...await load("src/Auth.ts"), ...await load("grove/cloud/host.ts"),
    ...await load("grove/cloud/log.ts"), ...await load("grove/cloud/s3.ts") }
}
