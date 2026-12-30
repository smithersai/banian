//! The seven Banian component previews are deliberately independent of Hub.
//! A demo intent can change only this in-memory model.
const std = @import("std");
const g = @import("zgpui");
const main = @import("main.zig");
const v = @import("views.zig");
const core = main.core;
const eq = core.eq;
const Str = core.Str;
const UI = v.UI;
const Div = v.Div;
const px = g.px;
const rgb = g.rgb;
const storage = @import("storage.zig");
const repo = @import("repository.zig");
const pages = [_]Str{ "Foundations", "Actions", "Fields", "Choices", "Layers", "Workspace", "Feedback" };
const sorts = [_]Str{ "Name", "Last change", "File size" };
pub const Demo = enum {
    review,
    allow,
    approve,
    icon,
    hidden,
    preview,
    compact,
    comfortable,
    details,
    menu,
    name,
    changed,
    size,
    pin,
    popover,
    setting,
    dialog,
    code,
    changes,
    folder,
    file,
    retry,
    dismiss,
    loading,
    storage,
    cycle,
};
pub const Gallery = struct {
    page: usize = 0,
    review: bool = false,
    allow: bool = false,
    approved: bool = false,
    icon: bool = false,
    hidden: bool = false,
    preview: bool = true,
    compact: bool = false,
    details: bool = false,
    menu: bool = false,
    sort: usize = 0,
    cursor: usize = 0,
    pinned: bool = false,
    hovered: bool = false,
    popover: bool = false,
    setting: bool = false,
    dialog: bool = false,
    changes: bool = false,
    folder: bool = false,
    file: bool = false,
    failed: bool = true,
    loaded: bool = false,
    storage: bool = false,
    sample: usize = 0,
    pub fn act(self: *Gallery, action: Demo) void {
        switch (action) {
            .review => {
                self.review = !self.review;
                self.approved = false;
                self.allow = false;
            },
            .allow => self.allow = !self.allow,
            .approve => if (self.review and self.allow) {
                self.approved = true;
            },
            .icon => self.icon = !self.icon,
            .hidden => self.hidden = !self.hidden,
            .preview => self.preview = !self.preview,
            .compact, .comfortable => self.compact = action == .compact,
            .details => self.details = !self.details,
            .menu => {
                self.menu = !self.menu;
                self.cursor = self.sort;
            },
            .name, .changed, .size => {
                self.sort = @backingInt(action) - @backingInt(Demo.name);
                self.menu = false;
            },
            .pin => self.pinned = !self.pinned,
            .popover => self.popover = !self.popover,
            .setting => self.setting = !self.setting,
            .dialog => {
                self.dismiss();
                self.dialog = true;
            },
            .code, .changes => self.changes = action == .changes,
            .folder => {
                self.folder = !self.folder;
                self.file = false;
            },
            .file => self.file = !self.file,
            .retry => {
                self.failed = false;
                self.loaded = true;
            },
            .dismiss => self.failed = false,
            .loading => self.loaded = !self.loaded,
            .storage => self.storage = !self.storage,
            .cycle => self.sample = (self.sample + 1) % 3,
        }
    }
    pub fn menuKey(self: *Gallery, key: Str) bool {
        if (!self.menu) return false;
        if (eq(key, "up")) self.cursor = (self.cursor + sorts.len - 1) % sorts.len else if (eq(key, "down")) self.cursor = (self.cursor + 1) % sorts.len else if (eq(key, "home")) self.cursor = 0 else if (eq(key, "end")) self.cursor = sorts.len - 1 else if (eq(key, "enter") or eq(key, "return")) {
            self.sort = self.cursor;
            self.menu = false;
        } else if (eq(key, "escape")) self.menu = false else return false;
        return true;
    }
    pub fn dismiss(self: *Gallery) void {
        self.menu = false;
        self.pinned = false;
        self.hovered = false;
        self.dialog = false;
        self.popover = false;
        self.storage = false;
    }
};
fn demo(key: Demo) main.Intent {
    return .{ .verb = .demo, .index = @backingInt(key) };
}
fn button(u: UI, name: Str, key: Demo) !Div {
    return u.button(name, demo(key), false);
}
fn check(u: UI, label: Str, key: Demo, on: bool) !Div {
    const radio = key == .compact or key == .comfortable;
    const toggle = key == .preview or key == .setting;
    const mark: Str = if (radio) (if (on) "◉" else "○") else if (toggle) (if (on) "On" else "Off") else if (on) "☑" else "☐";
    return (try button(u, try u.fmt("{s}   {s}", .{ mark, label }), key)).ariaLabel(label)
        .role(if (radio) .radio_button else if (toggle) .@"switch" else .check_box).ariaToggled(if (on) .true else .false)
        .textColor(rgb(if (on) v.accent else v.cream));
}
fn disabled(u: UI, label: Str) !Div {
    return (try u.note(label)).role(.button).ariaDisabled(true).roundedLg().px3().py2().bg(rgb(v.ink));
}
fn shelf(u: UI, query: Str) !Div {
    var icons = (try u.row()).flexWrap().gap3();
    var count: usize = 0;
    for (v.icons.all) |name| {
        if (std.ascii.findIgnoreCase(@tagName(name), query) == null) continue;
        count += 1;
        icons = icons.child((try u.col()).itemsCenter().gap1().w(px(90)).py2().roundedLg().bg(rgb(v.ink))
            .child(try v.icons.draw(u.a, name, 20, v.gold)).child(try u.note(@tagName(name))));
    }
    return if (count == 0) u.note("No matching icons. Try a shorter name.") else icons;
}
fn foundations(u: UI, p: Div) !Div {
    var colors = (try u.row()).flexWrap();
    for ([_]Str{ "Ink", "Pine", "Leaf", "Cream", "Gold", "Alert" }, [_]u32{ v.ink, v.pine, v.accent, v.cream, v.gold, v.danger }) |name, c| {
        colors = colors.child((try u.col()).w(px(86)).gap1().child((try u.block()).h(px(34)).bg(rgb(c)).roundedLg().border1().borderColor(rgb(v.border))).child(try u.strong(name)).child(try u.note(try u.fmt("#{X:0>6}", .{c}))));
    }
    return p.child(colors).child(try u.heading("Newsreader italic · 27")).child((try u.row()).child(try u.strong("Interface · 14")).child((try u.note("Menlo 13   /notes/seed.md")).fontFamily("Menlo"))).child(try shelf(u, ""));
}
fn actions(u: UI, p: Div, d: *const Gallery) !Div {
    const icon = (try u.control(if (d.icon) "Close preview" else "Preview file", demo(.icon))).size(px(36)).justifyCenter().bg(rgb(v.pine)).child(try v.icons.draw(u.a, if (d.icon) .close else .file, 18, v.cream));
    var panel = p.child((try u.row()).child(try u.button(if (d.review) "Reset review" else "Start review", demo(.review), true)).child(icon).child(try u.note(if (d.icon) "Preview open" else "Preview closed")));
    if (d.approved) return panel.child(try u.text("Example approved. No files changed.", 14, v.accent));
    if (d.review) panel = panel.child((try u.row()).child(try check(u, "Enable approval", .allow, d.allow)));
    return panel.child((try u.row()).child(if (d.review and d.allow) try button(u, "Approve", .approve) else try disabled(u, "Approve")).child(try u.note("Start the sample review and enable approval.")));
}
fn fields(u: UI, p: Div) !Div {
    const title = u.m.text(u.app, 1);
    const n = try std.unicode.utf8CountCodepoints(title);
    const short = n > 0 and n < 3;
    return p.child(try u.strong("Title")).child((try u.field(1, "Example title", 38)).borderColor(rgb(if (short) v.danger else v.border)))
        .child(try u.text(if (short) "Enter at least three characters." else if (n == 0) "Three or more characters" else "Title is valid", 13, if (short) v.danger else v.muted))
        .child(try u.strong("Note")).child(try u.field(2, "Add a multiline note…", 90))
        .child(try u.strong("Find an icon")).child(try u.field(0, "Search icons", 38)).child(try shelf(u, u.m.text(u.app, 0)));
}
fn choices(u: UI, p: Div, d: *const Gallery) !Div {
    var panel = p.child(try u.strong("File list")).child((try u.row()).flexWrap().child(try check(u, "Hidden files", .hidden, d.hidden)).child(try check(u, "Preview", .preview, d.preview)).child(try disabled(u, "Locked")))
        .child(try u.strong("Density")).child((try u.row()).child(try check(u, "Compact", .compact, d.compact)).child(try check(u, "Comfortable", .comfortable, !d.compact)))
        .child((try u.row()).child((try button(u, try u.fmt("Sort by {s}   ⌄", .{sorts[d.sort]}), .menu)).ariaExpanded(d.menu)));
    if (d.menu) {
        var menu = (try u.col()).role(.menu).gap1().p2().roundedLg().bg(rgb(v.ink));
        for (sorts, [_]Demo{ .name, .changed, .size }, 0..) |name, key, i| {
            menu = menu.child((try u.button(name, demo(key), i == d.cursor)).role(.menu_item).ariaSelected(d.sort == i));
        }
        panel = panel.child(menu);
    }
    panel = panel.child((try u.row()).child((try button(u, if (d.details) "⌄  About these options" else "›  About these options", .details)).ariaExpanded(d.details)));
    if (d.details) panel = panel.child(try u.note("These examples change only the component preview."));
    return panel;
}
const Hover = struct {
    view: g.WeakEntity(main.Model),
    pub fn deinit(self: *Hover) void {
        self.view.deinit();
    }
    pub fn call(self: *Hover, over: bool, _: *g.Window, app: *g.App) !void {
        var change = Change{ .over = over };
        try self.view.update(app, &change);
    }
    const Change = struct {
        over: bool,
        pub fn call(j: *Change, m: *main.Model, cx: *main.Cx) void {
            if (m.demo.page == 4 and m.demo.hovered != j.over) {
                m.demo.hovered = j.over;
                cx.notify();
            }
        }
    };
};
fn layers(u: UI, p: Div, d: *const Gallery) !Div {
    var pane = p.child((try u.row()).child((try button(u, if (d.pinned) "Unpin hint" else "Hint", .pin)).onHover(Hover{ .view = u.weak.clone() }))
        .child((try button(u, "Options   ⌄", .popover)).ariaExpanded(d.popover)).child(try u.button("Open dialog", demo(.dialog), true)));
    if (d.pinned or d.hovered) pane = pane.child((try u.note("Press Escape to dismiss the current layer.")).role(.tooltip));
    if (d.popover) pane = pane.child((try u.row()).roundedLg().bg(rgb(v.ink)).p4().child(try check(u, "Show file sizes", .setting, d.setting)));
    return pane;
}
fn workspace(u: UI, p: Div, d: *const Gallery) !Div {
    var pane = p.child((try u.row()).child(try u.button("Code", demo(.code), !d.changes)).child(try u.button("Changes", demo(.changes), d.changes)));
    if (d.changes) return pane.child(try u.strong("No changes yet")).child(try u.note("Your saved edits will appear here."));
    const name: Str = if (d.folder) "seed.md" else "README.md";
    pane = pane.child((try u.bar()).child(try u.strong(if (d.folder) "main / notes" else "main")))
        .child(try repo.fileRow(u, .{ .name = if (d.folder) ".." else "notes", .kind = "dir" }, demo(.folder)))
        .child(try repo.fileRow(u, .{ .name = name, .kind = "file", .size = 24, .message = "First draft" }, demo(.file)));
    if (d.file) pane = pane.child(try u.heading(name)).child(try u.note("Under the canopy."));
    return pane;
}
fn example(mode: usize) ?core.Storage {
    if (mode == 2) return null;
    const n: u64 = if (mode == 0) 1048576 else 0;
    return .{ .scope = "local_branch_views", .basis = "logical_content", .status = "ready", .views = 3, .used_bytes = 5 * n, .baseline_bytes = 13 * n, .shared_bytes = 4 * n, .private_bytes = n, .saved_bytes = 8 * n, .edit_bytes = n };
}
fn feedback(u: UI, p: Div, d: *const Gallery) !Div {
    var pane = p;
    if (d.failed) pane = pane.child(try u.alert("Example preview unavailable. Try loading again.", demo(.dismiss))).child((try u.row()).child(try button(u, "Retry", .retry)));
    pane = pane.child((try u.row()).child(try u.text(if (d.loaded) "Ready · 100%" else "Loading · 40%", 14, v.accent)).child(try u.space()).child(try button(u, if (d.loaded) "Reset progress" else "Finish loading", .loading)))
        .child((try u.block()).h(px(5)).roundedFull().bg(rgb(v.ink)).child((try u.block()).w(g.relative(if (d.loaded) 1 else 0.4)).hFull().bg(rgb(v.accent))))
        .child(try u.strong("Illustrative storage · sample values only")).child((try u.row()).child(try storage.summary(u, example(d.sample), demo(.storage))).child(try button(u, "Cycle sizes", .cycle)));
    if (d.storage) pane = pane.child(try storage.detail(u, example(d.sample)));
    return pane;
}
pub fn render(u: UI) !Div {
    const d = &u.m.demo;
    const header = (try u.top()).child(try u.space()).child(try u.note("Native components    ·    Local examples only"));
    var frame = (try u.backdrop()).child(header);
    if (d.dialog) return frame.child(try v.layer(u, "Sample dialog", 420, (try u.col()).gap3().child(try u.note("Closing this example leaves your projects untouched.")).child(try u.btn("Done", .close))));
    var nav = (try u.col()).w(px(165)).gap2().flexNone();
    for (pages, 0..) |name, i| nav = nav.child((try u.button(try u.fmt("⌘{d}   {s}", .{ i + 1, name }), .{ .verb = .page, .index = i }, i == d.page)).justifyStart().ariaSelected(d.page == i));
    const p = (try u.panel()).p5().gap3().child(try u.heading(pages[d.page]));
    const panel = try switch (d.page) {
        0 => foundations(u, p),
        1 => actions(u, p, d),
        2 => fields(u, p),
        3 => choices(u, p, d),
        4 => layers(u, p, d),
        5 => workspace(u, p, d),
        else => feedback(u, p, d),
    };
    const content = (try u.col()).id("gallery-scroll").flex1().hFull().minH0().overflowYScroll().trackScroll(u.m.page).child(panel);
    return frame.child((try u.row()).itemsStart().flex1().minH0().p5().gap4().child(nav).child(content));
}
test "menu wraps, Escape cancels and Return commits" {
    var d = Gallery{};
    d.act(.menu);
    try std.testing.expect(d.menuKey("up") and d.cursor == 2);
    try std.testing.expect(d.menuKey("escape") and d.sort == 0);
    d.act(.menu);
    _ = d.menuKey("end");
    _ = d.menuKey("home");
    _ = d.menuKey("down");
    try std.testing.expect(d.menuKey("enter") and d.sort == 1 and !d.menu);
}
test "sample approval and storage cannot imply a project measurement" {
    var d = Gallery{};
    d.act(.approve);
    try std.testing.expect(!d.approved);
    d.act(.review);
    d.act(.allow);
    d.act(.approve);
    try std.testing.expect(d.approved);
    try std.testing.expect(core.sizes(example(0)).?[2] == 8 * 1048576);
    try std.testing.expect(core.sizes(example(1)).?[2] == 0);
    try std.testing.expect(core.sizes(example(2)) == null);
}
