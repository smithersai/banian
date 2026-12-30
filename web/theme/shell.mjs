import { tokens } from "./theme.ts"
import { Html, HtmlServer } from "@effect/ui/html"
export { Markdown, MarkdownParser } from "@effect/ui/html"
import { paperTokens } from "./tokens.ts"
import { Effect, Schema } from "effect"
import { readFileSync } from "node:fs"
import { join } from "node:path"

export const asset = name => readFileSync(join(import.meta.dirname, name), "utf8").trim()

const escape = text => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;")
/** The home screen icon and browser toolbar colors every product site shares. */
export const deviceHead = `<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="${paperTokens.light.paper}">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="${paperTokens.dark.paper}">`

export function previewHead(title, description, canonical, image, alt) {
  const name = escape(title)
  const url = escape(canonical)
  const card = escape(image)
  const cardAlt = escape(alt)
  return `<meta name="description" content="${escape(description)}">
<meta property="og:title" content="${name}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${card}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${cardAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${card}">
<meta name="twitter:image:alt" content="${cardAlt}">
<link rel="canonical" href="${url}">
<title>${name}</title>`
}

export const fontFamilies = ["Geist", "GeistMono"]
/** The fonts are in the page itself, or in `directory` when one is given. */
export const typography = directory => "/* " + asset("fonts/OFL.txt") + " */\n" +
  fontFamilies.map(family => {
    const url = directory ? directory + "/" + family + ".woff2"
      : "data:font/woff2;base64," + readFileSync(join(import.meta.dirname, "fonts", family + ".woff2")).toString("base64")
    return `@font-face{font-family:${family};font-weight:100 900;font-display:${directory ? "optional" : "swap"};src:url(${url}) format('woff2')}`
  }).join("\n")

export async function renderView(name, view) {
  const page = Html.component({ name, model: Schema.Struct({}), message: Schema.Never }).make({
    init: () => ({}),
    update: $ => $.model,
    view
  })
  const { html } = await Effect.runPromise(HtmlServer.renderToHtml(page, {}, { static: true }))
  if (!html.includes("<main")) throw new Error("Failed to render " + name)
  return html
}

export const slugify = label => label.toLowerCase().replace(/[^a-z0-9 -]/g, "").replaceAll(" ", "-")

const base = ["tokens", "style.css", "logo.css", "controls.css", "fonts"]
export const layers = {
  home: [...base, "brand.css", "home.css", "diagrams.css"],
  guide: [...base, "guide.css", "diagrams.css"]
}

export const sheet = name => name === "tokens" ? tokens : asset(name)
