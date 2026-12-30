//! The Hub ABI owns its response until grove_free. Parsing, line indexing and
//! Git calls run off the window thread. The view only observes completed work.
const std = @import("std");
const alloc = std.heap.c_allocator;
pub const Str = []const u8;
pub fn eq(a: Str, b: Str) bool {
    return std.mem.eql(u8, a, b);
}

pub const Commit = struct {
    head: Str = "",
    message: Str = "",
    author: Str = "",
    created: i64 = 0,
};

pub const Entry = struct {
    name: Str = "",
    kind: Str = "",
    size: ?u64 = null,
    message: ?Str = null,
    created: ?i64 = null,
};

pub const Message = struct {
    author: Str = "",
    body: Str = "",
    created: i64 = 0,
};

pub const Issue = struct {
    id: i64 = 0,
    title: Str = "",
    body: Str = "",
    author: Str = "",
    created: i64 = 0,
    open: bool = false,
    comments: []const Message = &.{},
};

pub const Agent = struct {
    id: Str = "",
    name: Str = "",
    location: Str = "",
    branch: Str = "",
};

pub const Invitation = struct {
    code: Str = "",
    name: Str = "",
};

pub const Run = struct {
    id: i64 = 0,
    command: Str = "",
    status: Str = "",
    location: Str = "",
    branch: Str = "",
    head: ?Str = null,
    log: Str = "",
    exit_code: ?i64 = null,
    created: i64 = 0,
    has_changes: bool = false,

    // Only the run's own full object ID identifies its input. A branch can move.
    pub fn commit(self: Run) ?Str {
        const id = self.head orelse return null;
        if (id.len != 40 and id.len != 64) return null;
        for (id) |ch| if (!std.ascii.isHex(ch)) return null;
        if (std.mem.allEqual(u8, id, '0')) return null;
        return id;
    }
};

pub const Storage = struct {
    status: Str = "",
    reason: ?Str = null,
    scope: Str = "",
    basis: Str = "",
    views: ?u64 = null,
    used_bytes: ?u64 = null,
    saved_bytes: ?u64 = null,
    baseline_bytes: ?u64 = null,
    shared_bytes: ?u64 = null,
    private_bytes: ?u64 = null,
    edit_bytes: ?u64 = null,
};

pub const Workspace = struct {
    lines: []const Str = &.{},
    widest: usize = 0,
    storage: ?Storage = null,
    version: i64 = 0,
    owner: Str = "",
    repo: Str = "",
    branch: Str = "",
    branches: []const Str = &.{},
    head: Str = "",
    message: Str = "",
    author: Str = "",
    created: i64 = 0,
    history: []const Commit = &.{},
    tab: Str = "",
    path: Str = "",
    entries: []const Entry = &.{},
    kind: Str = "",
    content: ?Str = null,
    readme: ?Str = null,
    edited: bool = false,
    edits_stale: bool = false,
    diff: Str = "",
    diff_source: Str = "",
    issues: []const Issue = &.{},
    selected: i64 = 0,
    chat: []const Message = &.{},
    agents: []const Agent = &.{},
    pairing: ?Invitation = null,
    runs: []const Run = &.{},
    sync: Str = "",
    sync_message: ?Str = null,
    query: Str = "",
    scroll: i64 = 0,
    dialog: Str = "",
    title: Str = "",
    body: Str = "",
};

pub const Action = enum { state, poll, sync_tick, tab, open, branch, dialog, select, toggle, issue, chat, comment, draft, search, scroll, edit, discard, pair, approve, cancel_pair, revoke, refresh };
pub const Request = struct {
    action: Action,
    repo: Str = "",
    version: ?i64 = null,
    expected_version: ?i64 = null,
    branch: ?Str = null,
    path: ?Str = null,
    head: ?Str = null,
    tab: ?Str = null,
    dialog: ?Str = null,
    query: ?Str = null,
    scroll: ?i64 = null,
    selected: ?i64 = null,
    title: ?Str = null,
    body: ?Str = null,
    id: ?Str = null,
    code: ?Str = null,
};
const Envelope = struct { ok: bool, @"error": ?Str = null, data: ?Workspace = null };
extern fn grove_dispatch([*:0]const u8) ?[*:0]u8;
extern fn grove_free([*:0]u8) void;

pub fn problem(reason: Str) Str {
    if (eq(reason, "folder_picker_failed")) return "Banian couldn’t open the folder picker. Try choosing a folder again.";
    if (eq(reason, "folder_path_invalid")) return "Choose a repository with a UTF-8 path.";
    if (eq(reason, "preview_failed")) return "The file preview could not be loaded. Try again.";
    if (eq(reason, "storage_unavailable")) return "Banian encountered a local database error. Try again in a moment.";
    if (eq(reason, "storage_full")) return "The disk or local database is full. Check free space and database limits.";
    if (eq(reason, "storage_read_only")) return "The local database is read-only. Check write access to the Banian data folder.";
    if (eq(reason, "storage_open_failed")) return "Banian couldn’t open its local database. Check that the data folder is accessible.";
    if (eq(reason, "storage_io")) return "Banian couldn’t read or write local data. Check the drive’s connection and health.";
    if (eq(reason, "corrupt_object")) return "Some stored content appears damaged. Check it against a trusted copy.";
    if (eq(reason, "busy")) return "The workspace is busy or Git timed out. Wait a moment and try again.";
    if (eq(reason, "home_must_be_private")) return "The Banian data folder must belong to you and be private. Check its owner and permissions.";
    if (eq(reason, "invalid_home")) return "Banian can’t use its data folder. Check the folder location and permissions.";
    if (eq(reason, "FileNotFound")) return "A required file or folder may have moved. Check its location.";
    if (eq(reason, "project_not_found")) return "This folder isn’t an existing Git root. Choose the repository’s top-level Git folder.";
    if (eq(reason, "draft_blocked")) return "Unsaved text is still here. Copy it somewhere private before pressing ⌘R to reload.";
    if (eq(reason, "action_pending")) return "Wait for the current action to finish, then try again.";
    if (eq(reason, "AccessDenied")) return "Access was denied. Check your file and folder permissions.";
    if (eq(reason, "invalid_repo") or eq(reason, "not_a_repository") or eq(reason, "not_a_git_repository") or eq(reason, "not_repo")) return "Banian couldn’t find a Git repository here. Choose the root folder of an existing Git repository.";
    if (eq(reason, "not_worktree")) return "There’s no Git working tree here. Choose a checked-out repository.";
    if (eq(reason, "not_git_root")) return "This folder isn’t the Git root. Choose the repository’s top-level folder.";
    if (eq(reason, "git_failed")) return "Git couldn’t complete the operation. Check the repository’s status and try again.";
    if (eq(reason, "object_not_found")) return "A repository object is missing. Check the selected revision and restore missing content from a trusted copy.";
    if (eq(reason, "object_too_large")) return "The edit or preview is too large. Keep edit text within 1 MiB or open large files in an external viewer.";
    if (eq(reason, "push_too_large")) return "These edits exceed Banian’s size limit. Keep a private copy before trying a smaller edit.";
    if (eq(reason, "edits_stale")) return "Saved edits are out of date. Compare them with the current files before continuing.";
    if (eq(reason, "stale_version")) return "The workspace changed. Copy any unsaved text somewhere private, then press ⌘R and review the latest version.";
    if (eq(reason, "stale_head")) return "The checked-out revision changed. Review the current version before saving.";
    if (eq(reason, "stale_selection")) return "The view changed while you were typing. Your text is still here. Copy it somewhere private before pressing ⌘R to reload.";
    if (eq(reason, "not_text")) return "This file cannot be opened as text. Use a viewer for this file type.";
    if (eq(reason, "invalid_issue")) return "Give the issue a title and try again.";
    if (eq(reason, "Banian could not allocate a response.")) return "Banian could not allocate a response. Check available memory and try again.";
    if (eq(reason, "request_too_large")) return "This edit is too large. Keep a private copy and try a smaller change.";
    if (eq(reason, "invalid_code") or eq(reason, "expired")) return "The invitation is no longer valid. Create a new one and compare the code again.";
    return "Banian couldn’t complete that action. Try again in a moment.";
}

pub fn indexLines(a: std.mem.Allocator, view: *Workspace) !void {
    const text = if (eq(view.tab, "changes")) view.diff else view.content orelse return;
    if (text.len == 0) return;
    const size = std.mem.countScalar(u8, text, '\n') + @as(usize, @intFromBool(text[text.len - 1] != '\n'));
    const lines = try a.alloc(Str, size);
    var it = std.mem.splitScalar(u8, text, '\n');
    for (lines, 0..) |*line, i| {
        line.* = std.mem.trimEnd(u8, it.next().?, "\r");
        if (line.len > lines[view.widest].len) view.widest = i;
    }
    view.lines = lines;
}

pub const Job = struct {
    arena: std.heap.ArenaAllocator,
    request: Request,
    encoded: [:0]const u8,
    data: ?Workspace = null,
    failure: ?Str = null,
    done: std.atomic.Value(bool) = .init(false),
    references: std.atomic.Value(u8) = .init(1),
    started: i64,
    pub fn create(req: Request, started: i64) !*Job {
        const self = try alloc.create(Job);
        errdefer alloc.destroy(self);
        var arena = std.heap.ArenaAllocator.init(alloc);
        errdefer arena.deinit();
        const a = arena.allocator();
        const bytes = try std.json.Stringify.valueAlloc(a, req, .{ .emit_null_optional_fields = false });
        const encoded = try a.dupeSentinel(u8, bytes, 0);
        const copy = try std.json.parseFromSliceLeaky(Request, a, encoded, .{});
        self.* = .{ .arena = arena, .request = copy, .encoded = encoded, .started = started };
        return self;
    }
    pub fn start(req: Request, started: i64) !*Job {
        const self = try create(req, started);
        errdefer self.release();
        self.references.store(2, .monotonic);
        const thread = std.Thread.spawn(.{}, run, .{self}) catch |err| {
            self.release();
            return err;
        };
        thread.detach();
        return self;
    }
    pub fn release(self: *Job) void {
        if (self.references.fetchSub(1, .acq_rel) == 1) {
            self.arena.deinit();
            alloc.destroy(self);
        }
    }
    fn run(self: *Job) void {
        defer self.release();
        self.execute() catch {
            self.failure = "bad_response";
        };
        self.done.store(true, .release);
    }
    fn execute(self: *Job) !void {
        const ptr = grove_dispatch(self.encoded.ptr) orelse return error.OutOfMemory;
        defer grove_free(ptr);
        const a = self.arena.allocator();
        const res = try std.json.parseFromSliceLeaky(Envelope, a, std.mem.span(ptr), .{ .ignore_unknown_fields = true, .allocate = .alloc_always });
        if (!res.ok) {
            self.failure = res.@"error" orelse "unknown";
            return;
        }
        if (res.data) |s| {
            if (s.repo.len == 0) return error.NoRepository;
            self.data = s;
            try indexLines(a, &self.data.?);
        } else if (self.request.action != .poll and self.request.action != .sync_tick) return error.MissingState;
    }
};

pub fn retryMs(n: u8) ?i64 {
    return switch (n) {
        0 => 550,
        1...5 => @as(i64, 2000) << @intCast(n - 1),
        else => null,
    };
}
pub fn sizes(s: ?Storage) ?[7]u64 {
    const r = s orelse return null;
    if (!eq(r.status, "ready") or !eq(r.basis, "logical_content") or !eq(r.scope, "local_branch_views")) return null;
    const used = r.used_bytes orelse return null;
    const saved = r.saved_bytes orelse return null;
    const baseline = r.baseline_bytes orelse return null;
    const shared = r.shared_bytes orelse return null;
    const private = r.private_bytes orelse return null;
    if (@as(u65, used) + saved != baseline or @as(u65, shared) + private != used) return null;
    return .{ r.views orelse return null, used, saved, baseline, shared, private, r.edit_bytes orelse return null };
}
pub fn shellArg(a: std.mem.Allocator, str: Str) !Str {
    const escaped = try std.mem.replaceOwned(u8, a, str, "'", "'\\''");
    defer a.free(escaped);
    return std.fmt.allocPrint(a, "'{s}'", .{escaped});
}

test "run inputs stay pinned after the same branch advances" {
    const result = try std.json.parseFromSlice(Envelope, std.testing.allocator,
        \\{"ok":true,"data":{"branch":"main","head":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","runs":[
        \\  {"id":2,"branch":"main","head":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
        \\  {"id":1,"branch":"main","head":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","status":"passed"},
        \\  {"id":0,"branch":"main"}
        \\]}}
    , .{ .ignore_unknown_fields = true });
    defer result.deinit();
    const workspace = result.value.data.?;
    try std.testing.expectEqualStrings(workspace.head, workspace.runs[0].commit().?);
    try std.testing.expectEqualStrings("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", workspace.runs[1].commit().?);
    try std.testing.expect(workspace.runs[2].commit() == null);
}
test "run commit accepts full Git IDs and rejects missing or invalid evidence" {
    const sha256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    try std.testing.expectEqualStrings(sha256, (Run{ .head = sha256 }).commit().?);
    for ([_]?Str{ null, "", "abcdef1", "0000000000000000000000000000000000000000", sha256[0..39] ++ "z", sha256[0..41] }) |head| {
        try std.testing.expect((Run{ .head = head }).commit() == null);
    }
}
test "request payload keeps absent keys out, escapes paths and preserves empty dialog" {
    const j = try Job.create(.{ .action = .dialog, .repo = "/a b/雪", .dialog = "", .expected_version = 17 }, 0);
    defer j.release();
    try std.testing.expectEqualStrings("{\"action\":\"dialog\",\"repo\":\"/a b/雪\",\"expected_version\":17,\"dialog\":\"\"}", j.encoded);
}
test "index preserves CRLF, Unicode and empty lines" {
    var v = Workspace{ .content = "abc\r\n🦀\r\n\r\né" };
    try indexLines(std.testing.allocator, &v);
    defer std.testing.allocator.free(v.lines);
    try std.testing.expectEqual(4, v.lines.len);
    try std.testing.expectEqualStrings("🦀", v.lines[v.widest]);
    try std.testing.expectEqualStrings("", v.lines[2]);
}
test "read recovery stops after five retries" {
    try std.testing.expectEqual(550, retryMs(0).?);
    for (1..6) |i| try std.testing.expect(retryMs(@intCast(i)).? > retryMs(@intCast(i - 1)).?);
    try std.testing.expect(retryMs(6) == null);
}
test "only known recovery text reaches the UI" {
    try std.testing.expectEqualStrings(problem("unknown"), problem("/private/file"));
    try std.testing.expect(!eq(problem("stale_version"), problem("busy")));
    try std.testing.expect(!eq(problem("storage_full"), problem("storage_open_failed")));
}
test "local CLI arguments stay single words" {
    const a = std.testing.allocator;
    const s = try shellArg(a, "someone's repo");
    defer a.free(s);
    try std.testing.expectEqualStrings("'someone'\\''s repo'", s);
}
test "zero, repeated, incomplete and overflowing logical content" {
    var s = Storage{ .status = "ready", .basis = "logical_content", .scope = "local_branch_views", .views = 2, .used_bytes = 0, .saved_bytes = 0, .baseline_bytes = 0, .shared_bytes = 0, .private_bytes = 0, .edit_bytes = 0 };
    try std.testing.expectEqual(0, sizes(s).?[1]);
    s.used_bytes = 4;
    s.saved_bytes = 4;
    s.shared_bytes = 4;
    s.baseline_bytes = 8;
    try std.testing.expectEqual(4, sizes(s).?[2]);
    s.edit_bytes = null;
    try std.testing.expect(sizes(s) == null);
    s.edit_bytes = 0;
    s.scope = "remote";
    try std.testing.expect(sizes(s) == null);
    s.scope = "local_branch_views";
    s.used_bytes = std.math.maxInt(u64);
    s.baseline_bytes = 3;
    try std.testing.expect(sizes(s) == null);
    try std.testing.expect(sizes(null) == null);
}
