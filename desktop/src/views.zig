//! Native Banian surfaces. Controls own their labels and only carry an index
//! into the snapshot that created them, never a borrowed project string.
const std = @import("std");
const g = @import("zgpui");
const main = @import("main.zig");
const listener = @import("listener.zig");
const core = main.core;
const Model = main.Model;
const Cx = main.Cx;
const Intent = main.Intent;
const Str = core.Str;
const eq = core.eq;
const Window = g.Window;
pub const Div = g.Div(Window);
const px = g.px;
const rgb = g.rgb;
const Allocator = std.mem.Allocator;
pub const cream = 0xfff9df;
pub const forest = 0x062c27;
pub const pine = 0x133f33;
pub const ink = 0x042522;
pub const panel_color = 0x092f2a;
pub const muted = 0xc4d9bc;
pub const accent = 0xcbef99;
pub const border = 0x597957;
pub const wash = 0x103d32;
pub const hover = 0x285540;
pub const danger = 0xffb79d;
pub const gold = 0xf3d68b;
pub const serif = "Newsreader 16pt";
const Box = g.BoxShadow;
const bevel = [_]Box{
    Box.init(px(0), px(2), rgb(0xfffdeb).toHsla()).withInset(),
    Box.init(px(0), px(-3), rgb(0xd49a46).toHsla()).withInset(),
    Box.init(px(0), px(2), rgb(0x81532d).toHsla()),
    Box.init(px(0), px(5), g.rgba(0x001d2180).toHsla()).blurRadius(px(10)),
};
const focus_bevel = bevel ++ [_]Box{
    Box.init(px(0), px(0), rgb(forest).toHsla()).spreadRadius(px(3)),
    Box.init(px(0), px(0), rgb(cream).toHsla()).spreadRadius(px(5)),
};
const pressed = [_]Box{
    Box.init(px(0), px(3), g.rgba(0x9e63265c).toHsla()).blurRadius(px(4)).withInset(),
    Box.init(px(0), px(1), rgb(0x81532d).toHsla()),
};
pub const Art = struct {
    forest_image: g.RenderImage,
    aspect: f32,
    pub fn init(a: Allocator) !Art {
        var decoder = try g.apple_image.AppleImageDecoder.init(a);
        defer decoder.deinit();
        var source = try decoder.open(@embedFile("art/forest.webp"), null, .{}) orelse return error.MissingForest;
        defer source.deinit();
        var frame = try source.decodeFrame(0);
        const size = frame.size();
        const width: usize = @intCast(size.width.value);
        const height: usize = @intCast(size.height.value);
        const fw: f32 = @floatFromInt(width);
        const fh: f32 = @floatFromInt(height);
        // Apply the same elliptical wash once at decode, before atlas upload.
        for (std.mem.bytesAsSlice([4]u8, frame.image.data), 0..) |*p, i| {
            const dx = (@as(f32, @floatFromInt(i % width)) + 0.5) * 2 / fw - 1;
            const dy = (@as(f32, @floatFromInt(i / width)) + 0.5) * 2 / fh - 1;
            const t = std.math.clamp((@sqrt((dx * dx + dy * dy) * 0.5) - 0.14) / 0.66, 0, 1);
            const alpha = 0.90 - 0.45 * t;
            for ([_]f32{ 33 + t, 29 + 3 * t, 4 + t }, 0..) |c, k| p[k] = @intFromFloat(@as(f32, @floatFromInt(p[k])) * (1 - alpha) + c * alpha + 0.5);
        }
        const image = g.RenderImage.fromFrames(a, &.{frame}) catch |err| {
            frame.deinit();
            return err;
        };
        return .{ .forest_image = image, .aspect = fw / fh };
    }
    pub fn deinit(self: *Art) void {
        self.forest_image.deinit();
    }
};

const Click = struct {
    weak: g.WeakEntity(Model),
    intent: Intent,
    generation: u64,
    version: i64,
    pub fn deinit(self: *Click) void {
        self.weak.deinit();
    }
    pub fn call(self: *Click, _: *const g.ClickEvent, w: *Window, app: *g.App) !void {
        self.weak.update(app, &Dispatch{ .click = self, .window = w }) catch |err| if (err != error.EntityReleased) return err;
    }
    const Dispatch = struct {
        click: *Click,
        window: *Window,
        pub fn call(job: *const Dispatch, m: *Model, cx: *Cx) !void {
            const c = job.click;
            if (m.generation != c.generation or m.state.version != c.version) return;
            if (c.intent.verb == .leave) return m.confirmLeave(job.window, cx);
            try m.invoke(c.intent, cx);
        }
    };
};
pub const UI = struct {
    a: Allocator,
    tmp: Allocator,
    app: *g.App,
    w: *Window,
    m: *const Model,
    weak: g.WeakEntity(Model),
    width: f32,
    height: f32,
    pub fn fmt(u: UI, comptime format: Str, args: anytype) !Str {
        return std.fmt.allocPrint(u.tmp, format, args);
    }
    pub fn block(u: UI) !Div {
        return Div.init(u.a);
    }
    pub fn col(u: UI) !Div {
        return (try u.block()).flex().flexCol().minW0();
    }
    pub fn row(u: UI) !Div {
        return (try u.block()).flex().flexRow().itemsCenter().minW0().gap2();
    }
    pub fn space(u: UI) !Div {
        return (try u.block()).flex1();
    }
    pub fn panel(u: UI) !Div {
        return (try u.col()).wFull().flexNone().roundedXl().bg(rgb(panel_color)).border1().borderColor(rgb(border)).overflowHidden();
    }
    pub fn bar(u: UI) !Div {
        return (try u.row()).wFull().px4().py2().minH(px(44)).bg(rgb(wash)).flexNone();
    }
    pub fn label(u: UI, s: Str) !g.Text {
        return g.text(@src(), try g.SharedString.init(u.a, s));
    }
    pub fn text(u: UI, s: Str, size: f32, c: u32) !Div {
        return (try u.block()).minW0().textSize(px(size)).lineHeight(px(size * 1.4)).textColor(rgb(c)).child(try u.label(s));
    }
    pub fn note(u: UI, s: Str) !Div {
        return u.text(s, 13, muted);
    }
    pub fn strong(u: UI, s: Str) !Div {
        return (try u.text(s, 14, cream)).fontWeight(.SEMIBOLD).truncate();
    }
    pub fn heading(u: UI, s: Str) !Div {
        return (try u.text(s, 27, cream)).fontFamily(serif).italic();
    }
    pub fn control(u: UI, name: Str, intent: Intent) !Div {
        const id = g.ElementId.namedUsize(@tagName(intent.verb), intent.index);
        return (try u.row()).id(id).role(.button).ariaLabel(name).focusable().tabStop(true).cursorPointer().flexNone()
            .border2().borderColor(g.transparentBlack()).roundedLg()
            .focusVisible(g.styled(g.StyleRefinement{}).borderColor(rgb(gold)).finish())
            .onClick(Click{ .weak = u.weak.clone(), .intent = intent, .version = u.m.state.version, .generation = u.m.generation });
    }
    pub fn button(u: UI, name: Str, intent: Intent, is_primary: bool) !Div {
        var b = (try u.control(name, intent)).justifyCenter().h(px(34)).px3().textSize(px(13)).lineHeight(px(18)).fontWeight(.SEMIBOLD);
        if (is_primary) {
            b = b.bg(g.linearGradient(178, g.linearColorStop(rgb(0xfff9d6), 0), g.linearColorStop(rgb(0xefc66d), 1)))
                .rounded(px(9)).roundedTl(px(15)).roundedBr(px(15)).border1().borderColor(rgb(0xffe8a9)).textColor(rgb(pine)).shadow(&bevel)
                .hover(g.styled(g.StyleRefinement{}).bg(g.linearGradient(178, g.linearColorStop(rgb(0xfffde9), 0), g.linearColorStop(rgb(0xffda7c), 1))).finish())
                .active(g.styled(g.StyleRefinement{}).bg(rgb(0xf4d187)).textColor(rgb(0x563a24)).shadow(&pressed).finish())
                .focusVisible(g.styled(g.StyleRefinement{}).shadow(&focus_bevel).finish());
        } else b = b.bg(rgb(pine)).textColor(rgb(cream)).hover(g.styled(g.StyleRefinement{}).bg(rgb(hover)).finish()).active(g.styled(g.StyleRefinement{}).bg(rgb(ink)).finish());
        return b.child(try u.label(name));
    }
    pub fn btn(u: UI, name: Str, v: main.Verb) !Div {
        return u.button(name, .{ .verb = v }, false);
    }
    pub fn primary(u: UI, name: Str, v: main.Verb) !Div {
        return u.button(name, .{ .verb = v }, true);
    }
    pub fn field(u: UI, index: usize, name: Str, height: f32) !Div {
        if (!eq(u.m.fields[index].read(u.app).placeholder, name)) {
            var f = try u.m.fields[index].asMut(u.app);
            defer f.deinit();
            f.getMut().placeholder = name;
        }
        const focused = u.w.isFocused(u.m.fields[index].read(u.app).focus_handle.id);
        return (try u.row()).id(g.ElementId.namedUsize("input", index)).wFull().h(px(height)).px2().py(px(6)).flexNone().roundedLg().bg(rgb(ink)).border1().borderColor(rgb(if (focused) gold else border)).child(try u.m.fields[index].clone());
    }
    pub fn brand(u: UI) !Div {
        return (try u.row()).flexNone().child((try g.svg(Window, u.a)).size(px(32)).data(@embedFile("tree.svg")).textColor(rgb(cream))).child((try u.text("Banian", 28, cream)).fontFamily(serif).italic());
    }
    pub fn top(u: UI) !Div {
        return (try u.row()).wFull().h(px(64)).flexNone().pl(px(92)).pr(px(20)).bg(g.rgba(0x082e2bd9)).windowControlArea(.drag).child(try u.brand());
    }
    pub fn alert(u: UI, msg: Str, close: Intent) !Div {
        var notice = (try u.row()).wFull().flexNone().px4().py2().bg(rgb(0x542d20)).child((try u.text(msg, 14, 0xffebd8)).flex1().role(.alert));
        if (u.m.rejected) notice = notice.child(try u.btn("Reload…", .refresh));
        return notice.child(try u.button("Dismiss", close, false));
    }
    pub fn backdrop(u: UI) !Div {
        const art = &u.m.art.?;
        const h = @max(u.height, u.width / art.aspect);
        const width = h * art.aspect;
        return (try u.col()).sizeFull().relative().overflowHidden().bg(rgb(ink)).child((try g.img(Window, u.a, &art.forest_image)).absolute().w(px(width)).h(px(h)).left(px((u.width - width) * 0.5)).top(px((u.height - h) * 0.56)));
    }
    fn welcome(u: UI) !Div {
        var head = (try u.top()).child(try u.space());
        if (u.m.active == null) head = head.child(if (u.m.repo.len != 0) try u.btn("Retry", .retry) else try u.note("Local files   ·   No project open"));
        var body = (try u.backdrop()).child(head);
        if (u.m.message) |msg| body = body.child(try u.alert(msg, .{ .verb = .dismiss }));
        const size = std.math.clamp(u.width * 0.062, 45, 82);
        var center = (try u.col()).flex1().itemsCenter().justifyCenter().pb(px(64)).px(px(32))
            .child((try u.text("Your workspace", size, 0xfff6ce)).lineHeight(px(size * 1.08)).fontFamily(serif).italic().mb(px(18)))
            .child((try u.text("Choose the root folder of a Git repository.", 16, 0xe4ebd7)).mb(px(26)));
        if (u.m.active == null) {
            center = center.child((try u.primary("Choose a folder   ⌘O", .choose)).h(px(54)).rounded(px(14)).roundedTl(px(21)).roundedBr(px(21)).px(px(32)).textSize(px(17)).lineHeight(px(24)));
        } else center = center.child((try u.note("Opening repository…")).h(px(54)));
        return body.child(center.child((try u.note("Work offline. Saved changes stay private on this Mac.")).mt(px(14))));
    }
};

pub fn render(m: *Model, w: *Window, cx: *Cx) !Div {
    var arena = std.heap.ArenaAllocator.init(cx.app.allocator);
    defer arena.deinit();
    var u = UI{ .a = cx.app.allocator, .tmp = arena.allocator(), .app = cx.app, .w = w, .m = m, .weak = cx.weakEntity(), .width = w.viewportSize().width.value, .height = w.viewportSize().height.value };
    defer u.weak.deinit();
    const root = (try u.col()).id("Banian").sizeFull().overflowHidden().trackFocus(&m.focus).onKeyDown(listener.listen(cx, Model.keys)).textColor(rgb(cream)).textSize(px(14)).lineHeight(px(20)).bg(rgb(ink));
    return root.child(if (m.cfg.components) try @import("gallery.zig").render(u) else if (m.snapshot == null) try u.welcome() else try workspace(u));
}
const storage = @import("storage.zig");
const repo = @import("repository.zig");
pub const icons = @import("icons.zig");
const discussions = @import("discussions.zig");

fn workspace(u: UI) !Div {
    const s = &u.m.state;
    if (u.m.leaving) |decision| return leavePrompt(u, decision);
    if (s.dialog.len != 0) return (try u.backdrop()).child(try u.top()).child(try modal(u));
    const narrow = u.width < 972;
    var head = (try u.top()).child((try u.strong(if (narrow) s.repo else try u.fmt("{s} / {s}", .{ s.owner, s.repo }))).flex1());
    head = head.child(try storage.summary(u, s.storage, .{ .verb = .storage }))
        .child(try u.btn(if (narrow) "Folder" else "Choose a folder", .choose))
        .child(try u.primary(if (s.agents.len == 0) "Connect agent" else try u.fmt("Agents · {d}", .{s.agents.len}), .connect));
    var tabs = (try u.row()).flexNone().h(px(49)).px5().bg(rgb(panel_color)).borderB1().borderColor(rgb(border));
    for ([_]Str{ "Code", "Issues", "Changes", "Runs", "Chat" }, 0..) |title, i| {
        const active = eq(s.tab, main.tabs[i]);
        var tab = (try u.control(title, .{ .verb = .tab, .index = i })).ariaSelected(active).h(px(39)).px(px(if (narrow) @as(f32, 7) else 12)).textColor(rgb(if (active) accent else muted))
            .hover(g.styled(g.StyleRefinement{}).bg(rgb(hover)).finish()).child(try icons.draw(u.a, ([_]icons.Icon{ .code, .issues, .changes, .runs, .chat })[i], 16, if (active) accent else muted)).child(try u.label(title));
        if (active) tab = tab.bg(rgb(pine)).fontWeight(.SEMIBOLD);
        if (i == 1) {
            var count: usize = 0;
            for (s.issues) |issue| if (issue.open) {
                count += 1;
            };
            if (count > 0) tab = tab.child(try u.note(try u.fmt("{d}", .{count})));
        }
        tabs = tabs.child(tab);
    }
    tabs = tabs.child(try u.space());
    if (eq(s.sync, "off")) tabs = tabs.child(try u.note("Sync off"));
    if (u.m.active) |job| if (!narrow and job.request.action != .poll) {
        tabs = tabs.child(try u.note("Updating…"));
    };
    tabs = tabs.child(try u.btn("Refresh", .refresh));
    var body = (try u.backdrop()).child(head).child(tabs);

    if (u.m.message) |msg| body = body.child(try u.alert(msg, .{ .verb = .dismiss }));
    if (s.edits_stale) body = body.child((try u.text("Saved edits are out of date. Export them before comparing them with the current revision.", 14, danger)).px5().py2().bg(rgb(ink)));
    if (s.sync_message) |msg| if (msg.len > 0 and !eq(msg, "Sync is off.")) {
        body = body.child((try u.note(msg)).px5().py2().bg(rgb(pine)));
    };
    var page = (try u.col()).id("workspace").flex1().minH0().p5().gap4();
    if (!u.m.usesList()) page = page.overflowYScroll().trackScroll(u.m.page);
    const content = if (eq(s.tab, "issues")) try discussions.issues(u) else if (eq(s.tab, "runs")) try discussions.runs(u) else if (eq(s.tab, "chat")) try discussions.chat(u) else if (eq(s.tab, "changes")) try repo.changes(u) else try repo.code(u);
    return body.child(page.child(content));
}

fn leavePrompt(u: UI, decision: main.Leave) !Div {
    const exit = decision.target == null;
    const reload = !exit and decision.target.?.verb == .refresh;
    const title = if (exit) "Close Banian?" else if (reload) "Reload the workspace?" else switch (decision.kind.?) {
        .file => "Discard this draft?",
        .issue => "Discard this issue draft?",
        .comment => "Discard this comment?",
        .chat => "Discard this message?",
    };
    const detail = if (exit)
        "Unsaved text may be lost when this window closes. Keep editing to finish your draft."
    else if (reload)
        "Reloading replaces your text with the current workspace version. Keep editing to copy your draft first."
    else switch (decision.kind.?) {
        .file => "Only changes since your last save will be lost.",
        .issue => "The draft will be lost. No issue will be created.",
        .comment => "Your unsent comment will be lost.",
        .chat => "Your unsent message will be lost.",
    };
    const proceed = if (exit) "Close anyway" else if (reload) "Reload anyway" else "Discard draft";
    const choices = (try u.row()).mt(px(8)).child(try u.space())
        .child((try u.btn(proceed, .leave)).textColor(rgb(danger)))
        .child((try u.primary("Keep editing", .keep_writing)).trackFocus(&u.m.keep_focus));
    const sheet = (try u.panel()).role(.dialog).ariaLabel(title).w(px(472)).shadowXl().p5().gap3()
        .child(try u.heading(title)).child(try u.text(detail, 15, muted)).child(choices);
    return (try u.backdrop()).child(try u.top()).child((try u.col()).absolute().inset0().sizeFull()
        .itemsCenter().justifyCenter().bg(g.rgba(0x001813aa)).child(sheet));
}

fn connect(u: UI) !Div {
    const s = &u.m.state;
    var body = (try u.col()).gap3().child(try u.strong(s.repo));
    for (s.agents, 0..) |agent, i| {
        body = body.child((try u.row()).child((try u.col()).flex1().child(try u.strong(agent.name)).child(try u.note(try u.fmt("{s} · {s}", .{ agent.location, agent.branch }))))
            .child(try u.button("Disconnect", .{ .verb = .revoke, .index = i }, false)));
    }
    if (s.pairing) |invite| {
        body = body.child(try u.note("Give this command only to your intended local agent. Replace NAME with its name. The invitation lasts three minutes."))
            .child((try u.text(try u.m.command(u.tmp), 12, cream)).fontFamily("Menlo").p3().bg(rgb(ink)).roundedLg())
            .child((try u.row()).child(try u.btn("Copy command", .copy_invite)).child(try u.space()).child((try u.text(invite.code, 21, gold)).fontFamily("Menlo")));
        if (invite.name.len > 0) {
            body = body.child(try u.strong(try u.fmt("Approve {s}?", .{invite.name}))).child(try u.note("Compare the code with your agent. Approval shares this project's files, private edits, discussions and workspace controls."))
                .child(try u.primary("Approve matching code", .approve));
        } else body = body.child(try u.note("Waiting for the agent to request approval…"));
        return body.child((try u.row()).child(try u.btn("Cancel invitation", .cancel_pair)).child(try u.btn("New invitation", .pair)));
    }
    return body.child(try u.note("Connect a local agent without a Banian account. You decide whether to approve access to this project. Your agent may send context to its model provider."))
        .child(try u.primary("Create invitation", .pair));
}
fn modal(u: UI) !Div {
    const s = &u.m.state;
    const d = s.dialog;
    var width: f32 = 510;
    var title: Str = "Workspace";
    var content = (try u.col()).gap3();
    if (eq(d, "storage")) {
        width = 590;
        title = "File content on this Mac";
        content = content.child(try storage.detail(u, s.storage));
    } else if (eq(d, "connect")) {
        title = "Connect agent";
        content = content.child(try connect(u));
    } else if (eq(d, "branch")) {
        title = "Switch branches";
        content = content.child(try u.note("Browse another branch without changing your working tree."));
        for (s.branches, 0..) |b, i| {
            const button = try u.button(b, .{ .verb = .branch, .index = i }, false);
            content = content.child(if (eq(b, s.branch)) button.textColor(rgb(accent)).child("✓") else button);
        }
    } else if (eq(d, "history")) {
        width = 665;
        title = "Commits";
        for (s.history) |c| content = content.child((try u.col()).gap1().child(try u.strong(c.message))
            .child(try u.note(try u.fmt("{s}   {s}   {s}", .{ repo.short(c.head), c.author, try repo.age(u, c.created) }))));
        if (s.history.len == 0) content = content.child(try u.note("No commits yet."));
    } else if (eq(d, "new_issue")) {
        title = "New issue";
        width = 622;
        content = content.child(try u.strong("Title")).child(try u.field(1, "Issue title", 37))
            .child(try u.strong("Description")).child(try u.field(2, "Describe the issue…", if (u.height < 600) 112 else 154))
            .child((try u.row()).child(try u.note("⌘↵ to submit")).child(try u.space()).child(try u.primary("Create issue", .submit)));
    } else if (eq(d, "edit")) {
        title = "Edit private copy";
        width = @min(940, u.width - 105);
        content = content.child(try u.strong(s.path)).child((try u.field(2, "File contents", std.math.clamp(u.height - 330, 150, 535))).fontFamily("Menlo"))
            .child((try u.row()).child(try u.note("The working tree and branch stay unchanged.")).child(try u.space()).child(try u.primary("Save private edit", .submit)));
    } else if (eq(d, "discard")) {
        title = "Discard private edit?";
        content = content.child(try u.strong(s.path)).child(try u.note("The saved private version of this file will be removed. This cannot be undone."))
            .child((try u.row()).child(try u.space()).child(try u.btn("Keep edit", .close)).child((try u.btn("Discard edit", .confirm_discard)).textColor(rgb(danger))));
    } else if (std.mem.startsWith(u8, d, "run-")) {
        title = "Run details";
        width = 680;
        content = content.child(try discussions.runDetails(u));
    } else content = content.child(try u.note("This dialog is unavailable in this version of Banian."));
    return layer(u, title, width, content);
}
pub fn layer(u: UI, title: Str, width: f32, content: Div) !Div {
    const close = (try u.btn("×", .close)).ariaLabel("Close dialog").textSize(px(22)).w(px(36)).px0();
    const chrome = (try u.bar()).child(try u.heading(title)).child(try u.space()).child(close);
    var sheet = (try u.panel()).role(.dialog).ariaLabel(title).w(px(width)).maxH(px(u.height - 85)).shadowXl().child(chrome);
    if (u.m.message) |message| sheet = sheet.child(try u.alert(message, .{ .verb = .dismiss }));
    const scroll = (try u.col()).id("dialog-content").minH0().overflowYScroll().p4().child(content.flexNone());
    return (try u.col()).absolute().inset0().sizeFull().itemsCenter().justifyCenter().bg(g.rgba(0x001813cc)).child(sheet.child(scroll));
}
test {
    _ = storage;
    _ = repo;
    _ = discussions;
}
