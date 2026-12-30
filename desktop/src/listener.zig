//! Adapted for Banian from zgpui's tab_stop and view_example helpers (Apache-2.0).
const std = @import("std");
const gpui = @import("zgpui");
const Window = gpui.Window;
const App = gpui.App;
pub fn listen(cx: anytype, comptime callback: anytype) Listener(@TypeOf(cx.handle.*).Value, callback) {
    return .{ .target = cx.weakEntity() };
}

fn Listener(comptime V: type, comptime callback: anytype) type {
    const Event = @typeInfo(@TypeOf(callback)).@"fn".param_types[1].?;
    return struct {
        target: gpui.WeakEntity(V),
        pub fn deinit(self: *@This()) void {
            self.target.deinit();
        }
        pub fn call(self: *@This(), event: Event, w: *Window, cx: *App) !void {
            const Update = struct {
                event: Event,
                window: *Window,
                pub fn call(update: *@This(), view: *V, context: *gpui.Context(V)) !void {
                    try callback(view, update.event, update.window, context);
                }
            };
            var update = Update{ .event = event, .window = w };
            self.target.update(cx, &update) catch |err| if (err != error.EntityReleased) return err;
        }
    };
}

/// Foreground polling with a cancellable timer. Only weak handles are kept
/// across ticks, so dropping the owner also drops its outstanding wakeup.
pub fn repeat(comptime T: type, cx: *gpui.Context(T), interval: std.Io.Duration, comptime tick: anytype) !gpui.Task(void) {
    const Job = struct {
        pub const Output = void;
        app: gpui.AsyncApp,
        target: gpui.WeakEntity(T),
        executor: gpui.BackgroundExecutor,
        timer: gpui.Timer,
        pub fn deinit(self: *@This()) void {
            self.timer.deinit();
            self.executor.deinit();
            self.app.deinit();
            self.target.deinit();
        }
        pub fn poll(self: *@This(), waker: gpui.Waker) gpui.Poll(void) {
            while (true) {
                const status = self.timer.poll(waker);
                if (status != .ready) return status;
                const delay = self.target.update(&self.app, tick) catch |err| switch (err) {
                    error.EntityReleased, error.Released, error.Quitting => return .{ .ready = {} },
                    else => return .{ .failed = err },
                };
                self.timer.deinit();
                self.timer = self.executor.timer(delay) catch |err| return .{ .failed = err };
            }
        }
    };
    const bg = cx.app.backgroundExecutor();
    const timer = bg.timer(interval) catch |err| {
        bg.deinit();
        return err;
    };
    var job = Job{ .app = cx.app.toAsync(), .target = cx.weakEntity(), .executor = bg, .timer = timer };
    errdefer job.deinit();
    return cx.app.spawn(job);
}
