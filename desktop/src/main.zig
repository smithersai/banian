//! Banian for macOS. No network service or separate UI runtime is needed.
const std = @import("std");
const gp = @import("zgpui");
const options = @import("options");
const input = @import("input.zig");
const view = @import("views.zig");
const listener = @import("listener.zig");
pub const core = @import("core.zig");
const gallery = @import("gallery.zig");
const eq = core.eq;
const Str = core.Str;
const px = gp.px;
const App = gp.App;
const Window = gp.Window;
const Job = core.Job;
const Field = input.TextInput;
const FieldHandle = gp.Entity(Field);
pub const Cx = gp.Context(Model);
const a = std.heap.c_allocator;
pub const Verb = enum {
    choose,
    retry,
    dismiss,
    keep_writing,
    leave,
    refresh,
    close,
    storage,
    connect,
    history,
    branches,
    new_issue,
    edit,
    discard,
    confirm_discard,
    issue,
    toggle,
    submit,
    tab,
    open_issues,
    local_review,
    entry,
    up,
    root,
    branch,
    run,
    pair,
    cancel_pair,
    approve,
    revoke,
    copy_invite,
    copy_source,
    copy_readme,
    copy_run_commit,
    copy_log,
    page,
    demo,
};
pub const Intent = struct { verb: Verb, index: usize = 0 };
pub const tabs = [_]Str{ "code", "issues", "changes", "runs", "chat" };

pub const Config = struct {
    repo: ?Str = null,
    components: bool = false,
    trace: bool = false,
    cli: Str = "grove",
    review_helper: ?Str = null,
    host_test: bool = false,
    capture: bool = false,
    pick: ?Str = null,
    page: usize = 0,
    pub fn parse(args: []const Str) !Config {
        if (args.len == 0) return .{};
        if (args.len == 1 and eq(args[0], "--components")) return .{ .components = true };
        if (args.len == 2 and eq(args[0], "--repo") and std.fs.path.isAbsolute(args[1])) return .{ .repo = args[1] };
        return error.InvalidArguments;
    }
    pub fn call(self: *const Config, w: *Window, app: *App) !gp.Entity(Model) {
        return app.new(Model, &Init{ .config = self.*, .window = w });
    }
};
const Init = struct {
    config: Config,
    window: *Window,
    pub fn call(self: *const Init, cx: *Cx) !Model {
        const app = cx.app;
        var fields: [3]FieldHandle = undefined;
        var count: usize = 0;
        errdefer for (fields[0..count]) |*f| f.deinit();
        for (&fields, 0..) |*f, i| {
            var editor = Field{ .allocator = app.allocator, .focus_handle = (try app.focusHandle()).tabStop(true), .multiline = i == 2 };
            f.* = app.create(editor) catch |err| {
                editor.deinit();
                return err;
            };
            count += 1;
        }
        var m = Model{ .cfg = self.config, .focus = try app.focusHandle(), .keep_focus = (try app.focusHandle()).tabStop(true), .fields = fields, .list = try .init(app.allocator), .page = try .init(app.allocator), .demo = .{ .page = self.config.page } };
        count = 0;
        errdefer m.deinit();
        try self.window.focus(&m.focus, app);
        m.art = try view.Art.init(app.allocator);
        if (self.config.repo) |path| try m.open(path, cx);
        if (self.config.components or self.config.repo != null) try m.watch(cx);
        return m;
    }
};
fn tick(m: *Model, cx: *Cx) std.Io.Duration {
    if (options.capture and m.cfg.host_test and m.active == null) {
        m.cfg.host_test = false;
        cx.app.deferCallback(@import("capture.zig").verifyHost) catch cx.app.quit();
        return .fromSeconds(1);
    }
    m.step(cx) catch {
        m.message = "Banian couldn’t update the view. Keep a copy of unsaved text and try again.";
        cx.notify();
    };
    // Keep background work responsive without waking on every frame.
    if (m.active != null or m.picker != null) return .fromMilliseconds(16);
    if (m.cfg.components and m.demo.page == 2) return .fromMilliseconds(50);
    return .fromMilliseconds(if (m.snapshot == null) @as(i64, 250) else 80);
}
fn now(app: *App) i64 {
    return std.Io.Clock.awake.now(app.io).toMilliseconds();
}
fn transient(action: core.Action) bool {
    return switch (action) {
        .draft, .scroll, .search, .poll => true,
        else => false,
    };
}

// The workspace has one shared draft slot. Even a draft which has been
// acknowledged by the core will be cleared by navigation or dialog changes.
pub const Draft = enum {
    file,
    issue,
    comment,
    chat,

    fn current(s: *const core.Workspace, title: Str, body: Str) ?Draft {
        if (eq(s.dialog, "edit")) return if (eq(body, s.content orelse "")) null else .file;
        if (eq(s.dialog, "new_issue")) return if (title.len > 0 or body.len > 0) .issue else null;
        if (s.dialog.len > 0 or body.len == 0) return null;
        if (eq(s.tab, "chat")) return .chat;
        if (eq(s.tab, "issues") and s.selected > 0) return .comment;
        return null;
    }
};

pub const Leave = struct {
    // A null target closes the window. This decision belongs to this Mac
    // window only and never becomes a dialog an agent can answer.
    target: ?Intent,
    kind: ?Draft,
    field: usize,
    revisions: [3]usize,
    version: i64,
};

fn clearsDraft(verb: Verb) bool {
    return switch (verb) {
        .tab, .open_issues, .issue, .branch, .root, .up, .entry, .close, .connect, .history, .branches, .storage, .new_issue, .edit, .discard, .run => true,
        else => false,
    };
}

fn windowShouldClose(w: *Window, app: *App) !bool {
    var root = try w.root(Model) orelse return true;
    defer root.deinit();
    return root.update(app, Model.allowClose);
}

pub const Model = struct {
    cfg: Config,
    focus: gp.FocusHandle,
    keep_focus: gp.FocusHandle,
    fields: [3]FieldHandle,
    revisions: [3]usize = .{ 0, 0, 0 },
    timer: ?gp.Task(void) = null,
    picker: ?gp.platform.PathsTask = null,
    art: ?view.Art = null,
    repo: Str = "",
    state: core.Workspace = .{},
    snapshot: ?*Job = null,
    active: ?*Job = null,
    sync: ?*Job = null,
    generation: u64 = 0,
    message: ?Str = null,
    passive: bool = false,
    rejected: bool = false,
    // The last locally changed field, even after a draft acknowledgement.
    // An agent's change to a different field must not erase local typing.
    writer: ?usize = null,
    leaving: ?Leave = null,
    discarding: bool = false,
    reload_at: ?[3]usize = null,
    queued: ?Intent = null,
    dirty_search: bool = false,
    dirty_body: bool = false,
    edit_at: i64 = 0,
    scroll_at: i64 = 0,
    last_scroll: i64 = 0,
    poll_at: i64 = 0,
    sync_at: i64 = 0,
    failures: u8 = 0,
    focus_next: ?usize = null,
    files: std.ArrayList(usize) = .empty,
    list: gp.UniformListScrollHandle,
    page: gp.ScrollHandle,
    demo: gallery.Gallery,
    next_title: bool = false,
    fn watch(self: *Model, cx: *Cx) !void {
        if (self.timer == null and !self.cfg.capture) self.timer = try listener.repeat(Model, cx, .fromMilliseconds(16), tick);
    }
    pub fn deinit(self: *Model) void {
        if (self.timer) |*t| t.deinitOnOwner();
        if (self.picker) |*p| p.deinitOnOwner();
        for ([_]?*Job{ self.active, self.sync, self.snapshot }) |j| if (j) |it| it.release();
        if (self.art) |*art| art.deinit();
        self.focus.deinit();
        self.keep_focus.deinit();
        for (&self.fields) |*f| f.deinit();
        self.files.deinit(a);
        a.free(self.repo);
        self.page.deinit();
        self.list.deinit();
    }
    pub fn text(self: *const Model, app: *App, i: usize) Str {
        return self.fields[i].read(app).content;
    }
    fn load(self: *Model, app: *App, i: usize, value: Str) !void {
        var borrow = try self.fields[i].asMut(app);
        defer borrow.deinit();
        try borrow.getMut().load(value);
    }
    pub fn open(self: *Model, path: Str, cx: *Cx) !void {
        if (self.cfg.components or self.rejected) return;
        if (!std.unicode.utf8ValidateSlice(path) or !std.fs.path.isAbsolute(path)) {
            self.fail("folder_path_invalid", cx);
            return;
        }
        const copy = try a.dupe(u8, path);
        a.free(self.repo);
        self.repo = copy;
        for ([_]?*Job{ self.active, self.sync, self.snapshot }) |j| if (j) |it| it.release();
        self.snapshot = null;
        self.active = null;
        self.sync = null;
        self.generation +%= 1;
        self.state = .{};
        self.files.clearRetainingCapacity();
        self.rejected = false;
        self.writer = null;
        self.message = null;
        self.failures = 0;
        self.queued = null;
        self.dirty_body = false;
        self.dirty_search = false;
        self.focus_next = 3;
        self.scroll_at = 0;
        self.sync_at = 0;
        try self.start(.{ .action = .state }, cx);
    }
    fn fail(self: *Model, reason: Str, cx: *Cx) void {
        self.message = core.problem(reason);
        self.passive = false;
        cx.notify();
    }
    fn start(self: *Model, req: core.Request, cx: *Cx) !void {
        std.debug.assert(self.active == null);
        var r = req;
        r.repo = self.repo;
        if (self.snapshot != null and r.action != .state and r.action != .poll) r.expected_version = self.state.version;
        self.active = try Job.start(r, now(cx.app));
        if (!transient(req.action)) cx.notify();
    }
    fn filter(self: *Model, app: *App) !void {
        self.files.clearRetainingCapacity();
        const query = self.text(app, 0);
        for ([_]bool{ true, false }) |dir| {
            for (self.state.entries, 0..) |e, i| {
                if (eq(e.kind, "dir") != dir) continue;
                if (query.len == 0 or std.ascii.findIgnoreCase(e.name, query) != null) try self.files.append(a, i);
            }
        }
    }
    pub fn observe(self: *Model, cx: *Cx) !void {
        for (self.fields, 0..) |f, i| {
            const field = f.read(cx.app);
            if (self.revisions[i] == field.revision or field.marked != null) continue;
            self.revisions[i] = field.revision;
            if (!self.cfg.components) {
                if (i == 0) {
                    self.dirty_search = true;
                    try self.filter(cx.app);
                } else {
                    self.dirty_body = true;
                    self.writer = i;
                }
                self.edit_at = now(cx.app) + 180;
            }
            cx.notify();
        }
    }
    fn receive(self: *Model, job: *Job, cx: *Cx) !void {
        const app = cx.app;
        const action = job.request.action;
        const read = action == .poll or action == .state;
        const time = now(app);
        var retain = false;
        defer if (!retain) job.release();
        if (self.cfg.trace and action != .poll) std.debug.print("Banian {s} response_ms={d}\n", .{ @tagName(action), time - job.started });
        self.poll_at = time + 550;
        const reload = self.reload_at;
        self.reload_at = null;
        const discarding = self.discarding;
        self.discarding = false;
        if (job.failure) |reason| {
            self.queued = null;
            if (read) {
                if (reload != null) {
                    self.message = "Banian couldn’t reload the workspace. Your draft is still here. Press ⌘R to try again.";
                    self.passive = false;
                    cx.notify();
                } else if (self.message == null or self.passive) {
                    self.fail(reason, cx);
                    self.passive = true;
                }
                self.failures +|= 1;
                self.poll_at = if (core.retryMs(self.failures)) |ms| time + ms else std.math.maxInt(i64);
            } else {
                if (discarding) {
                    // A failed transition did not discard anything. Preserve
                    // the local text and never retry the navigation implicitly.
                    self.rejected = true;
                    self.dirty_body = true;
                }
                switch (action) {
                    .draft, .edit, .issue, .chat, .comment => {
                        self.rejected = true;
                        self.dirty_body = true;
                    },
                    .search => self.dirty_search = false,
                    else => {},
                }
                self.queued = null;
                self.fail(reason, cx);
                self.failures = 1;
                self.poll_at = time;
            }
            return;
        }
        self.failures = 0;
        const next = job.data orelse return;
        const old = self.state;
        const moved = !eq(old.repo, next.repo) or !eq(old.path, next.path) or !eq(old.branch, next.branch) or !eq(old.tab, next.tab) or old.selected != next.selected;
        const dialog_changed = !eq(old.dialog, next.dialog);
        const reset = dialog_changed or moved or !eq(old.head, next.head);
        // A queued action only names a row in the current snapshot. Never
        // replay it against a different agent, branch, issue or directory.
        if (read and old.version != next.version) self.queued = null;
        if (reload) |versions| if (std.mem.eql(usize, &versions, &self.revisions)) {
            self.rejected = false;
            self.writer = null;
            self.dirty_body = false;
            self.message = null;
            self.focus_next = if (eq(next.dialog, "edit")) 2 else if (eq(next.dialog, "new_issue")) 1 else 3;
        };
        const protect = self.dirty_body or self.rejected or (read and self.writer != null and self.draft(app) != null);
        if (protect and (reset or (read and (!eq(old.body, next.body) or !eq(old.title, next.title))))) {
            self.fail("stale_selection", cx);
            self.rejected = true;
            self.queued = null;
            self.poll_at = std.math.maxInt(i64);
            return;
        }
        if (self.passive or (!read and !transient(action))) {
            self.message = null;
            self.passive = false;
        }
        if (!read and !transient(action)) self.rejected = false;
        if (reset) {
            self.focus_next = if (eq(next.dialog, "edit")) 2 else if (eq(next.dialog, "new_issue")) 1 else 3;
            self.next_title = !eq(old.repo, next.repo);
        }
        if (moved or (next.scroll != old.scroll and action != .scroll and self.scroll_at == 0)) {
            self.last_scroll = @max(0, next.scroll);
            const y = -@as(f32, @floatFromInt(self.last_scroll));
            self.page.setOffset(.init(px(0), px(y)));
            self.list.state.base_handle.setOffset(.init(px(0), px(y)));
            self.scroll_at = 0;
        }
        if (moved) self.dirty_search = false;
        if (!self.dirty_search) try self.load(app, 0, next.query);
        if (!self.dirty_body and !self.rejected) {
            try self.load(app, 1, next.title);
            try self.load(app, 2, next.body);
            if (reset or action == .chat or action == .comment or action == .issue or discarding) self.writer = null;
        }
        if (!eq(next.sync, old.sync) or !eq(next.branch, old.branch)) self.sync_at = 0;
        const prev = self.snapshot;
        self.snapshot = job;
        retain = true;
        self.state = next;
        if (prev) |last| last.release();
        try self.filter(app);
        cx.notify();
    }
    pub fn step(self: *Model, cx: *Cx) !void {
        try self.observe(cx);
        if (self.cfg.components) return;
        const time = now(cx.app);
        if (self.picker) |*p| if (p.isReady()) {
            const result = p.poll(.noop);
            self.picker = null;
            switch (result) {
                .ready => |outcome| switch (outcome) {
                    .success => |selection| if (selection) |data| {
                        var paths = data;
                        defer paths.deinit();
                        if (paths.items.len > 0 and !self.rejected and self.active == null) try self.open(paths.items[0].bytes, cx);
                    },
                    else => self.fail("folder_picker_failed", cx),
                },
                .cancelled => {},
                else => self.fail("folder_picker_failed", cx),
            }
        };
        if (self.active) |job| if (job.done.load(.acquire)) {
            self.active = null;
            try self.receive(job, cx);
        };
        if (self.sync) |job| if (job.done.load(.acquire)) {
            if (job.failure) |reason| if (self.message == null) self.fail(reason, cx);
            self.sync = null;
            job.release();
        };
        const s = &self.state;
        if (self.snapshot == null or self.picker != null or self.leaving != null) return;
        if (!eq(s.sync, "off") and s.sync.len != 0 and s.branch.len != 0 and self.sync == null and time >= self.sync_at) {
            self.sync_at = time + 30000;
            self.sync = try Job.start(.{ .action = .sync_tick, .repo = self.repo, .branch = s.branch }, time);
        }
        if (self.active != null) return;
        if (!self.rejected) {
            if (self.queued) |intent| {
                self.queued = null;
                return self.invoke(intent, cx);
            }
            if (self.dirty_search and time >= self.edit_at) {
                try self.start(.{ .action = .search, .query = self.text(cx.app, 0) }, cx);
                self.dirty_search = false;
                return;
            }
            if (self.dirty_body and time >= self.edit_at) {
                try self.start(.{ .action = .draft, .title = self.text(cx.app, 1), .body = self.text(cx.app, 2) }, cx);
                self.dirty_body = false;
                return;
            }
            if (s.dialog.len == 0) {
                const scroll = if (self.usesList()) self.list.state.base_handle else self.page;
                const y: i64 = @intFromFloat(@round(@max(0, -scroll.offset().y.value)));
                if (y != self.last_scroll) {
                    self.last_scroll = y;
                    self.scroll_at = time + 220;
                }
                if (self.scroll_at != 0 and time >= self.scroll_at) {
                    self.scroll_at = 0;
                    if (y != s.scroll) return self.start(.{ .action = .scroll, .scroll = y }, cx);
                }
            }
        }
        if (!self.rejected and time >= self.poll_at) try self.start(if (self.failures > 0) .{ .action = .state } else .{ .action = .poll, .version = s.version }, cx);
    }
    pub fn usesList(self: *const Model) bool {
        return eq(self.state.tab, "changes") or (eq(self.state.tab, "code") and (self.state.content != null or self.state.entries.len > 150));
    }
    pub fn command(self: *const Model, arena: std.mem.Allocator) !Str {
        const inv = self.state.pairing orelse return error.MissingCode;
        return std.fmt.allocPrint(arena, "{s} connect --repo {s} --code {s} --name NAME", .{ try core.shellArg(arena, self.cfg.cli), try core.shellArg(arena, self.repo), try core.shellArg(arena, inv.code) });
    }
    fn draft(self: *const Model, app: *App) ?Draft {
        return Draft.current(&self.state, self.text(app, 1), self.text(app, 2));
    }
    fn ask(self: *Model, target: ?Intent, kind: ?Draft, cx: *Cx) void {
        self.queued = null;
        self.leaving = .{
            .target = target,
            .kind = kind,
            .field = self.writer orelse if (eq(self.state.dialog, "new_issue")) 1 else 2,
            .revisions = self.revisions,
            .version = self.state.version,
        };
        self.focus_next = 3;
        cx.notify();
    }
    pub fn allowClose(self: *Model, cx: *Cx) !bool {
        if (self.cfg.components or self.snapshot == null) return true;
        if (self.leaving != null) return false;
        try self.observe(cx);
        const kind = self.draft(cx.app);
        if (kind == null and !self.rejected and !self.dirty_body and self.reload_at == null) return true;
        if (self.active) |job| if (!transient(job.request.action)) {
            self.fail("action_pending", cx);
            return false;
        };
        self.ask(null, kind, cx);
        return false;
    }
    fn keepWriting(self: *Model, cx: *Cx) void {
        const decision = self.leaving orelse return;
        self.leaving = null;
        self.focus_next = decision.field;
        cx.notify();
    }
    pub fn confirmLeave(self: *Model, w: *Window, cx: *Cx) !void {
        const decision = self.leaving orelse return;
        try self.observe(cx);
        self.keepWriting(cx);
        if (!std.mem.eql(usize, &decision.revisions, &self.revisions)) return;
        const target = decision.target orelse return w.removeWindow();
        if (decision.version != self.state.version or self.active != null) return;
        try self.request(target, cx, true);
    }
    pub fn invoke(self: *Model, intent: Intent, cx: *Cx) anyerror!void {
        if (self.leaving != null) {
            if (intent.verb == .keep_writing) self.keepWriting(cx);
            return;
        }
        try self.request(intent, cx, false);
    }
    fn request(self: *Model, intent: Intent, cx: *Cx, confirmed: bool) anyerror!void {
        const op = intent.verb;
        const i = intent.index;
        const app = cx.app;
        try self.observe(cx);
        if (self.cfg.components) {
            if (op == .page) {
                self.demo = .{ .page = i };
                self.focus_next = 3;
                self.page.setOffset(.init(px(0), px(0)));
            }
            if (op == .demo) {
                self.demo.act(@fromBackingInt(@intCast(i)));
                if (self.demo.dialog or self.demo.menu) self.focus_next = 3;
            }
            if (op == .close) {
                self.demo.dismiss();
                self.focus_next = 3;
            }
            cx.notify();
            return;
        }
        const s = &self.state;
        switch (op) {
            .dismiss => {
                self.message = null;
                cx.notify();
                return;
            },
            .copy_source, .copy_readme, .copy_run_commit, .copy_log, .copy_invite => {
                var arena = std.heap.ArenaAllocator.init(a);
                defer arena.deinit();
                const value = switch (op) {
                    .copy_source => s.content orelse return,
                    .copy_readme => s.readme orelse return,
                    .copy_run_commit => s.runs[i].commit() orelse return,
                    .copy_log => s.runs[i].log,
                    else => try self.command(arena.allocator()),
                };
                app.writeClipboard(.standard, try gp.ClipboardItem.newString(app.allocator, value));
                return;
            },
            else => {},
        }
        if (self.rejected and op != .refresh and op != .submit) {
            self.fail("draft_blocked", cx);
            return;
        }
        if (self.picker != null) return;
        if (self.active) |pending| {
            if (transient(pending.request.action) and self.queued == null) self.queued = intent;
            return;
        }
        if (op == .choose) {
            if (self.dirty_body or self.dirty_search) {
                self.queued = intent;
                self.edit_at = 0;
                if (self.dirty_body) {
                    try self.start(.{ .action = .draft, .title = self.text(app, 1), .body = self.text(app, 2) }, cx);
                    self.dirty_body = false;
                } else {
                    try self.start(.{ .action = .search, .query = self.text(app, 0) }, cx);
                    self.dirty_search = false;
                }
                return;
            }
            if (options.capture and self.cfg.capture) if (self.cfg.pick) |path| return self.open(path, cx);
            try self.watch(cx);
            if (self.picker == null) self.picker = app.promptForPaths(.{ .directories = true, .files = false, .multiple = false, .prompt = .newStatic("Choose a folder") });
            return;
        }
        if (op == .retry and self.repo.len != 0) return self.start(.{ .action = .state }, cx);
        if (self.snapshot == null) return;
        const reload = op == .refresh and self.rejected;
        if (!confirmed and (reload or clearsDraft(op))) {
            const kind = self.draft(app);
            if (kind != null or reload) return self.ask(intent, kind, cx);
        }
        if (reload) {
            try self.start(.{ .action = .state }, cx);
            self.reload_at = self.revisions;
            return;
        }
        if (!confirmed and op != .submit and op != .close and self.dirty_body) {
            self.queued = intent;
            try self.start(.{ .action = .draft, .title = self.text(app, 1), .body = self.text(app, 2) }, cx);
            self.dirty_body = false;
            return;
        }
        if (op == .local_review) {
            if (!eq(s.tab, "changes") or s.dialog.len != 0) return;
            @import("review.zig").open(app.io, self.cfg.review_helper, self.repo, s.branch, s.head) catch {
                self.message = "Local review couldn’t open. Use the bundled Banian app and select the checked-out branch.";
                cx.notify();
            };
            return;
        }
        var arena = std.heap.ArenaAllocator.init(a);
        defer arena.deinit();
        const tmp = arena.allocator();
        const req: core.Request = switch (op) {
            .refresh => .{ .action = .refresh },
            .root => .{ .action = .open, .path = "" },
            .up => .{ .action = .open, .path = std.fs.path.dirname(s.path) orelse "" },
            .entry => .{ .action = .open, .path = try std.fs.path.join(tmp, &.{ s.path, s.entries[i].name }) },
            .branch => .{ .action = .branch, .branch = s.branches[i] },
            .issue => .{ .action = .select, .selected = if (i == 0) 0 else s.issues[i - 1].id },
            .toggle => .{ .action = .toggle, .selected = s.selected },
            .tab => .{ .action = .tab, .tab = tabs[i] },
            .open_issues => .{ .action = .tab, .tab = "issues" },
            .run => .{ .action = .dialog, .dialog = try std.fmt.allocPrint(tmp, "run-{d}", .{s.runs[i].id}) },
            .pair => .{ .action = .pair },
            .cancel_pair => .{ .action = .cancel_pair },
            .approve => if (s.pairing != null and s.pairing.?.name.len > 0) .{ .action = .approve, .code = s.pairing.?.code } else return,
            .revoke => .{ .action = .revoke, .id = s.agents[i].id },
            .confirm_discard => .{ .action = .discard, .path = s.path },
            .submit => blk: {
                const body = self.text(app, 2);
                if (eq(s.dialog, "new_issue")) break :blk .{ .action = .issue, .title = self.text(app, 1), .body = body };
                if (eq(s.dialog, "edit")) break :blk .{ .action = .edit, .path = s.path, .head = s.head, .body = body };
                if (eq(s.tab, "chat") and s.dialog.len == 0) break :blk .{ .action = .chat, .body = body };
                if (eq(s.tab, "issues") and s.selected > 0 and s.dialog.len == 0) break :blk .{ .action = .comment, .selected = s.selected, .body = body };
                return;
            },
            .close, .storage, .connect, .history, .branches, .new_issue, .edit, .discard => .{ .action = .dialog, .dialog = switch (op) {
                .close => "",
                .branches => "branch",
                else => @tagName(op),
            } },
            else => return,
        };
        try self.start(req, cx);
        self.discarding = confirmed;
        if (op == .submit or op == .close or confirmed) self.dirty_body = false;
    }
    pub fn focused(self: *const Model, w: *Window, app: *App) ?usize {
        for (self.fields, 0..) |field, i| if (w.isFocused(field.read(app).focus_handle.id)) return i;
        return null;
    }
    pub fn keys(self: *Model, event: *const gp.KeyDownEvent, w: *Window, cx: *Cx) !void {
        const k = event.keystroke;
        const key = k.key;
        const cmd = k.modifiers.platform;
        const field = self.focused(w, cx.app);
        const enter = eq(key, "enter") or eq(key, "return");
        var op: ?Verb = null;
        if (self.leaving != null and !eq(key, "tab")) {
            if (eq(key, "escape") and !event.is_held) self.keepWriting(cx) else if (!cmd) return;
        } else if (cmd and (eq(key, "q") or eq(key, "w"))) {
            if (!event.is_held and try self.allowClose(cx)) w.removeWindow();
        } else if (eq(key, "tab") and !cmd) {
            if (self.cfg.components) self.demo.menu = false;
            if (k.modifiers.shift) w.focusPrev() else w.focusNext();
        } else if (self.cfg.components and cmd and key.len == 1 and key[0] >= '1' and key[0] <= '7') try self.invoke(.{ .verb = .page, .index = key[0] - '1' }, cx) else if (self.cfg.components and self.demo.menu and field == null and self.demo.menuKey(key)) {
            cx.notify();
        } else if (eq(key, "escape") and !event.is_held) {
            if (self.state.dialog.len > 0 or self.cfg.components) op = .close;
            try w.focus(&self.focus, cx.app);
        } else if (cmd and eq(key, "o")) op = .choose else if (cmd and eq(key, "u") and k.modifiers.shift and field == null and self.state.dialog.len == 0) op = .storage else if (cmd and eq(key, "r") and !event.is_held) op = .refresh else if (cmd and eq(key, "f") and eq(self.state.tab, "code") and self.state.content == null and self.state.dialog.len == 0) try w.focus(&self.fields[0].read(cx.app).focus_handle, cx.app) else if (cmd and ((eq(key, "s") and eq(self.state.dialog, "edit")) or enter) and !event.is_held) op = .submit else if (enter and field != null) {
            if (field == 1) try w.focus(&self.fields[2].read(cx.app).focus_handle, cx.app) else if (field == 2) {
                const Insert = struct {
                    win: *Window,
                    pub fn call(j: *const @This(), f: *Field, context: *gp.Context(Field)) !void {
                        try f.replaceTextInRange(null, "\n", j.win, context);
                    }
                };
                try self.fields[2].update(cx.app, &Insert{ .win = w });
            } else self.edit_at = 0;
        } else if (enter and self.snapshot == null and w.isFocused(self.focus.id)) op = .choose else return;
        cx.app.stopPropagation();
        w.preventDefault();
        if (op) |verb| try self.invoke(.{ .verb = verb }, cx);
    }
    pub fn render(self: *Model, w: *Window, cx: *Cx) !gp.Div(Window) {
        if (self.focus_next) |i| {
            self.focus_next = null;
            try w.focus(if (self.leaving != null) &self.keep_focus else if (i < 3) &self.fields[i].read(cx.app).focus_handle else &self.focus, cx.app);
        }
        if (self.next_title) {
            self.next_title = false;
            const title = try std.fmt.allocPrint(a, "{s} — Banian", .{self.state.repo});
            defer a.free(title);
            if (w.host != null) try w.setWindowTitle(title);
        }
        return view.render(self, w, cx);
    }
};

pub fn setup(app: *App) !void {
    try input.bind(app);
    app.textSystem().addFonts(&.{ @embedFile("newsreader-normal.ttf"), @embedFile("newsreader-italic.ttf") }) catch {};
}
const Launch = struct {
    config: Config,
    launched: bool = false,
    pub fn call(self: *Launch, cx: *App) !void {
        errdefer cx.quit();
        try setup(cx);
        const handle = try cx.openWindow(.{ .focus = !self.config.host_test, .show = !self.config.host_test, .window_bounds = .centered(null, gp.size(px(1220), px(810)), cx.platform().displayContext()), .window_min_size = gp.size(px(760), px(530)), .titlebar = .{ .title = .newStatic("Banian"), .appears_transparent = true, .traffic_light_position = .init(px(18), px(25)) } }, &self.config);
        self.launched = true;
        const host = try handle.erase().resolve(cx);
        try host.window.onWindowShouldClose(windowShouldClose);
        if (options.capture and self.config.host_test) @import("capture.zig").host_window = handle.erase() else cx.activate(true);
    }
};
pub fn main(init: std.process.Init) !void {
    const args = try init.minimal.args.toSlice(init.arena.allocator());
    var cfg = Config.parse(args[1..]) catch {
        std.debug.print("Usage: Banian [--repo /absolute/path | --components]\n", .{});
        return error.InvalidArguments;
    };
    cfg.trace = init.environ_map.get("GROVE_TRACE") != null;
    const exe = try std.process.executablePathAlloc(init.io, init.arena.allocator());
    if (std.fs.path.dirname(exe)) |dir| if (std.fs.path.dirname(dir)) |contents| {
        if (eq(std.fs.path.basename(contents), "Contents")) {
            cfg.cli = try std.fs.path.join(init.arena.allocator(), &.{ contents, "Helpers", "grove" });
            cfg.review_helper = try std.fs.path.join(init.arena.allocator(), &.{ contents, "Helpers", "BanianReview" });
        }
    };
    if (options.capture) if (init.environ_map.get("GROVE_CAPTURE")) |file| return @import("capture.zig").run(init, cfg, file);
    if (options.capture) cfg.host_test = cfg.repo != null and init.environ_map.get("GROVE_HOST_TEST") != null;
    var application = try gp.gpui_platform.init(a, init.io, false, .{ .quit_mode = .last_window_closed });
    defer application.deinit();
    var launch = Launch{ .config = cfg };
    try application.run(&launch);
    if (options.capture and cfg.host_test and !@import("capture.zig").host_passed) return error.NativeInputFailed;
    if (!launch.launched) return error.ApplicationDidNotLaunch;
}
test "launch options never select an implicit project" {
    _ = @import("review.zig");
    try std.testing.expect((try Config.parse(&.{})).repo == null);
    try std.testing.expect((try Config.parse(&.{"--components"})).components);
    try std.testing.expectError(error.InvalidArguments, Config.parse(&.{ "--repo", "." }));
    try std.testing.expectError(error.InvalidArguments, Config.parse(&.{ "--components", "--repo", "/tmp" }));
}
test "the file guard compares with the saved file, including an empty replacement" {
    const s = core.Workspace{ .dialog = "edit", .edited = true, .content = "sprout", .body = "seed" };
    try std.testing.expect(Draft.current(&s, "", "sprout") == null);
    try std.testing.expect(Draft.current(&s, "", "seed") == .file);
    try std.testing.expect(Draft.current(&s, "", "") == .file);
    try std.testing.expect(Draft.current(&.{ .dialog = "edit", .content = "" }, "", "") == null);
}
test "unsent text is matched to the active composer only" {
    const issue = core.Workspace{ .tab = "issues", .selected = 7, .dialog = "new_issue" };
    try std.testing.expect(Draft.current(&issue, "芽", "") == .issue);
    try std.testing.expect(Draft.current(&issue, "", "body") == .issue);
    try std.testing.expect(Draft.current(&issue, "", "") == null);
    try std.testing.expect(Draft.current(&.{ .tab = "issues", .selected = 7 }, "", " ") == .comment);
    try std.testing.expect(Draft.current(&.{ .tab = "chat" }, "", "芽") == .chat);
    try std.testing.expect(Draft.current(&.{ .tab = "chat", .dialog = "connect" }, "", "text") == null);
    try std.testing.expect(Draft.current(&.{ .tab = "code" }, "old", "old") == null);
}
test "guard covers navigation and shared dialogs without blocking submission or pairing decisions" {
    for ([_]Verb{ .tab, .issue, .close, .storage, .branch, .open_issues, .connect }) |v| try std.testing.expect(clearsDraft(v));
    for ([_]Verb{ .submit, .toggle, .refresh, .approve, .revoke, .dismiss, .copy_source }) |v| try std.testing.expect(!clearsDraft(v));
}
test {
    _ = input;
    _ = core;
    _ = gallery;
    _ = view;
}
