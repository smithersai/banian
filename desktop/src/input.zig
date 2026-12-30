//! Banian multiline adaptation of the editor from GPUI examples/input.rs at 8033604e6b36, Apache-2.0.
//! Selection is stored in UTF-8 bytes. Platform callbacks use UTF-16 offsets,
//! while the keyboard steps across extended grapheme clusters.
const std = @import("std");
const gpui = @import("zgpui");
const tabs = @import("listener.zig");
const App = gpui.App;
const Window = gpui.Window;
const Allocator = std.mem.Allocator;
const Div = gpui.Div(Window);
const div = gpui.div;
const px = gpui.px;
const Point = gpui.Point(gpui.Pixels);
const Bounds = gpui.Bounds(gpui.Pixels);
const Range = gpui.UTF16Range;

const Bytes = struct {
    start: usize,
    end: usize,

    fn caret(index: usize) Bytes {
        return .{ .start = index, .end = index };
    }
    fn empty(self: Bytes) bool {
        return self.start == self.end;
    }
    fn fromUtf16(text: []const u8, range: Range) Bytes {
        const start = offset(.utf16, text, range.start);
        return .{ .start = start, .end = @max(start, offset(.utf16, text, range.end)) };
    }
    fn toUtf16(self: Bytes, text: []const u8) Range {
        return .init(offset(.utf8, text, self.start), offset(.utf8, text, self.end));
    }
};

// Both directions clamp beyond the end and round a split scalar up. All
// insertion paths validate UTF-8 before bytes can enter the editor.
fn offset(comptime from: enum { utf8, utf16 }, text: []const u8, target: usize) usize {
    var bytes: usize = 0;
    var units: usize = 0;
    while (bytes < text.len and (if (from == .utf8) bytes else units) < target) {
        const size = std.unicode.utf8ByteSequenceLength(text[bytes]) catch unreachable;
        bytes += size;
        units += if (size == 4) @as(usize, 2) else 1;
    }
    return if (from == .utf8) units else bytes;
}

fn boundary(text: []const u8, index: usize, forward: bool) usize {
    var it = gpui.GraphemeIterator.init(text) catch unreachable;
    var previous: usize = 0;
    while (it.next() != null) {
        const after = it.offset();
        if (forward and after > index) return after;
        if (!forward and after >= index) return previous;
        previous = after;
    }
    return previous;
}

const Command = enum { Up, Down, SelectUp, SelectDown, Backspace, Delete, Left, Right, SelectLeft, SelectRight, SelectAll, Paste, Copy, Cut, Home, End, ShowCharacterPalette };
const bindings = .{
    .{ "up", Command.Up },                 .{ "down", Command.Down },               .{ "shift-up", Command.SelectUp }, .{ "shift-down", Command.SelectDown },
    .{ "backspace", Command.Backspace },   .{ "delete", Command.Delete },           .{ "left", Command.Left },         .{ "right", Command.Right },
    .{ "shift-left", Command.SelectLeft }, .{ "shift-right", Command.SelectRight }, .{ "cmd-a", Command.SelectAll },   .{ "cmd-v", Command.Paste },
    .{ "cmd-c", Command.Copy },            .{ "cmd-x", Command.Cut },               .{ "home", Command.Home },         .{ "end", Command.End },
} ++ (if (@import("builtin").os.tag == .macos) .{.{ "ctrl-cmd-space", Command.ShowCharacterPalette }} else .{});
fn Action(comptime op: Command) type {
    return gpui.UnitAction("text_input::" ++ @tagName(op));
}

const Position = struct { index: usize, start: usize, end: usize };
const Line = struct {
    start: usize,
    end: usize,
    allocator: Allocator,
    bounds: Bounds,
    font: gpui.Font,
    size: gpui.Pixels,
    shaped: gpui.ShapedLine,

    pub fn deinit(self: *Line) void {
        self.shaped.deinit();
        self.font.deinit(self.allocator);
    }

    fn region(layout: anytype, bounds: Bounds, bytes: Bytes) Bounds {
        return .fromCorners(gpui.point(bounds.left().add(layout.xForIndex(bytes.start)), bounds.top()), gpui.point(bounds.left().add(layout.xForIndex(bytes.end)), bounds.bottom()));
    }
};

pub const TextInput = struct {
    const Cx = gpui.Context(TextInput);
    allocator: Allocator,
    focus_handle: gpui.FocusHandle,
    content: []u8 = &.{},
    placeholder: []const u8 = "Type here...",
    selected: Bytes = .caret(0),
    reversed: bool = false,
    marked: ?Bytes = null,
    last: std.ArrayList(Line) = .empty,
    multiline: bool = false,
    revision: usize = 0,
    x: f32 = 0,
    y: f32 = 0,
    reveal: bool = true,

    selecting: bool = false,

    pub fn deinit(self: *TextInput) void {
        self.clearLayout();
        self.last.deinit(self.allocator);
        self.allocator.free(self.content);
        self.focus_handle.deinit();
    }

    fn cursor(self: *const TextInput) usize {
        return if (self.reversed) self.selected.start else self.selected.end;
    }
    fn move(self: *TextInput, index: usize, extend: bool, w: *Window, cx: *Cx) void {
        self.reveal = true;
        const anchor = if (!extend) index else if (self.reversed) self.selected.end else self.selected.start;
        // GPUI flips direction when the moving endpoint crosses the
        // anchor. Merely reaching the anchor preserves the IME direction.
        self.reversed = index < anchor or (extend and index == anchor and self.reversed);
        self.selected = .{ .start = @min(index, anchor), .end = @max(index, anchor) };
        w.notifyTextSelectionChanged(&self.focus_handle);
        cx.notify();
    }

    fn changed(self: *TextInput, w: *Window, cx: *Cx) void {
        self.reveal = true;
        self.revision +%= 1;
        self.clearLayout();
        w.notifyTextInputChanged(&self.focus_handle);
        cx.notify();
    }
    fn locate(self: *const TextInput, pos: usize) Position {
        const prefix = self.content[0..@min(self.content.len, pos)];
        const start = if (std.mem.lastIndexOfScalar(u8, prefix, '\n')) |j| j + 1 else 0;
        const end = std.mem.indexOfScalarPos(u8, self.content, start, '\n') orelse self.content.len;
        return .{ .index = std.mem.countScalar(u8, prefix, '\n'), .start = start, .end = end };
    }
    fn hit(self: *const TextInput, pos: Point, _: *Window) !usize {
        if (self.last.items.len == 0 or self.content.len == 0) return 0;
        for (self.last.items) |*line| {
            if (pos.y.value < line.bounds.bottom().value) return @min(self.content.len, line.start + line.shaped.layout.closestIndexForX(pos.x.sub(line.bounds.left())));
        }
        return self.last.items[self.last.items.len - 1].end;
    }
    fn wheel(self: *TextInput, e: *const gpui.ScrollWheelEvent, w: *Window, cx: *Cx) !void {
        const delta = e.delta.pixelDelta(px(20), w.viewportSize());
        self.y = @max(0, self.y - delta.y.value);
        self.x = @max(0, self.x - delta.x.value);
        if (self.multiline) cx.app.stopPropagation();
        cx.notify();
    }
    fn clearLayout(self: *TextInput) void {
        for (self.last.items) |*line| line.deinit();
        self.last.clearRetainingCapacity();
    }
    pub fn load(self: *TextInput, content: []const u8) !void {
        if (std.mem.eql(u8, content, self.content)) return;
        const next = try self.allocator.dupe(u8, content);
        self.allocator.free(self.content);
        self.content = next;
        self.selected = .caret(0);
        self.marked = null;
        self.reversed = false;
        self.selecting = false;
        self.x = 0;
        self.y = 0;
        self.reveal = true;
        self.clearLayout();
    }
    fn vertical(self: *TextInput, upward: bool, extend: bool, w: *Window, cx: *Cx) void {
        const p = self.locate(self.cursor());
        const next = if (upward) self.locate(p.start -| 1) else self.locate(p.end + 1);
        var n = @min(next.end, next.start + self.cursor() - p.start);
        while (n > next.start and n < self.content.len and self.content[n] & 0xc0 == 0x80) n -= 1;
        self.move(n, extend, w, cx);
    }
    fn down(self: *TextInput, event: *const gpui.MouseDownEvent, w: *Window, cx: *Cx) !void {
        try w.focus(&self.focus_handle, cx.app);
        w.requestVirtualKeyboard();
        const index = try self.hit(event.position, w);
        self.selecting = true;
        self.move(index, event.modifiers.shift, w, cx);
    }
    fn up(self: *TextInput, _: *const gpui.MouseUpEvent, _: *Window, _: *Cx) !void {
        self.selecting = false;
    }
    fn drag(self: *TextInput, event: *const gpui.MouseMoveEvent, w: *Window, cx: *Cx) !void {
        if (self.selecting) self.move(try self.hit(event.position, w), true, w, cx);
    }
    fn command(comptime op: Command) type {
        return struct {
            fn run(self: *TextInput, _: *const Action(op), w: *Window, cx: *Cx) !void {
                switch (op) {
                    .Up, .Down, .SelectUp, .SelectDown => self.vertical(op == .Up or op == .SelectUp, op == .SelectUp or op == .SelectDown, w, cx),
                    .Left, .Right, .SelectLeft, .SelectRight => {
                        const forward = op == .Right or op == .SelectRight;
                        const extend = op == .SelectLeft or op == .SelectRight;
                        const next = if (extend or self.selected.empty()) boundary(self.content, self.cursor(), forward) else if (forward) self.selected.end else self.selected.start;
                        self.move(next, extend, w, cx);
                    },
                    .Home, .End => self.move(if (op == .Home) 0 else self.content.len, false, w, cx),
                    .SelectAll => {
                        self.move(0, false, w, cx);
                        self.move(self.content.len, true, w, cx);
                    },
                    .Backspace, .Delete => {
                        if (self.selected.empty()) {
                            const next = boundary(self.content, self.cursor(), op == .Delete);
                            if (next == self.cursor()) {
                                w.playSystemBell();
                                return;
                            }
                            self.move(next, true, w, cx);
                        }
                        try self.replaceTextInRange(null, "", w, cx);
                    },
                    .Paste => {
                        var item = cx.app.readClipboard(.standard) orelse return;
                        defer item.deinit();
                        const text = try item.text(self.allocator) orelse return;
                        defer self.allocator.free(text);
                        if (!self.multiline) std.mem.replaceScalar(u8, text, '\n', ' ');
                        try self.replaceTextInRange(null, text, w, cx);
                    },
                    .Copy, .Cut => {
                        if (self.selected.empty()) return;
                        const text = self.content[self.selected.start..self.selected.end];
                        cx.app.writeClipboard(.standard, try gpui.ClipboardItem.newString(self.allocator, text));
                        if (op == .Cut) try self.replaceTextInRange(null, "", w, cx);
                    },
                    .ShowCharacterPalette => w.showCharacterPalette(),
                }
            }
        };
    }

    pub fn textForRange(self: *TextInput, a: Allocator, r: Range, adjusted: *?Range, _: *Window, _: *Cx) Allocator.Error!?[]u8 {
        const bytes = Bytes.fromUtf16(self.content, r);
        adjusted.* = bytes.toUtf16(self.content);
        return try a.dupe(u8, self.content[bytes.start..bytes.end]);
    }
    pub fn selectedTextRange(self: *TextInput, _: bool, _: *Window, _: *Cx) ?gpui.UTF16Selection {
        return .{ .range = self.selected.toUtf16(self.content), .reversed = self.reversed };
    }
    pub fn setSelectedTextRange(self: *TextInput, r: Range, w: *Window, cx: *Cx) void {
        self.selected = Bytes.fromUtf16(self.content, r);
        self.reversed = false;
        w.notifyTextSelectionChanged(&self.focus_handle);
        cx.notify();
    }
    pub fn textLengthUtf16(self: *TextInput, _: *Window, _: *Cx) ?usize {
        return offset(.utf8, self.content, self.content.len);
    }
    pub fn markedTextRange(self: *TextInput, _: *Window, _: *Cx) ?Range {
        return (self.marked orelse return null).toUtf16(self.content);
    }
    pub fn unmarkText(self: *TextInput, w: *Window, cx: *Cx) void {
        self.marked = null;
        self.changed(w, cx);
    }
    pub fn replaceTextInRange(self: *TextInput, r: ?Range, text: []const u8, w: *Window, cx: *Cx) Allocator.Error!void {
        try self.replace(r, text, false, null, w, cx);
    }
    pub fn replaceAndMarkTextInRange(self: *TextInput, r: ?Range, text: []const u8, selection: ?Range, w: *Window, cx: *Cx) Allocator.Error!void {
        try self.replace(r, text, true, selection, w, cx);
    }

    fn replace(self: *TextInput, r: ?Range, text: []const u8, mark: bool, selection: ?Range, w: *Window, cx: *Cx) Allocator.Error!void {
        if (!std.unicode.utf8ValidateSlice(text) or (!self.multiline and std.mem.indexOfAny(u8, text, "\n\r") != null)) return;
        const old = if (r) |range| Bytes.fromUtf16(self.content, range) else self.marked orelse self.selected;
        const next = try std.mem.concat(self.allocator, u8, &.{ self.content[0..old.start], text, self.content[old.end..] });
        const local = if (selection) |range| Bytes.fromUtf16(text, range) else Bytes.caret(text.len);
        self.selected = .{ .start = old.start + local.start, .end = old.start + local.end };
        self.reversed = false;
        self.marked = if (mark and text.len != 0) .{ .start = old.start, .end = old.start + text.len } else null;
        self.allocator.free(self.content);
        self.content = next;
        self.changed(w, cx);
    }

    pub fn boundsForRange(self: *TextInput, range: Range, bounds: Bounds, _: *Window, _: *Cx) ?Bounds {
        const r = Bytes.fromUtf16(self.content, range);
        for (self.last.items) |*l| {
            if (r.start >= l.start and r.start <= l.end) return Line.region(l.shaped.layout, l.bounds, .{ .start = r.start - l.start, .end = @min(l.end, r.end) - l.start });
        }
        return .{ .origin = bounds.origin, .size = gpui.size(px(1), px(20)) };
    }
    pub fn selectionBoundsForRange(self: *TextInput, a: Allocator, r: Range, bounds: Bounds, w: *Window, cx: *Cx) Allocator.Error![]Bounds {
        const box = self.boundsForRange(r, bounds, w, cx) orelse return &.{};
        return a.dupe(Bounds, &.{box});
    }
    pub fn characterIndexForPoint(self: *TextInput, p: Point, w: *Window, _: *Cx) ?usize {
        return offset(.utf8, self.content, self.hit(p, w) catch return null);
    }

    const Prepare = struct {
        input: gpui.Entity(TextInput),
        pub fn deinit(self: *Prepare) void {
            self.input.deinit();
        }
        pub fn call(self: *Prepare, _: Bounds, _: *Window, _: *App) !Prepare {
            return .{ .input = try self.input.clone() };
        }
    };
    fn draw(bounds: Bounds, state: Prepare, w: *Window, app: *App) !void {
        var prepared = state;
        defer prepared.deinit();
        var adapter = gpui.ElementInputHandler(TextInput).init(bounds, try prepared.input.clone());
        const handler = Window.InputHandler.init(app.allocator, adapter) catch |err| {
            adapter.deinit();
            return err;
        };
        try w.handleInput(&prepared.input.read(app).focus_handle, handler);
        const Paint = struct {
            bounds: Bounds,
            win: *Window,
            pub fn call(job: *const @This(), field: *TextInput, _: *Cx) !void {
                try field.paint(job.bounds, job.win);
            }
        };
        try prepared.input.update(app, &Paint{ .bounds = bounds, .win = w });
    }
    fn shape(self: *TextInput, text: []const u8, base: usize, bounds: Bounds, w: *Window) !Line {
        const style = w.textStyle();
        var font = try style.font().clone(self.allocator);
        errdefer font.deinit(self.allocator);
        const size = style.font_size.toPixels(w.remSize());
        const color = if (self.content.len == 0) gpui.rgb(0x9bb6a6).toHsla() else style.color;
        const parts = [_]gpui.TextRun{.{ .len = text.len, .color = color, .font = font }};
        const shaped = try w.textSystem().shapeLine(text, size, &parts, null);
        return .{ .bounds = bounds, .shaped = shaped, .start = base, .end = base + text.len, .size = size, .font = font, .allocator = self.allocator };
    }
    fn paint(self: *TextInput, b: Bounds, w: *Window) !void {
        self.clearLayout();
        const text = if (self.content.len == 0) self.placeholder else self.content;
        const pos = self.locate(self.cursor());
        const height = b.size.height.value;
        const max_y = @max(0, @as(f32, @floatFromInt(std.mem.countScalar(u8, text, '\n') + 1)) * 20 - height);
        self.y = @min(self.y, max_y);
        if (self.reveal) {
            const top = @as(f32, @floatFromInt(pos.index)) * 20;
            self.y = @min(max_y, @max(0, std.math.clamp(self.y, top + 20 - @max(20, height), top)));
            self.reveal = false;
            if (self.content.len != 0) {
                var line = try self.shape(self.content[pos.start..pos.end], pos.start, b, w);
                defer line.deinit();
                const x = line.shaped.layout.xForIndex(self.cursor() - pos.start).value;
                self.x = @max(0, std.math.clamp(self.x, x - @max(1, b.size.width.value - 5), x));
            } else self.x = 0;
        }
        var y = b.top().value - self.y;
        var it = std.mem.splitScalar(u8, text, '\n');
        var start: usize = 0;
        while (it.next()) |part| {
            defer start += part.len + 1;
            defer y += 20;
            if (y + 20 <= b.top().value) continue;
            if (y >= b.bottom().value) break;
            const bounds = Bounds{ .origin = gpui.point(px(b.left().value - self.x), px(y)), .size = gpui.size(b.size.width, px(20)) };
            const str = std.mem.trimEnd(u8, part, "\r");
            try self.last.ensureUnusedCapacity(self.allocator, 1);
            self.last.appendAssumeCapacity(try self.shape(str, start, bounds, w));
            const line = &self.last.items[self.last.items.len - 1];
            const end = line.end;
            if (!self.selected.empty() and self.selected.start <= end and self.selected.end >= start) {
                const r = Line.region(line.shaped.layout, bounds, .{ .start = self.selected.start -| start, .end = @min(self.selected.end, end) - start });
                try w.paintQuad(gpui.fill(r, gpui.rgb(0x436e50)));
            }
            try line.shaped.paint(bounds.origin, px(20), .left, null, w);
            if (self.marked) |mark| if (mark.start <= end and mark.end >= start) {
                var r = Line.region(line.shaped.layout, bounds, .{ .start = mark.start -| start, .end = @min(mark.end, end) - start });
                r.origin.y = r.bottom().sub(px(2));
                r.size.height = px(1);
                try w.paintQuad(gpui.fill(r, gpui.rgb(0xf3d68b)));
            };
            if (self.selected.empty() and w.isFocused(self.focus_handle.id) and self.cursor() >= start and self.cursor() <= start + part.len) {
                const x = line.shaped.layout.xForIndex(@min(str.len, self.cursor() - start));
                try w.paintQuad(gpui.fill(Bounds{ .origin = .init(bounds.left().add(x), bounds.top()), .size = gpui.size(px(2), px(20)) }, gpui.rgb(0xf3d68b)));
            }
        }
    }
    pub fn render(self: *TextInput, _: *Window, cx: *Cx) !Div {
        const a = cx.app.allocator;
        var root = (try div(Window, a)).id("field").flex().sizeFull().keyContext("TextInput").trackFocus(&self.focus_handle).tabStop(true).cursorText().role(if (self.multiline) .multiline_text_input else .text_input).ariaLabel(self.placeholder);
        errdefer root.deinit();
        inline for (bindings) |binding| {
            const op = binding[1];
            root = root.onAction(Action(op), tabs.listen(cx, command(op).run));
        }
        root = root.onMouseDown(.left, tabs.listen(cx, down)).onMouseUp(.left, tabs.listen(cx, up)).onMouseUpOut(.left, tabs.listen(cx, up)).onMouseMove(tabs.listen(cx, drag)).onScrollWheel(tabs.listen(cx, wheel)).overflowHidden().textSize(px(14)).lineHeight(px(20));
        return root.child((try gpui.canvas(Window, a, Prepare{ .input = try cx.entity() }, draw)).sizeFull());
    }
};

pub fn bind(app: *App) !void {
    inline for (bindings) |binding| {
        var b = try gpui.KeyBinding.init(app.allocator, binding[0], .unit(Action(binding[1]).action_name), "TextInput");
        defer b.deinit(app.allocator);
        try app.bindKeys(&.{b});
    }
}
test "UTF-16 selection respects supplementary characters" {
    try std.testing.expectEqual(5, offset(.utf16, "e🙂漢", 3));
    try std.testing.expectEqual(3, offset(.utf8, "e🙂漢", 5));
    try std.testing.expectEqual(0, boundary("e\u{301}", 3, false));
}

test "cursor treats joined emoji and a CRLF as single graphemes" {
    const emoji = "👩‍💻";
    const line = emoji ++ "\r\nx";
    try std.testing.expectEqual(emoji.len, boundary(line, 0, true));
    try std.testing.expectEqual(emoji.len + 2, boundary(line, emoji.len, true));
    try std.testing.expectEqual(0, boundary(line, emoji.len, false));
}
