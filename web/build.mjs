import { copyFileSync, globSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { replaceOutput } from "./output.mjs"
import { asset, deviceHead, previewHead, fontFamilies, slugify, layers, Markdown, MarkdownParser, renderView, sheet, typography } from "./theme/shell.mjs"
import { branchArrow } from "./controls.mjs"
import { diagrams } from "./diagrams.mjs"
import { agentGuide } from "./agent.mjs"
import { description, guidePreviews, lead, prompt, read, title } from "./content.mjs"
import { connectPanel, cover, icons, story } from "./story.mjs"

// Blend chestnut into warm colors only. Cool greens and the pond pass through.
const bark = `<svg aria-hidden="true" width="0" height="0" style="position:absolute"><defs>
  <filter id="chestnut" color-interpolation-filters="sRGB">
    <feColorMatrix values="1.19 0 -.19 0 0  -.23 1 .23 0 0  .04 0 .96 0 0  3 0 -3 0 0"/>
    <feComposite in2="SourceGraphic" operator="in"/>
    <feComposite in2="SourceGraphic" operator="over"/>
  </filter>
</defs></svg>`
const tree = read("tree.svg")
const productRepo = "https://github.com/smithersai/banian"
const link = (h, href, text) => h.a.attr("href", href).children(text)
const origin = "https://banian.ai"
const card = origin + "/og.png"
const cardAlt = "Banian · Give each agent a folder without copying the whole repo."
const here = import.meta.dirname
const docs = join(here, "../docs")

function connectButton(h) {
  return h.button.class("g-button g-primary").attr("type", "button").attr("data-connect", "")
    .attr("popovertarget", "connect").children(h.span.children("Connect agent"), "{{branch-arrow}}")
}

function landing(h) {
  return h.main.class("hero").attr("id", "main").children(
    cover(h, connectButton, lead),
    story(h, connectButton),
    connectPanel(h)
  )
}

async function page(name, summary, view, path = "/") {
  const guide = path !== "/"
  const html = await renderView("Banian", h => h.div.children(
    h.a.class("skip").attr("href", "#main").children("Skip to content"),
    h.header.children(
      h.a.class("logo").attr("href", "/").attr("aria-label", "Banian home").children("{{mark}}", h.b.children("Banian")),
      h.nav.attr("aria-label", "Resources").children(link(h, "/docs/", "Docs"),
        guide ? link(h, productRepo, "GitHub") : h.a.attr("href", productRepo).children("{{star}}", "Star on GitHub"))
    ), view(h)
  ))
  const styles = (guide ? [...layers.guide, "brand.css"] : layers.home)
    .map(name => name === "fonts" ? typography("/fonts") : sheet(name)).join("\n")
  const body = diagrams(icons(html
    .replaceAll("{{copy}}", () => asset("copy.svg"))
    .replace("{{mark}}", tree)
    .replace("{{star}}", read("star.svg"))
    .replaceAll("{{branch-arrow}}", `<svg class="g-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${branchArrow}"/></svg>`)
    .replace("{{forest}}", bark + '<picture><source media="(max-aspect-ratio: 4/5)" srcset="/art/mobile.webp"><img class="canopy" fetchpriority="high" src="/art/forest.webp" alt=""></picture>')))
  if (body.includes("{{")) throw new Error("Unresolved picture in " + name)
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${deviceHead}
${guide ? "" : '<link rel="alternate" type="text/markdown" title="Banian for coding agents" href="/llms.txt"><meta name="referrer" content="no-referrer">'}
${previewHead(name, summary, origin + path, card, cardAlt)}
${fontFamilies.map(family => `<link rel="preload" as="font" type="font/woff2" href="/fonts/${family}.woff2" crossorigin>`).join("\n")}
<link rel="icon" href="/favicon.svg">
${guide ? "" : ["normal", "italic"].map(style => `<link rel="preload" as="font" type="font/woff2" href="/fonts/newsreader-${style}.woff2" crossorigin>`).join("\n")}
<style>${styles}\n${read(guide ? "fs.css" : "forest.css")}
${guide ? "" : read("primary.css") + "\n" + read("portal.css")}</style>
</head>
<body class="home fs${guide ? " guide" : " trees"}">
${body}
${guide ? "" : read("portal.html").replace("{{mark}}", tree)}
${guide ? "" : "<script>" + ["portal.js", "estimate.js", "connect.js", "shoal.js", "forest.js"].map(read).join("\n").replace('"GROVE_PROMPT"', JSON.stringify(prompt)) + "</script>"}
</body>
</html>\n`
}

const route = file => "/docs/" + file.replace(/(?:^|\/)README\.md$/, "").replace(/\.md$/, "").replace(/(.+)/, "$1/")
function codeBlock(h, { language, value }) {
  const kind = language.value ?? "text"
  const tree = value.includes("├──")
  // Keep paths and options intact when wrapping terminal output.
  const words = line => line.split(/(\S*[-/]\S*)/).map((part, i) => i % 2 ? h.span.class("word").children(part) : part)
  if (tree || kind === "sh") {
    const lines = value.split("\n").flatMap((line, i) =>
      [i ? "\n" : "", h.span.class(line.startsWith("#") ? "line comment" : "line").children(...words(line))])
    return h.pre.class(tree ? "text tree" : kind).children(h.code.children(...lines))
  }
  return h.pre.class(kind).children(h.code.children(...words(value)))
}

function article(h, source, file, guides) {
  const document = MarkdownParser.parseMarkdown(source)
  const plain = nodes => nodes.map(node => node.value ?? plain(node.content ?? [])).join("")
  const ids = new Set()
  const pages = guides.map(([path, label]) => path === file
    ? h.a.attr("href", route(path)).attr("aria-current", "page").children(label) : link(h, route(path), label))
  return h.main.class("reader").attr("id", "main").children(
    h.nav.class("outline").attr("aria-label", "Docs").children(...pages),
    h.article.class("docs").children(
      h.details.class("jump").children(h.summary.children("Docs"), ...pages),
      Markdown.view(h, document, { views: {
        CodeBlock: codeBlock,
        // Keep a command or path together when it fits. Plain words flow with punctuation.
        InlineCode: (h, { value }) => /[\s/-]/.test(value) ? h.code.class("command").children(value) : h.code.children(value),
        Table: (h, table, header, rows) => h.div.class("table-wrap").children(Markdown.defaultViews.Table(h, table, header, rows)),
        Heading: (h, { level, content }, children) => {
          const slug = slugify(plain(content))
          let id = slug
          for (let i = 1; ids.has(id); ++i) id = slug + "-" + i
          ids.add(id)
          return h["h" + level].attr("id", id).children(children)
        },
        Link: (h, { url }, children) => {
          const [path, hash] = url.split("#")
          const href = path.endsWith(".md") && !path.includes(":")
            ? route(posix.join(posix.dirname(file), path)) + (hash ? "#" + hash : "") : url
          return link(h, href, children)
        }
      } })
    )
  )
}

export async function build() {
  const pages = new Map()
  pages.set("/", await page(title, description, landing))
  const files = globSync("**/*.md", { cwd: docs }).sort()
  const labels = new Map([...read("../docs/README.md").matchAll(/\[([^\]]+)\]\(([^):]+\.md)\)/g)].map(([, label, path]) => [path, label]))
  const guides = [...new Set(["README.md", ...labels.keys(), ...files])].filter(file => files.includes(file))
    .map(file => [file, file === "README.md" ? "Overview" : labels.get(file) ?? file])
  for (const [file] of guides) {
    const source = read("../docs/" + file)
    const preview = guidePreviews[file]
    if (!preview) throw new Error(`Add a guide preview for ${file} in web/content.mjs`)
    const path = route(file)
    pages.set(path, await page(preview.title + " | Banian docs", preview.description, h => article(h, source, file, guides), path))
  }
  return pages
}

function writeSite(out, pages) {
  for (const [path, html] of pages) {
    const file = join(out, path, "index.html")
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, html)
  }
  // Only the homepage and public guides are indexable. Keep the workspace and gallery out.
  const urls = [...pages.keys()].sort().map(path =>
    `  <url><loc>${new URL(path, origin).href.replaceAll("&", "&amp;")}</loc></url>`)
  writeFileSync(join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`)
  writeFileSync(join(out, "robots.txt"), `Sitemap: ${origin}/sitemap.xml\n`)
  mkdirSync(join(out, "app"), { recursive: true })
  writeFileSync(join(out, "app/index.html"), pages.get("/").replace("<head>", '<head><meta name="robots" content="noindex">'))
  for (const asset of ["workspace.mjs", "browser.mjs", "branch-export.mjs", "storage.mjs", "controls.mjs", "github.mjs"]) {
    copyFileSync(join(here, asset), join(out, "app", posix.basename(asset)))
  }
  // Ship the browser module with the editor, including its license. Never fetch
  // code from a CDN after the user has opened a local project.
  const zip = new URL(import.meta.resolve("fflate/browser"))
  const license = readFileSync(new URL("LICENSE", import.meta.resolve("fflate/package.json")), "utf8")
  writeFileSync(join(out, "app/fflate.mjs"), "/* " + license + " */\n" + readFileSync(zip, "utf8"))
  // Standalone galleries and tabs opened before a deploy also need the primary face.
  const controls = read("controls.css") + "\n" + read("primary.css")
  writeFileSync(join(out, "app/workspace.css"), controls + "\n" + read("workspace.css"))
  mkdirSync(join(out, "components"), { recursive: true })
  const meter = read("portal.html").match(/<details id="storage"[\s\S]*?<\/details>/)[0]
  const fonts = typography("/fonts") + read("forest.css").split(".home.trees")[0]
  writeFileSync(join(out, "components/index.html"), read("components.html")
    .replace("{{fonts}}", fonts).replace("{{portal}}", read("portal.css")).replace("{{meter}}", meter))
  for (const asset of ["components.mjs", "components.css"]) copyFileSync(join(here, asset), join(out, "components", asset))
  copyFileSync(join(here, "grove-local.mjs"), join(out, "grove-local.mjs"))
  copyFileSync(join(here, "compare.py"), join(out, "compare.py"))
  writeFileSync(join(out, "llms.txt"), agentGuide + "\n")
  for (const agent of ["claude", "codex", "cursor"]) {
    const name = agent + ".svg"
    copyFileSync(join(here, "./theme/agents", name), join(out, name))
  }
  mkdirSync(join(out, "fonts"), { recursive: true })
  for (const family of fontFamilies) {
    const font = "fonts/" + family + ".woff2"
    copyFileSync(join(here, "./theme", font), join(out, font))
  }
  const type = join(here, "./theme/newsreader")
  for (const style of ["normal", "italic"]) {
    copyFileSync(join(type, "newsreader-latin-standard-" + style + ".woff2"), join(out, "fonts/newsreader-" + style + ".woff2"))
  }
  copyFileSync(join(type, "OFL.txt"), join(out, "fonts/newsreader-OFL.txt"))
  mkdirSync(join(out, "art"), { recursive: true })
  for (const file of globSync("*.webp", { cwd: join(here, "art") })) {
    copyFileSync(join(here, "art", file), join(out, "art", file))
  }
  for (const file of ["og.png", "apple-touch-icon.png"]) copyFileSync(join(here, "art", file), join(out, file))
  const icon = tree.replace('class="product-symbol" aria-hidden="true"', 'color="#fff9df"')
    .replace('viewBox="0 0 40 40"', 'viewBox="-5 -5 50 50"')
  writeFileSync(join(out, "favicon.svg"), icon.replace(/<path/, '<rect x="-5" y="-5" width="50" height="50" rx="12" fill="#083f37"/><path'))
}

if (import.meta.main) {
  const pages = await build()
  try {
    replaceOutput(join(here, "dist"), out => writeSite(out, pages))
  } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND") {
      console.error("Missing build dependency. Run npm ci --ignore-scripts (add --omit=dev for preview only), then retry.")
    }
    throw error
  }
}
