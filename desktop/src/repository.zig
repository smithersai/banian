//! Repository panels and virtual tree, source and diff rows.
const std = @import("std");
const g = @import("zgpui");
const main = @import("main.zig");
const core = main.core;
const v = @import("views.zig");
const UI = v.UI;
const Div = v.Div;
const Str = core.Str;
const eq = core.eq;
const px = g.px;
const rgb = g.rgb;

pub fn age(u: UI, stamp: i64) !Str {
    if (stamp <= 0) return "";
    const diff = std.Io.Clock.real.now(u.app.io).toSeconds() -| stamp;
    for ([_]i64{ 31536000, 2592000, 86400, 3600, 60 }, [_]Str{ "year", "month", "day", "hour", "minute" }) |duration, name| {
        if (diff >= duration) {
            const n = @divTrunc(diff, duration);
            return u.fmt("{d} {s}{s} ago", .{ n, name, if (n == 1) @as(Str, "") else "s" });
        }
    }
    return "just now";
}
pub fn short(hash: Str) Str {
    return hash[0..@min(7, hash.len)];
}
fn plain(a: std.mem.Allocator, raw: Str) !Str {
    // Only text is rendered. No URL in repository data can initiate a fetch.
    var s = raw;
    var text: std.ArrayList(u8) = .empty;
    while (std.mem.findScalar(u8, s, '[')) |i| {
        const mid = std.mem.findPos(u8, s, i + 1, "](") orelse break;
        const end = std.mem.findScalarPos(u8, s, mid + 2, ')') orelse break;
        try text.appendSlice(a, s[0..if (i > 0 and s[i - 1] == '!') i - 1 else i]);
        try text.appendSlice(a, s[i + 1 .. mid]);
        s = s[end + 1 ..];
    }
    try text.appendSlice(a, s);
    return text.items;
}
fn readme(u: UI, raw: Str) !Div {
    var body = (try u.col()).p5().gap2();
    var it = std.mem.splitScalar(u8, raw, '\n');
    var fenced = false;
    var count: usize = 0;
    while (it.next()) |line| {
        count += 1;
        if (count > 125) {
            body = body.child(try u.note("Open README to continue reading."));
            break;
        }
        if (std.mem.startsWith(u8, line, "```")) {
            fenced = !fenced;
            continue;
        }
        if (line.len == 0) continue;
        if (fenced) {
            body = body.child((try u.text(line, 13, v.muted)).fontFamily("Menlo").bg(rgb(v.ink)).p1());
            continue;
        }
        const label = try plain(u.tmp, std.mem.trimStart(u8, line, "# "));
        body = body.child(if (line[0] == '#') try u.heading(label) else try u.text(label, 14, v.cream));
    }
    const top = (try u.bar()).child(try u.strong("README")).child(try u.space()).child(try u.btn("Copy", .copy_readme));
    return (try u.panel()).child(top).child(body);
}
pub fn fileRow(u: UI, e: core.Entry, intent: main.Intent) !Div {
    const is_dir = eq(e.kind, "dir");
    var row = (try u.control(e.name, intent)).wFull().h(px(38)).px3().roundedSm().hover(g.styled(g.StyleRefinement{}).bg(rgb(v.hover)).finish())
        .child(try v.icons.draw(u.a, if (is_dir) .folder else .file, 16, if (is_dir) v.gold else v.muted))
        .child((try u.text(e.name, 14, if (is_dir) v.accent else v.cream)).flex1().truncate());
    if (e.message) |message| row = row.child((try u.note(message)).flex1().truncate());
    if (e.size) |size| row = row.child(try u.note(try @import("storage.zig").compact(u.tmp, size)));
    if (e.created) |created| if (u.width > 970) {
        row = row.child(try u.note(try age(u, created)));
    };
    return row;
}
fn entry(u: UI, i: usize) !Div {
    const index = u.m.files.items[i];
    return fileRow(u, u.m.state.entries[index], .{ .verb = .entry, .index = index });
}

const Rows = struct {
    weak: g.WeakEntity(main.Model),
    tree: bool,
    pub fn deinit(r: *Rows) void {
        r.weak.deinit();
    }
    pub fn call(r: *Rows, range: g.RowRange, w: *g.Window, app: *g.App, out: *g.UniformListItems(g.Window)) !void {
        var entity = try r.weak.upgrade() orelse return;
        defer entity.deinit();
        const m = entity.read(app);
        var tmp = std.heap.ArenaAllocator.init(app.allocator);
        defer tmp.deinit();
        const u = UI{ .a = app.allocator, .tmp = tmp.allocator(), .m = m, .weak = r.weak, .app = app, .w = w, .width = w.viewportSize().width.value, .height = w.viewportSize().height.value };
        const state = &m.state;
        for (range.start..range.end) |i| {
            if (r.tree) {
                if (i >= m.files.items.len) break;
                try out.append(try entry(u, i));
                continue;
            }
            if (i >= state.lines.len) break;
            const line = state.lines[i];
            const diff = eq(state.tab, "changes");
            const c: u32 = if (!diff or line.len == 0) v.cream else switch (line[0]) {
                '+' => v.accent,
                '-' => v.danger,
                '@' => v.gold,
                else => v.cream,
            };
            const row = (try u.row()).h(px(21)).flexNone().px2().fontFamily("Menlo").whitespaceNowrap()
                .child((try u.text(try u.fmt("{d}", .{i + 1}), 12, v.muted)).w(px(52)).textRight().mr2())
                .child((try u.text(line, 13, c)).flexNone());
            try out.append(row);
        }
    }
};
pub fn lines(u: UI, tree: bool) !Div {
    const s = &u.m.state;
    const total = if (tree) u.m.files.items.len else s.lines.len;
    if (total == 0) return (try u.col()).p4().child(try u.note(if (tree) "No matching files" else "This file is empty."));
    var list = (try g.uniformList(g.Window, u.a, if (tree) @as(Str, "tree-list") else "source-list", total, Rows{ .weak = u.weak.clone(), .tree = tree })).sizeFull().role(.list).ariaLabel(if (tree) "Files" else "File contents").trackScroll(u.m.list);
    if (!tree) list = list.withWidthFromItem(s.widest).withHorizontalSizingBehavior(.unconstrained);
    return (try u.col()).flex1().minH0().wFull().child(list);
}
fn countBranches(u: UI, n: usize) !Str {
    return if (n == 1) "1 branch" else u.fmt("{d} branches", .{n});
}
fn about(u: UI) !Div {
    const s = &u.m.state;
    var open: usize = 0;
    for (s.issues) |issue| if (issue.open) {
        open += 1;
    };
    var right = (try u.col()).w(px(252)).flexNone().gap3();
    var panel = (try u.panel()).p4().gap3();
    panel = panel.child(try u.heading("About")).child(try u.strong(s.repo))
        .child(try u.note(try u.fmt("{s}   ·   {d} open issue{s}", .{ try countBranches(u, s.branches.len), open, if (open == 1) @as(Str, "") else "s" })))
        .child(try u.btn("Open issues", .open_issues))
        .child(try u.strong("Local workspace")).child(try u.note("Saved edits stay on this Mac. Switching branches leaves your checkout in place."));
    right = right.child(panel);
    var agents = (try u.panel()).p4().gap2().child(try u.heading("Agents"));
    if (s.agents.len == 0) agents = agents.child(try u.note("No agents connected."));
    for (s.agents) |agent| agents = agents.child(try u.strong(agent.name)).child(try u.note(agent.branch));
    return right.child(agents.child(try u.btn("Manage access", .connect)));
}
pub fn code(u: UI) !Div {
    const s = &u.m.state;
    const tree = s.content == null and !eq(s.kind, "link") and !eq(s.kind, "file");
    var toolbar = (try u.row()).wFull().flexNone()
        .child((try u.control("Switch branches", .{ .verb = .branches })).px3().h(px(34)).bg(rgb(v.pine)).maxW(px(230)).hover(g.styled(g.StyleRefinement{}).bg(rgb(v.hover)).finish()).child(try v.icons.draw(u.a, .branch, 16, v.accent)).child(try u.strong(if (s.branch.len == 0) short(s.head) else s.branch)).child(try v.icons.draw(u.a, .down, 12, v.cream)));
    if (s.path.len != 0) {
        toolbar = toolbar.child(try u.btn("↑", .up)).child(try u.btn(s.repo, .root)).child((try u.strong(s.path)).flex1());
    } else {
        toolbar = toolbar.child(try u.note(try countBranches(u, s.branches.len))).child(try u.space());
    }
    if (tree) toolbar = toolbar.child((try u.col()).w(px(if (u.width < 900) @as(f32, 190) else 240)).child(try u.field(0, "Search this directory", 36)));
    var body = (try u.col()).flex1().gap4().minH0().child(toolbar);
    if (!u.m.usesList() and (u.width < 970 or s.path.len != 0)) body = body.flexNone().wFull();
    if (!tree) {
        if (s.content == null) return body.child((try u.panel()).p5().gap2().child(try u.heading("No text preview")).child(try u.note("Binary files and files over 1 MB cannot be displayed as text.")));
        var top = (try u.bar()).child(try u.strong(std.fs.path.basename(s.path)));
        if (s.edited) top = top.child(try u.text(if (s.edits_stale) "Base file" else "Private edit", 13, v.gold));
        top = top.child(try u.space()).child(try u.btn("Copy", .copy_source));
        if (s.edited) top = top.child(try u.btn("Discard", .discard));
        if (!s.edits_stale) top = top.child(try u.primary("Edit", .edit));
        return body.child((try u.panel()).flex1().minH0().child(top).child(try lines(u, false)));
    }
    const commit = (try u.bar()).child(try u.strong(s.author)).child((try u.note(s.message)).flex1().truncate())
        .child(try u.note(short(s.head))).child(try u.btn("History", .history));
    var files = (try u.panel()).child(commit);
    if (u.m.usesList()) {
        files = files.flex1().minH0().child(try lines(u, true));
    } else {
        if (u.m.files.items.len == 0) files = files.child((try u.note(if (s.entries.len > 0) "No matching files" else "No files yet")).p4());
        for (0..u.m.files.items.len) |i| files = files.child(try entry(u, i));
    }
    body = body.child(files);
    if (!u.m.usesList() and u.m.text(u.app, 0).len == 0) if (s.readme) |md| if (md.len != 0) {
        body = body.child(try readme(u, md));
    };
    if (u.width < 970 or s.path.len != 0) return body;
    var columns = (try u.row()).itemsStart().wFull().gap6();
    if (u.m.usesList()) columns = columns.flex1().minH0().itemsStretch();
    return columns.child(body).child(try about(u));
}
pub fn changes(u: UI) !Div {
    const s = &u.m.state;
    const private = eq(s.diff_source, "private");
    var body = (try u.col()).flex1().minH0().gap3();
    const top = (try u.bar()).child(try u.strong(if (private) "Private edits" else "Latest commit"))
        .child((try u.note(s.branch)).flex1().truncate())
        .child(try u.primary("Local review", .local_review))
        .child(try u.button("Back to code", .{ .verb = .tab, .index = 0 }, false));
    var sheet = (try u.panel()).flex1().minH0().child(top);
    if (s.diff.len == 0) sheet = sheet.child((try u.note("No changes to show for the selected branch.")).p5()) else sheet = sheet.child(try lines(u, false));
    body = body.child(sheet);
    if (private) body = body.child(try u.note("Export private changes with the grove CLI.")).child((try u.text(try u.fmt("{s} export --repo {s}", .{ try core.shellArg(u.tmp, u.m.cfg.cli), try core.shellArg(u.tmp, u.m.repo) }), 12, v.muted)).fontFamily("Menlo"));
    return body;
}
test "preview strips link targets and remote images" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    try std.testing.expectEqualStrings("hello world", try plain(arena.allocator(), "[hello](somewhere) ![world](elsewhere)"));
}
