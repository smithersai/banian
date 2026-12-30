//! Banian's embedded 24-point pictograms. Render at the display scale through zgpui.
const g = @import("zgpui");
const std = @import("std");
pub const Icon = enum { code, issues, changes, branch, chat, runs, history, file, folder, book, search, copy, check, close, down, open, edit, agent, device, refresh, plus, branch_arrow, back };
pub const all = std.enums.values(Icon);

fn icon(comptime d: []const u8, comptime fill: bool) []const u8 {
    return "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\" width=\"24\" height=\"24\"><path d=\"" ++ d ++ "\" fill=\"" ++ (if (fill) "black" else "none") ++ "\" stroke=\"black\" stroke-width=\"1.8\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/></svg>";
}
pub fn draw(a: std.mem.Allocator, name: Icon, size: f32, color: u32) !g.Svg(g.Window) {
    const svg = switch (name) {
        .code => comptime icon("M8 6L2 12L8 18M16 6L22 12L16 18M14 3L10 21", false),
        .issues => comptime icon("M22 12A10 10 0 1 0 2 12A10 10 0 1 0 22 12M14 12A2 2 0 1 0 10 12A2 2 0 1 0 14 12", false),
        .changes => comptime icon("M5 8V16M8 5A3 3 0 1 0 2 5A3 3 0 1 0 8 5M8 19A3 3 0 1 0 2 19A3 3 0 1 0 8 19M22 19A3 3 0 1 0 16 19A3 3 0 1 0 22 19M19 16V9Q19 5 15 5H12M15 2L12 5L15 8", false),
        .branch => comptime icon("M6 3V15M9 18A3 3 0 1 0 3 18A3 3 0 1 0 9 18M21 6A3 3 0 1 0 15 6A3 3 0 1 0 21 6M18 9Q18 17 9 18", false),
        .chat => comptime icon("M3 4H21V17H10L4 21V17H3ZM7 9H17M7 13H14", false),
        .runs => comptime icon("M22 12A10 10 0 1 0 2 12A10 10 0 1 0 22 12M10 8L16 12L10 16Z", false),
        .history => comptime icon("M3 10A9 9 0 1 1 5 18M3 4V10H9M12 7V12L16 14", false),
        .file => comptime icon("M5 2H14L19 7V22H5ZM13 2V8H19", false),
        .folder => comptime icon("M2 5Q2 4 3 4H9L12 7H21Q22 7 22 8V18Q22 20 20 20H4Q2 20 2 18Z", true),
        .book => comptime icon("M12 6Q8 3 2 5V19Q8 17 12 20Q16 17 22 19V5Q16 3 12 6V20", false),
        .search => comptime icon("M16 10A6.5 6.5 0 1 0 3 10A6.5 6.5 0 1 0 16 10M15 15L21 21", false),
        .copy => comptime icon("M9 9H21V21H9ZM15 6V3H3V15H6", false),
        .check => comptime icon("M4 12L10 18L20 6", false),
        .close => comptime icon("M6 6L18 18M18 6L6 18", false),
        .down => comptime icon("M5 9L12 16L19 9", false),
        .open => comptime icon("M21 10V7H12L9 4H2V20H20L23 10H6L2 20", false),
        .edit => comptime icon("M4 16L17 3L21 7L8 20L3 21ZM14 6L18 10", false),
        .agent => comptime icon("M12 3V7M4 7H20V20H4ZM9 12V14M15 12V14M2 12V16M22 12V16", false),
        .device => comptime icon("M4 4H20V16H4ZM2 20H22", false),
        .refresh => comptime icon("M4 10A8 8 0 0 1 18 6L20 9M20 4V9H15M20 14A8 8 0 0 1 6 18L4 15M4 20V15H9", false),
        .plus => comptime icon("M12 4V20M4 12H20", false),
        .branch_arrow => comptime icon("M2 12h20l-7-7m7 7-7 7M11 12Q4 11 4 5q7 1 7 7Zm2 0q1 6-5 7q0-6 5-7Z", false),
        .back => comptime icon("M20 12H4M11 5L4 12L11 19", false),
    };
    return (try g.svg(g.Window, a)).size(g.px(size)).flexNone().data(svg).textColor(g.rgb(color));
}
