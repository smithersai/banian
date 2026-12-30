const std = @import("std");
pub fn build(b: *std.Build) void {
    const target = b.standardTargetOptions(.{});
    const optimize = b.standardOptimizeOption(.{});
    const capture = b.option(bool, "capture", "Enable the offscreen interaction harness") orelse false;
    const lib = b.option([]const u8, "core", "Path to a built libgrove.a") orelse "target/core/lib/libgrove.a";
    const opts = b.addOptions();
    opts.addOption(bool, "capture", capture);
    const ui = b.dependency("zgpui", .{ .target = target, .optimize = optimize });
    const m = b.createModule(.{
        .root_source_file = b.path("src/main.zig"),
        .target = target,
        .optimize = optimize,
        .link_libc = true,
    });
    m.addImport("zgpui", ui.module("zgpui"));
    m.addOptions("options", opts);
    m.addObjectFile(.{ .cwd_relative = lib });
    m.linkSystemLibrary("sqlite3", .{});
    // Explicit deployment targets bypass Zig's native SDK discovery.
    // Resolve this path relative to --sysroot, as with --search-prefix /usr.
    if (target.query.os_tag == .macos) {
        m.addSystemFrameworkPath(.{ .cwd_relative = "/System/Library/Frameworks" });
    }
    for ([_][]const u8{ "art/forest.webp", "tree.svg" }) |p| m.addAnonymousImport(p, .{ .root_source_file = b.path(b.pathJoin(&.{ "../web", p })) });
    for ([_][]const u8{ "newsreader-italic.ttf", "newsreader-normal.ttf" }) |p| m.addAnonymousImport(p, .{ .root_source_file = b.path(b.pathJoin(&.{ "assets", p })) });
    const exe = b.addExecutable(.{ .name = "Banian", .root_module = m });
    b.installArtifact(exe);
    const run = b.addRunArtifact(exe);
    run.addPassthruArgs();
    b.step("run", "Open Banian").dependOn(&run.step);
    b.step("check", "Check the app").dependOn(&b.addExecutable(.{ .name = "Banian", .root_module = m }).step);
    const tests = b.addTest(.{ .root_module = m });
    b.step("test", "Run the native tests").dependOn(&b.addRunArtifact(tests).step);
}
