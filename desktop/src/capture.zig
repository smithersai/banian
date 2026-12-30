//! Offscreen Metal integration tests. This module is excluded from normal builds.
const std = @import("std");
const gp = @import("zgpui");
const main = @import("main.zig");
const px = gp.px;
const core = main.core;
const Window = gp.Window;
const Model = main.Model;
const Str = core.Str;
const Handle = gp.Entity(Model);
extern fn grove_dispatch([*:0]const u8) ?[*:0]u8;
extern fn grove_free([*:0]u8) void;
const Screen = struct {
    w: *Window,
    root: *Handle,
    fn draw(s: Screen) !void {
        _ = try s.w.draw(try s.root.clone());
    }
    fn model(s: Screen) *const Model {
        return s.root.read(s.w.app);
    }
    fn dispatch(s: Screen, v: main.Verb, i: usize) !void {
        const Invoke = struct {
            op: main.Intent,
            pub fn call(j: *const @This(), m: *Model, cx: *main.Cx) !void {
                try m.invoke(j.op, cx);
            }
        };
        try s.root.update(s.w.app, &Invoke{ .op = .{ .verb = v, .index = i } });
    }
    fn step(m: *Model, cx: *main.Cx) !void {
        try m.step(cx);
    }
    fn settle(s: Screen) !void {
        for (0..3000) |_| {
            try s.root.update(s.w.app, step);
            if (s.model().active == null and s.model().queued == null) return s.draw();
            try std.Io.sleep(s.w.app.io, .fromMilliseconds(10), .awake);
        }
        return error.WorkerTimedOut;
    }
    fn key(s: Screen, name: Str) !void {
        const w = s.w;
        var stroke = try gp.Keystroke.parse(w.allocator, name);
        defer stroke.deinit(w.allocator);
        _ = try w.keyboard.dispatchKeystroke(stroke);
        try w.interactions.checkCallbacks();
        _ = try w.dispatchEvent(&.{ .key_up = .{ .keystroke = stroke } });
    }
    fn typeText(s: Screen, text: Str) !void {
        // An offscreen window has no platform input service. Deliver the
        // committed text through the same input handler used by the IME.
        const Field = @import("input.zig").TextInput;
        const Commit = struct {
            w: *Window,
            bytes: Str,
            pub fn call(j: *const @This(), f: *Field, cx: *gp.Context(Field)) !void {
                try f.replaceTextInRange(null, j.bytes, j.w, cx);
            }
        };
        for (s.model().fields) |field| {
            if (s.w.isFocused(field.read(s.w.app).focus_handle.id)) {
                var handle = try field.clone();
                defer handle.deinit();
                try handle.update(s.w.app, &Commit{ .w = s.w, .bytes = text });
                return;
            }
        }
        return error.NoFocusedField;
    }
    fn action(s: Screen, v: main.Verb, i: usize) !void {
        try s.dispatch(v, i);
        try s.settle();
        if (s.model().message) |msg| {
            std.debug.print("Action {s} failed. {s}\n", .{ @tagName(v), msg });
            return error.ActionFailed;
        }
    }
    fn recover(s: Screen, invalid_path: Str) !void {
        const Open = struct {
            path: Str,
            pub fn call(j: *const @This(), m: *Model, cx: *main.Cx) !void {
                try m.open(j.path, cx);
            }
        };
        try s.root.update(s.w.app, &Open{ .path = invalid_path });
        try s.settle();
        if (s.model().snapshot != null or s.model().message == null) return error.InvalidRootAccepted;
    }
    fn pollNow(m: *Model, cx: *main.Cx) !void {
        m.poll_at = 0;
        try m.step(cx);
    }
    fn flushDraft(m: *Model, cx: *main.Cx) !void {
        try m.observe(cx);
        m.edit_at = 0;
        try m.step(cx);
    }
    fn expectDecision(s: Screen, kind: main.Draft, target: ?main.Verb) !void {
        try s.settle();
        const d = s.model().leaving orelse return error.MissingDraftGuard;
        if (d.kind != kind or !s.w.isFocused(s.model().keep_focus.id)) return error.WrongDraftGuard;
        if (d.target) |t| {
            if (t.verb != target) return error.WrongDestination;
        } else if (target != null) return error.WrongDestination;
    }
    fn confirm(s: Screen) !void {
        try s.key("shift-tab");
        try s.draw();
        if (s.w.isFocused(s.model().keep_focus.id)) return error.MissingDestructiveChoice;
        try s.key("enter");
        try s.settle();
        if (s.model().leaving != null) return error.ConfirmationStuck;
    }
    fn protectFile(s: Screen) !void {
        try s.action(.edit, 0);
        try s.key("escape");
        try s.settle();
        if (s.model().state.dialog.len != 0 or s.model().leaving != null) return error.CleanEditorBlocked;
        try s.action(.edit, 0);
        try s.typeText("unsaved 🌿");
        try s.key("escape");
        try s.expectDecision(.file, .close);
        try s.key("cmd-s");
        try s.key("cmd-r");
        try s.expectDecision(.file, .close);
        try s.key("enter");
        try s.settle();
        if (s.model().leaving != null or s.model().state.edited or !std.mem.startsWith(u8, s.model().text(s.w.app, 2), "unsaved 🌿")) return error.KeepFailed;
        try s.typeText(" continued");
        try s.root.update(s.w.app, flushDraft);
        try s.settle();
        if (!std.mem.startsWith(u8, s.model().state.body, "unsaved 🌿 continued")) return error.MissingDraft;
        for ([_]Str{ "cmd-w", "cmd-q" }) |key_name| {
            try s.key(key_name);
            try s.expectDecision(.file, null);
            try s.key("escape");
            try s.settle();
            if (!s.w.isFocused(s.model().fields[2].read(s.w.app).focus_handle.id)) return error.NoEditorFocus;
        }
        try s.dispatch(.close, 0);
        try s.expectDecision(.file, .close);
        try s.confirm();
        if (s.model().state.dialog.len != 0 or s.model().state.edited or s.model().text(s.w.app, 2).len != 0) return error.DraftNotCleared;
    }
    fn brokenRead(m: *Model, _: *main.Cx) !void {
        std.debug.assert(m.active == null);
        const a = std.heap.c_allocator;
        const invalid = try std.fs.path.join(a, &.{ m.repo, "grove" });
        defer a.free(invalid);
        m.active = try core.Job.start(.{ .action = .poll, .repo = invalid, .version = m.state.version }, 0);
    }
    fn interactions(s: Screen) !void {
        try s.action(.connect, 0);
        try s.action(.pair, 0);
        const invitation = s.model().state.pairing orelse return error.MissingInvite;
        // Simulate another local process requesting access to this disposable
        // project. Its one-time capability never leaves the response buffer.
        {
            const a = std.heap.c_allocator;
            const request = try std.json.Stringify.valueAlloc(a, .{ .action = "connect", .repo = s.model().repo, .code = invitation.code, .name = "Fixture" }, .{});
            defer a.free(request);
            const z = try a.dupeSentinel(u8, request, 0);
            defer a.free(z);
            const reply = grove_dispatch(z.ptr) orelse return error.LocalPairFailed;
            defer grove_free(reply);
            if (std.mem.indexOf(u8, std.mem.span(reply), "\"pending\":true") == null) return error.ExpectedPending;
        }
        try s.root.update(s.w.app, pollNow);
        try s.settle();
        const request = s.model().state.pairing orelse return error.PairingLost;
        if (!core.eq(request.name, "Fixture") or s.model().state.agents.len != 0) return error.PrematureApproval;
        try s.action(.approve, 0);
        if (s.model().state.agents.len != 1 or s.model().state.dialog.len != 0) return error.AgentApprovalFailed;
        try s.action(.connect, 0);
        try s.action(.revoke, 0);
        if (s.model().state.agents.len != 0) return error.DisconnectFailed;
        try s.action(.close, 0);
        try s.action(.history, 0);
        try s.action(.close, 0);
        try s.action(.branches, 0);
        try s.action(.close, 0);
    }
    fn competingDraft(s: Screen) !void {
        const other = try core.Job.start(.{ .repo = s.model().repo, .action = .draft, .title = "", .body = "external draft" }, 0);
        defer other.release();
        for (0..2000) |_| {
            if (other.done.load(.acquire)) break;
            try std.Io.sleep(s.w.app.io, .fromMilliseconds(10), .awake);
        } else return error.ProbeTimeout;
        if (other.failure != null) return error.ExternalDraftFailed;
    }
    const Conflict = enum { save, poll, discard };
    fn stale(s: Screen, conflict: Conflict) !void {
        try s.action(.edit, 0);
        try s.typeText("unsaved");
        if (conflict == .poll) {
            try s.root.update(s.w.app, flushDraft);
            try s.settle();
            if (s.model().dirty_body or !std.mem.startsWith(u8, s.model().state.body, "unsaved")) return error.DraftNotAcknowledged;
        }
        if (conflict == .discard) {
            try s.dispatch(.close, 0);
            try s.expectDecision(.file, .close);
        }
        try s.competingDraft();
        switch (conflict) {
            .save => try s.key("cmd-s"),
            .poll => try s.root.update(s.w.app, pollNow),
            .discard => try s.confirm(),
        }
        try s.settle();
        if (!s.model().rejected or !std.mem.startsWith(u8, s.model().text(s.w.app, 2), "unsaved")) return error.DraftLost;
        try s.dispatch(.refresh, 0);
        try s.expectDecision(.file, .refresh);
        try s.key("escape");
        try s.settle();
        if (!s.model().rejected or !std.mem.startsWith(u8, s.model().text(s.w.app, 2), "unsaved")) return error.RejectedDraftLost;
        try s.key("cmd-r");
        try s.expectDecision(.file, .refresh);
        try s.confirm();
        if (s.model().rejected or !core.eq(s.model().text(s.w.app, 2), "external draft")) return error.ReloadFailed;
        try s.action(.close, 0);
        try s.expectDecision(.file, .close);
        try s.confirm();
        try s.root.update(s.w.app, brokenRead);
        try s.settle();
        if (s.model().message == null or !s.model().state.edited) return error.ReadErrorLost;
        try s.root.update(s.w.app, pollNow);
        try s.settle();
        if (s.model().message != null or !std.mem.startsWith(u8, s.model().state.content orelse "", "grove\n")) return error.RecoveryFailed;
    }
    fn smoke(s: Screen) !void {
        try s.interactions();
        for (s.model().state.entries, 0..) |e, i| {
            if (core.eq(e.name, "README.md")) {
                try s.action(.entry, i);
                break;
            }
        } else return error.FixtureNotFound;
        if (s.model().state.content == null) return error.NoPreview;
        try s.protectFile();
        try s.action(.edit, 0);
        try s.key("home");
        try s.typeText("grove");
        try s.key("enter");
        const draft = s.model().text(s.w.app, 2);
        if (!std.mem.startsWith(u8, draft, "grove\n")) {
            std.debug.print("Draft size {d} revision {d} prefix {any} newline {any}\n", .{ draft.len, s.model().fields[2].read(s.w.app).revision, std.mem.startsWith(u8, draft, "grove"), std.mem.startsWith(u8, draft, "\n") });
            return error.TypingFailed;
        }
        try s.key("cmd-s");
        // The UI has dispatched the save but has not processed the response.
        if (try s.root.update(s.w.app, Model.allowClose)) return error.ClosedDuringSave;
        try s.settle();
        if (!s.model().state.edited or !std.mem.startsWith(u8, s.model().state.content orelse "", "grove\n")) return error.EditNotSaved;
        try s.stale(.save);
        try s.stale(.poll);
        try s.stale(.discard);
        try s.action(.tab, 2);
        try s.action(.tab, 3);
        try s.action(.tab, 4);
        try s.w.focus(&s.model().fields[2].read(s.w.app).focus_handle, s.w.app);
        try s.typeText("typed chat");
        try s.dispatch(.tab, 1);
        try s.expectDecision(.chat, .tab);
        try s.key("escape");
        try s.settle();
        if (!core.eq(s.model().text(s.w.app, 2), "typed chat") or !core.eq(s.model().state.tab, "chat")) return error.ChatLost;
        try s.dispatch(.tab, 1);
        try s.expectDecision(.chat, .tab);
        try s.confirm();
        if (!core.eq(s.model().state.tab, "issues") or s.model().state.chat.len > 0) return error.NavigationFailed;
        try s.action(.new_issue, 0);
        try s.typeText("smoke");
        try s.dispatch(.close, 0);
        try s.expectDecision(.issue, .close);
        try s.dispatch(.keep_writing, 0);
        try s.settle();
        if (!core.eq(s.model().text(s.w.app, 1), "smoke") or s.model().focused(s.w, s.w.app) != 1) return error.IssueLost;
        try s.key("cmd-enter");
        try s.settle();
        if (s.model().state.issues.len == 0 or !core.eq(s.model().state.issues[0].title, "smoke")) return error.IssueNotSaved;
        try s.w.focus(&s.model().fields[2].read(s.w.app).focus_handle, s.w.app);
        try s.typeText("comment");
        try s.dispatch(.issue, 0);
        try s.expectDecision(.comment, .issue);
        try s.confirm();
        if (s.model().state.selected != 0 or s.model().state.issues[0].comments.len != 0) return error.CommentSubmitted;
    }
    fn demo(s: Screen, command: @import("gallery.zig").Demo) !void {
        try s.action(.demo, @backingInt(command));
    }
    fn gallery(s: Screen) !void {
        for ([_]Str{ "cmd-1", "cmd-2", "cmd-3", "cmd-4", "cmd-5", "cmd-6", "cmd-7" }, 0..) |stroke, i| {
            try s.key(stroke);
            try s.settle();
            if (s.model().demo.page != i or s.model().repo.len != 0 or s.model().snapshot != null) return error.GalleryRoute;
            switch (i) {
                1 => {
                    try s.demo(.review);
                    try s.demo(.allow);
                    try s.demo(.approve);
                    if (!s.model().demo.approved) return error.GalleryReview;
                },
                2 => {
                    try s.key("tab");
                    try s.settle();
                },
                3 => {
                    try s.demo(.menu);
                    try s.key("end");
                    try s.key("enter");
                    try s.settle();
                    if (s.model().demo.menu or s.model().demo.sort != 2) return error.MenuSelection;
                },
                4 => {
                    try s.demo(.dialog);
                    try s.key("escape");
                    try s.settle();
                    if (s.model().demo.dialog) return error.DialogStuck;
                },
                5 => {
                    try s.demo(.folder);
                    try s.demo(.file);
                    try s.demo(.changes);
                },
                6 => {
                    try s.demo(.retry);
                    try s.demo(.storage);
                    for (0..3) |_| try s.demo(.cycle);
                },
                else => {},
            }
        }
    }
    fn clickWelcome(s: Screen) !void {
        const w = s.w;
        w.pointer.setHovered(true);
        for (w.pointer.frame.hitboxes.items) |h| {
            if (h.bounds.size.height.value < 50 or h.bounds.size.height.value > 59 or h.bounds.size.width.value < 130) continue;
            const p = h.bounds.center();
            _ = try w.dispatchEvent(&.{ .mouse_move = .{ .position = p } });
            _ = try w.dispatchEvent(&.{ .mouse_down = .{ .position = p, .button = .left, .click_count = 1 } });
            _ = try w.dispatchEvent(&.{ .mouse_up = .{ .position = p, .button = .left, .click_count = 1 } });
            return;
        }
        return error.ChooseMissing;
    }
};
pub fn run(init: std.process.Init, config: main.Config, path: Str) !void {
    const a = init.gpa;
    const env = init.environ_map;
    var cfg = config;
    cfg.capture = true;
    cfg.pick = env.get("GROVE_PICK");
    if (env.get("GROVE_PAGE")) |p| cfg.page = @min(6, try std.fmt.parseInt(usize, p, 10));
    const compact = env.get("GROVE_COMPACT") != null;
    const width: u32 = if (compact) 760 else 1220;
    const height: u32 = if (compact) 530 else 810;
    var app = try gp.App.init(a, init.io);
    defer app.deinit();
    var backend = gp.apple_text.AppleTextSystem.init(a, init.io);
    defer backend.deinit();
    var text = try gp.TextSystem.init(a, init.io, backend.platform());
    defer text.deinit();
    try text.addFonts(&.{ @embedFile("newsreader-normal.ttf"), @embedFile("newsreader-italic.ttf") });
    var driver = try gp.metal.MetalHeadlessRenderer.init(a);
    defer driver.deinit();
    const w = try Window.create(&app, &text, .{ .viewport = gp.size(px(@floatFromInt(width)), px(@floatFromInt(height))), .scale_factor = 1, .sprite_atlas = driver.spriteAtlas() });
    defer w.destroy();
    try @import("input.zig").bind(&app);
    var root = try cfg.call(w, &app);
    defer root.deinit();
    const s = Screen{ .w = w, .root = &root };
    try s.settle();
    if (cfg.pick) |folder| {
        if (env.get("GROVE_RECOVERY") != null) try s.recover(try std.fs.path.join(init.arena.allocator(), &.{ folder, "grove" }));
        if (env.get("GROVE_MOUSE_PICK") != null) try s.clickWelcome() else try s.key("cmd-o");
        try s.settle();
        if (s.model().snapshot == null or s.model().message != null) return error.OpenFailed;
    }
    if (env.get("GROVE_METER") != null) {
        try s.key("cmd-shift-u");
        try s.settle();
        if (!core.eq(s.model().state.dialog, "storage")) return error.StorageMissing;
    }
    if (env.get("GROVE_GALLERY_SMOKE") != null and cfg.components) try s.gallery();
    if (env.get("GROVE_SMOKE") != null) try s.smoke();
    if (env.get("GROVE_DRAFT_GUARD")) |scenario| {
        try s.action(.edit, 0);
        try s.key("cmd-a");
        try s.typeText("oak");
        if (core.eq(scenario, "conflict")) {
            try s.competingDraft();
            try s.key("cmd-s");
            try s.settle();
            if (!s.model().rejected or !core.eq(s.model().text(s.w.app, 2), "oak")) return error.DraftLost;
        } else {
            try s.key("escape");
            try s.expectDecision(.file, .close);
        }
    }
    var output = try driver.renderSceneToImage(w.scene(), gp.atlas.deviceSize(@intCast(width), @intCast(height)));
    var pixels = gp.BgraImage.fromBgra(a, width, height, output.bytes) catch |err| {
        output.deinit();
        return err;
    };
    _ = output.intoBytes();
    defer pixels.deinit();
    var png = try gp.apple_image.encodeBgra(a, &pixels, gp.ImageFormat.PNG, .{});
    defer png.deinit();
    try std.Io.Dir.cwd().writeFile(init.io, .{ .sub_path = path, .data = png.bytes() });
}

// Hosted AppKit test. Exercise the real foreground timer and native text
// bridge without showing a window or taking focus from the user.
pub var host_window: ?gp.AnyWindowHandle = null;
pub var host_passed = false;
pub fn verifyHost(app: *gp.App) !void {
    defer app.quit();
    const handle = host_window orelse return error.WindowMissing;
    const host = try handle.resolve(app);
    try host.draw(true);
    const w = host.window;
    const root = handle.downcast(Model) orelse return error.MissingRoot;
    if (core.eq((try root.read(app)).state.dialog, "new_issue")) {
        _ = try w.dispatchKeystroke(.{ .key = "x", .key_char = "x" });
        try host.draw(true);
        if (host.observers.close.invoke(.{w}) orelse true) return error.NativeVetoMissing;
        try host.draw(true);
        const pending = (try root.read(app)).leaving orelse return error.NativeGuardMissing;
        if (pending.target != null or pending.kind != .issue) return error.NativeGuardWrong;
        _ = try w.dispatchKeystroke(.{ .key = "escape" });
        try host.draw(true);
        if (!core.eq((try root.read(app)).text(app, 1), "x")) return error.NativeDraftLost;
        host_passed = true;
        return;
    }
    if (!(host.observers.close.invoke(.{w}) orelse return error.NativeVetoMissing)) return error.EmptyWindowBlocked;
    _ = try w.dispatchKeystroke(.{ .key = "f", .modifiers = .{ .platform = true } });
    try host.draw(true);
    _ = try w.dispatchKeystroke(.{ .key = "r", .key_char = "r" });
    try host.draw(true);
    const m = try root.read(app);
    if (!core.eq(m.text(app, 0), "r")) return error.HostTypingFailed;
    host_passed = true;
}
