use crate::{Grove, input::Field};
use gpui::{BoxShadow, linear_color_stop, linear_gradient, rgba};
use gpui::{
    Context, Div, ElementId, Entity, Focusable, FontWeight, Role, Stateful, Svg, Window, div,
    prelude::*, px, rgb, svg,
};
use serde_json::Value;

pub const CREAM: u32 = 0xfff9df;
pub const FOREST: u32 = 0x062c27;
pub const PINE: u32 = 0x133f33;
pub const TEAL: u32 = 0x0b493b;
pub const INK: u32 = 0xfff9df;
pub const MUTED: u32 = 0xc4d9bc;
pub const ACCENT: u32 = 0xcbef99;
pub const PAPER: u32 = 0x042522;
pub const WHITE: u32 = 0x092f2a;
pub const BORDER: u32 = 0x597957;
pub const WASH: u32 = 0x103d32;
pub const HOVER: u32 = 0x285540;
pub const DANGER: u32 = 0xffb79d;
pub const GOLD: u32 = 0xf3d68b;
pub const BARK: u32 = 0x563a24;
pub const MONO: &str = "Menlo";
pub static SERIF_FALLBACK: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

#[derive(Clone, Copy)]
pub struct Serif(&'static str);

pub const SERIF: Serif = Serif("Newsreader 16pt");

impl From<Serif> for gpui::SharedString {
    fn from(family: Serif) -> Self {
        if SERIF_FALLBACK.load(std::sync::atomic::Ordering::Relaxed) {
            "Georgia".into()
        } else {
            family.0.into()
        }
    }
}

pub fn row() -> Div {
    div().flex().flex_row().items_center().min_w_0().gap(px(8.))
}
pub fn col() -> Div {
    div().flex().flex_col().min_w_0()
}
pub fn space() -> Div {
    div().flex_1()
}
pub fn icon(name: &'static str, size: f32, color: u32) -> Svg {
    svg()
        .path(name)
        .size(px(size))
        .flex_none()
        .text_color(rgb(color))
}
pub fn strong(label: impl Into<String>) -> Div {
    div()
        .min_w_0()
        .truncate()
        .font_weight(FontWeight::SEMIBOLD)
        .child(label.into())
}
pub fn note(label: impl Into<String>) -> Div {
    div()
        .min_w_0()
        .text_size(px(13.))
        .line_height(px(19.))
        .text_color(rgb(MUTED))
        .child(label.into())
}
pub fn badge(label: impl Into<String>) -> Div {
    row()
        .flex_none()
        .px(px(8.))
        .h(px(21.))
        .rounded_full()
        .bg(rgb(HOVER))
        .text_size(px(12.))
        .font_weight(FontWeight::MEDIUM)
        .text_color(rgb(ACCENT))
        .child(label.into())
}
pub fn heading(label: impl Into<String>) -> Div {
    strong(label).text_size(px(20.)).line_height(px(28.))
}
pub fn panel() -> Div {
    col()
        .flex_none()
        .relative()
        .bg(rgb(WHITE))
        .text_color(rgb(CREAM))
        .rounded(px(11.))
        .rounded_tl(px(19.))
        .rounded_br(px(19.))
        .border_1()
        .border_color(rgb(BORDER))
        .overflow_hidden()
        .child(
            div()
                .absolute()
                .top(px(0.))
                .left(px(16.))
                .right(px(12.))
                .h(px(1.))
                .bg(rgb(HOVER)),
        )
}
pub fn bar() -> Div {
    row()
        .flex_none()
        .min_h(px(45.))
        .px(px(15.))
        .py(px(8.))
        .bg(rgb(WASH))
        .border_b_1()
        .border_color(rgb(BORDER))
}
pub fn blank(symbol: &'static str, title: &str, body: &str) -> Div {
    col()
        .items_center()
        .justify_center()
        .py(px(50.))
        .px(px(30.))
        .gap(px(9.))
        .child(icon(symbol, 28., ACCENT))
        .child(heading(title))
        .child(note(body).text_center().max_w(px(390.)))
}

pub fn control(
    id: impl Into<ElementId>,
    label: impl Into<String>,
    action: Value,
    cx: &mut Context<Grove>,
) -> Stateful<Div> {
    row()
        .id(id)
        .role(Role::Button)
        .aria_label(label.into())
        .focusable()
        .tab_stop(true)
        .cursor_pointer()
        .focus_visible(|s| {
            s.shadow(vec![gpui::BoxShadow {
                color: rgb(GOLD).into(),
                offset: gpui::point(px(0.), px(0.)),
                blur_radius: px(0.),
                spread_radius: px(2.),
                inset: false,
            }])
        })
        .active(|s| s.opacity(0.82))
        .on_click(cx.listener(move |view, _, w, cx| view.invoke(action.clone(), w, cx)))
}

// Match web/primary.css. GPUI uses two gradient stops and circular corner radii.
pub fn primary_face(button: Stateful<Div>, large: bool) -> Stateful<Div> {
    let (round, tight) = if large { (21., 14.) } else { (15., 9.) };
    let face = |top, bottom| {
        // Metal scales the gradient by aspect ratio. Keep the light above the label on wide controls.
        linear_gradient(
            178.,
            linear_color_stop(rgb(top), 0.),
            linear_color_stop(rgb(bottom), 1.),
        )
    };
    let bevel = |focus: bool| {
        let mut layers = vec![
            BoxShadow::new(px(0.), px(2.), rgb(0xfffdeb).into()).inset(),
            BoxShadow::new(px(0.), px(-3.), rgb(0xd49a46).into()).inset(),
            BoxShadow::new(px(0.), px(2.), rgb(0x81532d).into()),
            BoxShadow::new(px(0.), px(5.), rgba(0x001d2180).into()).blur_radius(px(10.)),
        ];
        if focus {
            layers.push(BoxShadow::new(px(0.), px(0.), rgb(FOREST).into()).spread_radius(px(3.)));
            layers.push(BoxShadow::new(px(0.), px(0.), rgb(CREAM).into()).spread_radius(px(5.)));
        }
        layers
    };
    button
        .rounded(px(tight))
        .rounded_tl(px(round))
        .rounded_br(px(round))
        .text_color(rgb(PINE))
        .border_1()
        .border_color(rgb(0xffe8a9))
        .bg(face(0xfff9d6, 0xefc66d))
        .shadow(bevel(false))
        .focus_visible(|s| s.shadow(bevel(true)))
        .hover(|s| s.bg(face(0xfffde9, 0xffda7c)))
        .active(|s| {
            s.bg(rgb(0xf4d187)).text_color(rgb(BARK)).shadow(vec![
                BoxShadow::new(px(0.), px(3.), rgba(0x9e63265c).into())
                    .blur_radius(px(4.))
                    .inset(),
                BoxShadow::new(px(0.), px(1.), rgb(0x81532d).into()),
            ])
        })
}

pub fn primary_action(
    id: &'static str,
    label: &str,
    shortcut: Option<&str>,
    action: Value,
    cx: &mut Context<Grove>,
) -> Stateful<Div> {
    let button = control(id, label, action, cx);
    primary_face(button, true)
        .w(px(210.))
        .h(px(52.))
        .flex_none()
        .justify_center()
        .px(px(20.))
        .gap(px(14.))
        .text_size(px(17.))
        .line_height(px(23.))
        .font_weight(FontWeight::SEMIBOLD)
        .whitespace_nowrap()
        .child(div().flex_none().child(label.to_owned()))
        .when(shortcut.is_none(), |e| {
            e.child(icon("branch-arrow", 22., PINE))
        })
        .when_some(shortcut, |e, key| {
            e.child(
                div()
                    .relative()
                    .flex_none()
                    .text_size(px(14.))
                    .font_weight(FontWeight::MEDIUM)
                    .text_color(rgb(FOREST))
                    .child(key.to_owned()),
            )
        })
}

pub fn button(
    id: impl Into<ElementId>,
    label: &str,
    symbol: &'static str,
    action: Value,
    primary: bool,
    cx: &mut Context<Grove>,
) -> Stateful<Div> {
    let button = control(id, label, action, cx)
        .h(px(33.))
        .flex_none()
        .justify_center()
        .px(px(12.))
        .text_size(px(13.))
        .font_weight(FontWeight::MEDIUM)
        .whitespace_nowrap();
    let button = if primary {
        primary_face(button, false)
            .px(px(13.))
            .font_weight(FontWeight::SEMIBOLD)
    } else {
        button
            .rounded(px(9.))
            .rounded_tl(px(16.))
            .rounded_br(px(16.))
            .border_1()
            .border_color(rgb(BORDER))
            .bg(rgb(PINE))
            .text_color(rgb(CREAM))
            .hover(|s| s.bg(rgb(HOVER)).border_color(rgb(ACCENT)))
            .active(|s| s.bg(rgb(FOREST)))
    };
    button
        .when(!symbol.is_empty(), |e| {
            e.child(icon(symbol, 16., if primary { PINE } else { ACCENT }))
        })
        .child(div().relative().child(label.to_owned()))
}
pub fn field(input: &Entity<Field>, height: f32, w: &Window, cx: &Context<Grove>) -> Div {
    let focused = input.focus_handle(cx).is_focused(w);
    row()
        .w_full()
        .h(px(height))
        .relative()
        .px(px(10.))
        .py(px(6.))
        .bg(rgb(PAPER))
        .text_color(rgb(CREAM))
        .rounded(px(9.))
        .rounded_tl(px(13.))
        .rounded_br(px(13.))
        .border_1()
        .border_color(rgb(BORDER))
        .when(!focused, |e| e.hover(|s| s.border_color(rgb(ACCENT))))
        .when(focused, |e| e.border_color(rgb(GOLD)))
        .child(
            div()
                .absolute()
                .bottom(px(0.))
                .left(px(10.))
                .right(px(12.))
                .h(px(1.))
                .bg(rgb(PINE)),
        )
        .child(input.clone())
}
pub fn avatar(name: &str) -> Div {
    let initial = name
        .chars()
        .next()
        .unwrap_or('?')
        .to_uppercase()
        .to_string();
    row()
        .size(px(23.))
        .flex_none()
        .rounded_full()
        .justify_center()
        .bg(rgb(ACCENT))
        .text_color(rgb(FOREST))
        .text_size(px(12.))
        .font_weight(FontWeight::SEMIBOLD)
        .child(initial)
}
