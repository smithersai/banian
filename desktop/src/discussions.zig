const std = @import("std");
const gp = @import("zgpui");
const v = @import("views.zig");
const core = @import("core.zig");
const repo = @import("repository.zig");
const UI = v.UI;
const Div = v.Div;
const px = gp.px;

fn message(u: UI, m: core.Message) !Div {
    return (try u.panel()).p4().gap2().child((try u.row()).child(try u.strong(m.author)).child(try u.note(try repo.age(u, m.created)))).child(try u.text(m.body, 14, v.cream));
}
fn compose(u: UI, label: core.Str) !Div {
    return (try u.col()).flexNone().gap2().child(try u.field(2, if (core.eq(u.m.state.tab, "chat")) "Write a message…" else "Write a comment…", 98))
        .child((try u.row()).child(try u.note("⌘↵ to send")).child(try u.space()).child(try u.primary(label, .submit)));
}
pub fn issues(u: UI) !Div {
    const s = &u.m.state;
    var body = (try u.col()).gap3();
    if (s.selected != 0) {
        for (s.issues) |issue| if (issue.id == s.selected) {
            body = body.child((try u.row()).child(try u.btn("‹  Issues", .issue))
                .child((try u.heading(issue.title)).flex1().truncate()).child(try u.btn(if (issue.open) "Close issue" else "Reopen issue", .toggle)));
            body = body.child(try message(u, .{ .body = issue.body, .author = issue.author, .created = issue.created }));
            for (issue.comments) |item| body = body.child(try message(u, item));
            return body.child(try compose(u, "Comment"));
        };
        return body.child(try u.btn("Back to issues", .issue));
    }
    body = body.child((try u.row()).child(try u.heading("Issues")).child(try u.space()).child(try u.primary("New issue", .new_issue)));
    if (s.issues.len == 0) body = body.child((try u.panel()).p5().child(try u.strong("No issues yet")).child(try u.note("Create an issue to start a local discussion.")));
    for (s.issues, 1..) |issue, i| {
        const title = try u.fmt("#{d}  {s}", .{ issue.id, issue.title });
        const title_cell = (try u.col()).flex1().gap1().child(try u.strong(title)).child(try u.note(try u.fmt("{s} · {s} · {d} comments", .{ issue.author, try repo.age(u, issue.created), issue.comments.len })));
        body = body.child((try u.control(title, .{ .verb = .issue, .index = i })).wFull().bg(gp.rgb(v.panel_color)).hover(gp.styled(gp.StyleRefinement{}).bg(gp.rgb(v.hover)).finish()).p4().child(title_cell)
            .child(try u.text(if (issue.open) "Open" else "Closed", 13, if (issue.open) v.accent else v.muted)));
    }
    return body;
}
pub fn chat(u: UI) !Div {
    var body = (try u.col()).gap3().child(try u.heading("Chat"));
    if (u.m.state.chat.len == 0) body = body.child((try u.panel()).p5().child(try u.strong("No messages yet")).child(try u.note("Send a message to start the conversation.")));
    for (u.m.state.chat) |item| body = body.child(try message(u, item));
    return body.child(try compose(u, "Send"));
}

const runScope = "Private edits excluded";

fn commitLabel(a: std.mem.Allocator, run: core.Run) !core.Str {
    const id = run.commit() orelse return "Commit unavailable";
    return std.fmt.allocPrint(a, "Commit {s}", .{id});
}

test "run labels show the complete recorded commit or state the evidence is missing" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    const id = "1234567890abcdef1234567890abcdef12345678";
    const run = core.Run{ .branch = "main", .status = "passed", .head = id };
    try std.testing.expectEqualStrings("Commit " ++ id, try commitLabel(arena.allocator(), run));
    try std.testing.expectEqualStrings("Commit unavailable", try commitLabel(arena.allocator(), .{ .branch = "main", .status = "passed" }));
}

pub fn runs(u: UI) !Div {
    var body = (try u.col()).gap3().child(try u.heading("Runs"));
    if (u.m.state.runs.len == 0) return body.child((try u.panel()).p5().child(try u.strong("No runs yet")).child(try u.note("Jobs started from the CLI or API will appear here.")));
    for (u.m.state.runs, 0..) |run, i| {
        const commit = try commitLabel(u.tmp, run);
        const name = try u.fmt("{s}, {s}, {s}, {s}. " ++ runScope, .{ run.command, run.status, run.branch, commit });
        const summary = (try u.row()).child((try u.strong(run.command)).flex1().fontFamily("Menlo"))
            .child((try u.note(run.branch)).maxW(px(180)).truncate()).child(try u.note(try repo.age(u, run.created)))
            .child(try u.text(run.status, 13, v.gold));
        const source = (try u.row()).child((try u.text(commit, 12, v.muted)).fontFamily("Menlo"))
            .child(try u.space()).child(try u.note(runScope));
        body = body.child((try u.control(name, .{ .verb = .run, .index = i })).wFull().p4().bg(gp.rgb(v.panel_color))
            .hover(gp.styled(gp.StyleRefinement{}).bg(gp.rgb(v.hover)).finish())
            .child((try u.col()).flex1().gap2().child(summary).child(source)));
    }
    return body;
}
pub fn runDetails(u: UI) !Div {
    const id = std.fmt.parseInt(i64, u.m.state.dialog[4..], 10) catch return u.note("Run unavailable.");
    for (u.m.state.runs, 0..) |r, i| if (r.id == id) {
        var body = (try u.col()).gap3().child(try u.strong(r.command))
            .child((try u.note(try u.fmt("{s}  ·  {s}  ·  {s}", .{ r.status, r.location, r.branch }))).truncate())
            .child((try u.note(try commitLabel(u.tmp, r))).fontFamily("Menlo"))
            .child(try u.note(runScope));
        if (r.commit() != null) body = body.child((try u.row()).child(try u.button("Copy commit ID", .{ .verb = .copy_run_commit, .index = i }, false)));
        if (r.exit_code) |code| body = body.child(try u.note(try u.fmt("Exit code {d}", .{code})));
        if (r.has_changes) body = body.child(try u.note("This run has workspace changes. Use the CLI to export them."));
        return body.child((try u.text(if (r.log.len > 0) r.log else "No output yet.", 13, v.cream)).fontFamily("Menlo").p3().bg(gp.rgb(v.ink)))
            .child(try u.button("Copy log", .{ .verb = .copy_log, .index = i }, false));
    };
    return u.note("Run unavailable.");
}
