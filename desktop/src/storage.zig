//! Only aggregate logical file content from the current workspace is shown.
const std = @import("std");
const g = @import("zgpui");
const v = @import("views.zig");
const main = @import("main.zig");
const core = main.core;
const Str = core.Str;
const A = std.mem.Allocator;
const px = g.px;
const rgb = g.rgb;
pub fn compact(a: A, n: u64) !Str {
    if (n < 1000) return std.fmt.allocPrint(a, "{d} B", .{n});
    var f: f64 = @floatFromInt(n);
    const units = [_]Str{ "B", "kB", "MB", "GB", "TB", "PB", "EB" };
    var i: usize = 0;
    while (f >= 999.95 and i + 1 < units.len) : (i += 1) f /= 1000;
    const tenths: u64 = @intFromFloat(@round(f * 10));
    if (tenths % 10 == 0) return std.fmt.allocPrint(a, "{d} {s}", .{ tenths / 10, units[i] });
    return std.fmt.allocPrint(a, "{d}.{d} {s}", .{ tenths / 10, tenths % 10, units[i] });
}
pub fn exact(a: A, n: u64) !Str {
    var digits: [24]u8 = undefined;
    const raw = try std.fmt.bufPrint(&digits, "{d}", .{n});
    var result: [32]u8 = undefined;
    var len: usize = 0;
    for (raw, 0..) |digit, i| {
        if (i != 0 and (raw.len - i) % 3 == 0) {
            result[len] = ',';
            len += 1;
        }
        result[len] = digit;
        len += 1;
    }
    return std.fmt.allocPrint(a, "{s} byte{s}", .{ result[0..len], if (n == 1) @as(Str, "") else "s" });
}
pub fn summary(u: v.UI, s: ?core.Storage, intent: main.Intent) !v.Div {
    const data = core.sizes(s);
    const label = if (data) |d| try u.fmt("{s} used · {s} saved", .{ try compact(u.tmp, d[1]), try compact(u.tmp, d[2]) }) else "Size unavailable";
    const scope = if (data) |d| try u.fmt("Local files · {d} view{s}", .{ d[0], if (d[0] == 1) @as(Str, "") else "s" }) else "Local files";
    const name = if (data) |d| try u.fmt("{s}. {s} used, {s} saved. Show details", .{ scope, try exact(u.tmp, d[1]), try exact(u.tmp, d[2]) }) else "Local branch file sizes unavailable. Show details";
    var amounts = (try u.col()).gap(px(1)).child((try u.text(label, 12, v.cream)).fontWeight(.SEMIBOLD));
    if (data) |d| if (d[3] != 0) {
        const f = @as(f32, @floatFromInt(d[1])) / @as(f32, @floatFromInt(d[3]));
        amounts = amounts.child((try u.block()).h(px(3)).wFull().roundedFull().bg(rgb(0x74b77c)).overflowHidden().child((try u.block()).hFull().w(g.relative(f)).bg(rgb(v.gold))));
    };
    const contents = if (u.width < 1030) try u.col() else (try u.row()).gap3();
    return (try u.control(name, intent)).h(px(50)).px2().hover(g.styled(g.StyleRefinement{}).bg(rgb(v.hover)).finish())
        .child(contents.child(try u.text(scope, 12, v.muted)).child(amounts)).child("⌄");
}
fn recovery(s: ?core.Storage) Str {
    const reason = if (s) |data| data.reason orelse "" else "";
    if (core.eq(reason, "limit")) return "The comparison reached its limit. Try a smaller checkout.";
    if (core.eq(reason, "incomplete")) return "The comparison didn’t finish. Close this panel and choose Refresh to retry.";
    if (core.eq(reason, "missing")) return "A Git object is missing locally. Restore it from a complete copy.";
    if (core.eq(reason, "stale_edits")) return "Saved edits are out of date. Export them before comparing them with the current revision.";
    return "Close this panel and choose Refresh to check file sizes again.";
}
pub fn detail(u: v.UI, s: ?core.Storage) !v.Div {
    var body = (try u.col()).gap2();
    const d = core.sizes(s) orelse return body.child(try u.strong("Size unavailable")).child(try u.note("Banian couldn’t compare all local branch files. Unknown sizes are not zero. Disk use is not measured.")).child(try u.note(recovery(s)));
    body = body.child(try u.strong(try u.fmt("{d} local view{s}", .{ d[0], if (d[0] == 1) @as(Str, "") else "s" })))
        .child(try u.note("Includes each local branch and the selected detached checkout, if any. Matching content counts once."));
    const labels = [_]Str{ "Independent full copies", "Content used", "Shared across views", "Private to one view", "Saved by sharing", "Edit text (included above)" };
    const amounts = [_]u64{ d[3], d[1], d[4], d[5], d[2], d[6] };
    for (labels, amounts, 0..) |name, n, i| {
        const c: u32 = switch (i) {
            1 => v.gold,
            4 => v.accent,
            2, 3 => v.muted,
            else => v.cream,
        };
        body = body.child((try u.row()).h(px(22)).pl(px(if (i == 2 or i == 3) @as(f32, 18) else 0)).child(try u.text(name, 14, c)).child(try u.space()).child((try u.text(try exact(u.tmp, n), 13, c)).fontFamily("Menlo")));
    }
    return body.child(try u.note("Edits replace file content and may also count as private content. Logical savings equal the size of independent full copies minus content used. Disk use is not measured."));
}
test "compact units round across boundaries without losing exact bytes" {
    var arena = std.heap.ArenaAllocator.init(std.testing.allocator);
    defer arena.deinit();
    const a = arena.allocator();
    try std.testing.expectEqualStrings("999 B", try compact(a, 999));
    try std.testing.expectEqualStrings("1 kB", try compact(a, 1000));
    try std.testing.expectEqualStrings("1.5 kB", try compact(a, 1501));
    try std.testing.expectEqualStrings("1 MB", try compact(a, 999950));
    try std.testing.expectEqualStrings("0 bytes", try exact(a, 0));
    try std.testing.expectEqualStrings("1 byte", try exact(a, 1));
    try std.testing.expectEqualStrings("18,446,744,073,709,551,615 bytes", try exact(a, std.math.maxInt(u64)));
}

test "failed storage comparisons explain only known reasons" {
    try std.testing.expect(std.mem.indexOf(u8, recovery(.{ .reason = "stale_edits" }), "Export") != null);
    try std.testing.expect(std.mem.indexOf(u8, recovery(.{ .reason = "missing" }), "Git object") != null);
    try std.testing.expectEqualStrings(recovery(null), recovery(.{ .reason = "/private/project" }));
}
