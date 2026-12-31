// One local AppKit window per explicit Changes selection. No listener or remote page.
import AppKit
import WebKit

typealias Object = [String: Any]
let page = URL(string: "banian-review://local/index.html")!
let recovery = "Local review couldn’t finish. Keep your text, check the command line tools and reload before retrying."
let moved = "Select the checked-out branch in Banian, refresh Changes and reopen Local review."

struct Selection {
    let repo: String
    let branch: String
    let head: String
    let contents: URL

    init?(_ args: [String]) {
        guard args.count == 4, args[1].hasPrefix("/"), !args[2].isEmpty, !args[3].isEmpty else { return nil }
        repo = args[1]
        branch = args[2]
        head = args[3]
        contents = URL(fileURLWithPath: args[0]).standardizedFileURL.deletingLastPathComponent().deletingLastPathComponent()
    }

    // Engine requests may overlap. A long check must not prevent saving a new version.
    func run(_ executable: String, _ arguments: [String], input: Data? = nil) throws -> Data {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: executable)
        task.arguments = arguments
        task.currentDirectoryURL = contents
        // Preserve HOME, GROVE_HOME and the owner's optional check. Never inherit
        // a Git directory or index overriding the folder selected in Changes.
        var env = ProcessInfo.processInfo.environment.filter {
            !$0.key.hasPrefix("GIT_") || $0.key.hasPrefix("GIT_AUTHOR_") ||
                $0.key.hasPrefix("GIT_COMMITTER_") || ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_NOSYSTEM"].contains($0.key)
        }
        env["GIT_ALLOW_PROTOCOL"] = ""
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["GIT_NO_LAZY_FETCH"] = "1"
        task.environment = env
        let request = Pipe(), response = Pipe()
        task.standardInput = request
        task.standardOutput = response
        task.standardError = FileHandle.nullDevice
        try task.run()
        let writer = request.fileHandleForWriting
        _ = fcntl(writer.fileDescriptor, F_SETNOSIGPIPE, 1)
        do {
            if let input { try writer.write(contentsOf: input) }
            try writer.close()
        } catch {
            try? writer.close()
            throw error
        }
        let output = try response.fileHandleForReading.readToEnd()
        task.waitUntilExit()
        guard task.terminationStatus == 0, let output else { throw CocoaError(.fileReadUnknown) }
        return output
    }

    func perform(_ input: Data) -> Object {
        do {
            let ref = try run("/usr/bin/git", ["-C", repo, "symbolic-ref", "-q", "HEAD"])
            guard ref == Data("refs/heads/\(branch)\n".utf8) else { return ["error": moved] }
            let result = try run("/usr/bin/python3", [
                "-I", contents.appendingPathComponent("Resources/local_review/engine.py").path,
                "--repo", repo, "--client", "mac", "--branch", branch, "--head", head,
                "--grove", contents.appendingPathComponent("Helpers/grove").path
            ], input: input)
            guard let object = try JSONSerialization.jsonObject(with: result) as? Object else {
                return ["error": recovery]
            }
            if let source = object["branch"] as? String,
               source != branch || (object["base"] as? String != head && object["stale"] as? Bool != true) {
                return ["error": moved]
            }
            return object
        } catch {
            return ["error": recovery]
        }
    }
}

func isReview(_ url: URL?) -> Bool {
    guard let url else { return false }
    return url.absoluteString == page.absoluteString || url.absoluteString == page.absoluteString + "#workspace"
}

final class Review: NSObject, NSApplicationDelegate, WKURLSchemeHandler, WKNavigationDelegate,
                    WKScriptMessageHandlerWithReply {
    let selection: Selection
    var window: NSWindow!
    var web: WKWebView!
    let assets: [String: String] = ["index.html": "text/html", "review.css": "text/css", "review.mjs": "text/javascript"]

    init(_ selection: Selection) {
        self.selection = selection
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.setURLSchemeHandler(self, forURLScheme: page.scheme!)
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "review")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.allowsLinkPreview = false
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1220, height: 810),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Banian · Local review · " + URL(fileURLWithPath: selection.repo).lastPathComponent
        window.contentMinSize = NSSize(width: 760, height: 530)
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.center()
        #if !REVIEW_SMOKE
        let menu = NSMenu()
        let app = NSMenu()
        app.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        app.addItem(withTitle: "Quit Local review", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let appItem = NSMenuItem()
        menu.addItem(appItem)
        appItem.submenu = app
        let edit = NSMenu(title: "Edit")
        for (name, selector, key) in [("Undo", "undo:", "z"), ("Redo", "redo:", "Z"), ("Cut", "cut:", "x"),
                                      ("Copy", "copy:", "c"), ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            edit.addItem(withTitle: name, action: NSSelectorFromString(selector), keyEquivalent: key)
        }
        let editItem = NSMenuItem()
        menu.addItem(editItem)
        editItem.submenu = edit
        NSApp.mainMenu = menu
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        #endif
        web.load(URLRequest(url: page))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    // Resolve only these three exact URLs, independently of the chosen repository.
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, let mime = assets[url.lastPathComponent],
              url == page.deletingLastPathComponent().appendingPathComponent(url.lastPathComponent) else {
            task.didFailWithError(URLError(.unsupportedURL))
            return
        }
        do {
            let file = selection.contents.appendingPathComponent("Resources/review").appendingPathComponent(url.lastPathComponent)
            let data = try Data(contentsOf: file)
            let policy = "default-src 'none'; script-src banian-review:; style-src banian-review:; base-uri 'none'; form-action 'none'"
            let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
                                           headerFields: ["Content-Type": mime + "; charset=utf-8",
                                                          "Content-Security-Policy": policy])!
            task.didReceive(response)
            task.didReceive(data)
            task.didFinish()
        } catch {
            task.didFailWithError(URLError(.fileDoesNotExist))
            unavailable()
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.targetFrame?.isMainFrame == true && isReview(action.request.url) ? .allow : .cancel)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.webView === web, message.frameInfo.isMainFrame, isReview(message.frameInfo.request.url),
              let body = message.body as? Object, body["client"] as? String == "mac",
              let input = try? JSONSerialization.data(withJSONObject: body), input.count <= 8 * 1024 * 1024 else {
            replyHandler(["error": "Use the Mac review window and send at most 8 MiB."], nil)
            return
        }
        DispatchQueue.global(qos: .userInitiated).async { [selection] in
            let result = selection.perform(input)
            DispatchQueue.main.async { replyHandler(result, nil) }
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { unavailable() }

    func unavailable() {
        #if REVIEW_SMOKE
        exit(1)
        #else
        let alert = NSAlert()
        alert.messageText = "Local review is unavailable."
        alert.informativeText = "Reopen Changes in a complete Banian app bundle to recover saved drafts."
        alert.runModal()
        NSApp.terminate(nil)
        #endif
    }

    #if REVIEW_SMOKE
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        verify(webView)
    }
    #endif
}

guard let selection = Selection(CommandLine.arguments) else { exit(2) }
let delegate = Review(selection)
let app = NSApplication.shared
#if REVIEW_SMOKE
app.setActivationPolicy(.prohibited)
#else
app.setActivationPolicy(.regular)
#endif
app.delegate = delegate
app.run()
