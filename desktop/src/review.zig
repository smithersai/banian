//! A separate AppKit window owns its selected workspace for its whole lifetime.
const std = @import("std");
const Str = []const u8;

pub fn open(io: std.Io, helper: ?Str, repo: Str, branch: Str, head: Str) !void {
    const exe = helper orelse return error.BundleRequired;
    if (!std.fs.path.isAbsolute(exe) or !std.fs.path.isAbsolute(repo) or branch.len == 0 or head.len == 0)
        return error.NoSelection;
    var child = try std.process.spawn(io, .{
        .argv = &.{ exe, repo, branch, head },
        .stdin = .ignore,
        .stdout = .ignore,
        .stderr = .ignore,
    });
    errdefer child.kill(io);
    const thread = try std.Thread.spawn(.{}, reap, .{child});
    thread.detach();
}

// Closing the repository or quitting the parent must not invalidate a waiter.
fn reap(process: std.process.Child) void {
    var child = process;
    var threaded = std.Io.Threaded.init(std.heap.c_allocator, .{});
    defer threaded.deinit();
    _ = child.wait(threaded.io()) catch return;
}

test "review needs the bundled helper and an explicit selection" {
    const expect = std.testing.expectError;
    try expect(error.BundleRequired, open(std.testing.io, null, "/repo", "main", "head"));
    try expect(error.NoSelection, open(std.testing.io, "BanianReview", "/repo", "main", "head"));
    try expect(error.NoSelection, open(std.testing.io, "/helper", ".", "main", "head"));
    try expect(error.NoSelection, open(std.testing.io, "/helper", "/repo", "", "head"));
    try expect(error.NoSelection, open(std.testing.io, "/helper", "/repo", "main", ""));
}
