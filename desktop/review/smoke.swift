// Compile only into the disposable, hidden companion in review-smoke.sh.
import WebKit

@MainActor
func verify(_ web: WKWebView) {
    let script = #"""
    const $ = id => document.getElementById(id)
    const api = window.webkit.messageHandlers.review
    const send = (action, fields = {}) => api.postMessage({client: "mac", action, ...fields})
    const wait = async (id, predicate) => {
      for (let i = 0; i < 180; i++) {
        if (predicate()) return
        if (!$("alert").hidden) return Promise.reject("error during " + id)
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      throw "timeout during " + id
    }
    const enter = (id, value) => {
      $(id).value = value
      $(id).dispatchEvent(new Event("input", { bubbles: true }))
    }
    const click = async id => {
      await wait(id, () => !$(id).disabled)
      $(id).click()
    }
    const assert = (ok, label) => { if (!ok) throw label }
    const command = "grep -Fxq 'Retries: 3' api/README.md"
    const path = "api/README.md"
    async function check(pass) {
      await click("checksTab")
      enter("command", command)
      await click("run")
      await wait("check", () => $("checkLabel").textContent === (pass ? "Passed" : "Failed"))
    }
    const destination = "kept", message = "Keep reviewed version"
    try {
      await wait("startup", () => !$("app").hidden)
      assert($("ids").textContent.includes("Mac") && document.styleSheets.length, "Mac assets")
      assert((await api.postMessage({client:"web", action:"state"})).error, "wrong client")
      const first = await send("state")
      if (phase === "draft") {
        assert(first.changed.length === 1 && first.changed[0] === "guide/README.md", "private import")
        document.querySelector('#paths [aria-label="api/README.md"]').click()
        await wait("Git parent", () => $("source").value.includes("Retries: 2"))
        enter("source", "# Reference\n\nRetries: 3\n")
        await click("save")
        await wait("draft A", () => $("diff").textContent.includes("Retries: 3") && !$("source").readOnly)
        await click("reviewTab")
        enter("issue", "Fix both headings and set retries to three")
        await click("saveIssue")
        await click("approve")
        await check(true)
        const a = await send("state")
        assert(a.approved && a.check.exit === 0 && a.check.tree === a.tree, "A proof")
        await click("filesTab")
        enter("source", "# Reference\n\nRetries: 2\n")
        await click("save")
        await wait("draft B", () => $("checkLabel").textContent === "No result" && !$("source").readOnly)
        const b = await send("state")
        assert(!b.approved && !b.check && b.tree !== a.tree && b.revision !== a.revision, "invalidation")
        const stale = await send("commit", {revision:a.revision, tree:a.tree, command, destination, message})
        assert(stale.error && !b.kept, "stale commit")
        await check(false)
      } else {
        const a = first.history[0]
        assert(first.check.exit === 1 && !first.approved && a.approved && a.check.exit === 0, "reopen")
        assert(first.issue === a.issue && first.issue.length > 0, "recovered issue")
        await click("historyTab")
        document.querySelector("#versions button").click()
        await wait("restore", () => $("diff").textContent.includes("Retries: 3") && !$("approve").disabled)
        const restored = await send("state")
        assert(restored.tree === a.tree && restored.revision !== a.revision && !restored.approved &&
               !restored.check && restored.history[0].revision === first.revision, "re-review")
        await click("approve")
        await check(true)
        await click("commitTab")
        enter("destination", destination)
        enter("message", message)
        await click("keep")
        await wait("commit receipt", () => !$("receipt").hidden)
        const state = await send("state")
        assert(state.kept.tree === a.tree && state.kept.branch === destination &&
               state.history[0].tree === first.tree, "exact commit")
      }
      return "ok"
    } catch (error) {
      return typeof error === "string" ? error : "unexpected review response"
    }
    """#
    let phase = ProcessInfo.processInfo.environment["REVIEW_PHASE"]!
    web.callAsyncJavaScript(script, arguments: ["phase": phase], in: nil, in: .page) { result in
        guard case .success(let value) = result, let label = value as? String else {
            print("Review smoke could not execute in WebKit")
            exit(1)
        }
        print("Mac review \(phase) · \(label)")
        exit(label == "ok" ? 0 : 1)
    }
}
