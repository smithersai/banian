import { mount } from "./browser.mjs"
import { branchExport } from "./branch-export.mjs"

// Only the MCP client signs in. The browser workspace is always local.
export function start() {
  mount(document.querySelector("#workspace"), branchExport)
}
