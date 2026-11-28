#!/usr/bin/env node
/**
 * SecNotes — static site builder.
 *
 * Reads:
 *   config.json          site-wide settings
 *   content/posts/*.md   blog posts (front matter + markdown)
 *   static/**            CSS / JS, copied as-is
 *
 * Writes:
 *   docs/                ready to deploy (GitHub Pages)
 *
 * Usage: npm run build
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { marked } = require("marked");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "docs");
const POSTS_DIR = path.join(ROOT, "content", "posts");
const STATIC_DIR = path.join(ROOT, "static");

const config = JSON.parse(fs.readFileSync(path.join(ROOT, "config.json"), "utf8"));

marked.setOptions({ gfm: true });

/* ---------------- helpers ---------------- */

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const stripMd = (body) =>
  body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+\[[ xX]\]\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*>+\s?/gm, "")
    .replace(/\s+/g, " ")
    .trim();

const excerptOf = (body, len = 170) => {
  const text = stripMd(body);
  if (text.length <= len) return text;
  const cut = text.slice(0, len);
  return cut.slice(0, cut.lastIndexOf(" ")) + "…";
};

const fmtDate = (d) =>
  d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" });

/* ---------------- front matter ---------------- */

function parseFrontMatter(raw) {
  const meta = {};
  let body = raw;
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (m) {
    body = raw.slice(m[0].length);
    for (const line of m[1].split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i === -1) continue;
      const key = line.slice(0, i).trim();
      let val = line.slice(i + 1).trim();
      if (val.startsWith("[") && val.endsWith("]")) {
        val = val
          .slice(1, -1)
          .split(",")
          .map((s) => s.trim().replace(/^["']|["']$/g, ""))
          .filter(Boolean);
      } else {
        val = val.replace(/^["']|["']$/g, "");
      }
      meta[key] = val;
    }
  }
  return { meta, body };
}

/* ---------------- load posts ---------------- */

function loadPosts() {
  if (!fs.existsSync(POSTS_DIR)) return [];
  return fs
    .readdirSync(POSTS_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const raw = fs.readFileSync(path.join(POSTS_DIR, f), "utf8");
      const { meta, body } = parseFrontMatter(raw);
      const date = meta.date ? new Date(String(meta.date) + "T00:00:00") : new Date(0);
      const tags = Array.isArray(meta.tags) ? meta.tags : meta.tags ? [meta.tags] : [];
      return {
        slug: f.replace(/\.md$/, ""),
        title: meta.title || f.replace(/\.md$/, ""),
        date,
        dateLabel: isNaN(date) ? "" : fmtDate(date),
        category: meta.category || "",
        tags,
        description: meta.description || excerptOf(body),
        html: marked.parse(body),
      };
    })
    .sort((a, b) => b.date - a.date);
}

function allTags(posts) {
  const counts = new Map();
  for (const p of posts) for (const t of p.tags) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/* ---------------- templates ---------------- */

const FAVICON =
  "data:image/svg+xml," +
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'>" +
  "<rect width='64' height='64' rx='12' fill='%23050b09'/>" +
  "<text x='32' y='43' font-family='monospace' font-size='28' fill='%2300ff9d' text-anchor='middle'>%3E_</text>" +
  "</svg>";

function layout({ title, rel, description, bodyHtml }) {
  const year = new Date().getFullYear();
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} · ${esc(config.title)}</title>
  <meta name="description" content="${esc(description || config.description)}">
  <link rel="icon" href="${FAVICON}">
  <link rel="stylesheet" href="${rel}css/style.css">
</head>
<body>
<div class="glow" aria-hidden="true"></div>
<header class="site-header">
  <a class="brand" href="${rel}index.html"><span class="prompt">secnotes</span><span class="cursor">_</span></a>
  <nav class="site-nav">
    <a href="${rel}index.html">~/notes</a>
    ${config.github ? `<a href="${esc(config.github)}" target="_blank" rel="noopener">github ↗</a>` : ""}
  </nav>
</header>
${bodyHtml}
<footer class="site-footer">
  <p>© <span id="year">${year}</span> ${esc(config.author)} · notes written in markdown, deployed from github</p>
</footer>
<script src="${rel}js/main.js"></script>
</body>
</html>
`;
}

function homePage(posts) {
  const tags = allTags(posts);
  const chips =
    `<button class="chip active" data-tag="*">all</button>` +
    tags.map(([t]) => `<button class="chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join("");

  const cards = posts
    .map(
      (p) => `
      <article class="post-card" data-tags="${esc(p.tags.join(" "))}">
        <div class="post-meta">
          ${p.dateLabel ? `<time datetime="${esc(p.date.toISOString())}">${esc(p.dateLabel)}</time>` : ""}
          ${p.category ? `<span class="cat">${esc(p.category)}</span>` : ""}
        </div>
        <h2><a href="posts/${esc(p.slug)}.html">${esc(p.title)}</a></h2>
        <p class="excerpt">${esc(p.description)}</p>
        ${p.tags.length ? `<div class="post-tags">${p.tags.map((t) => `<span class="tag">#${esc(t)}</span>`).join("")}</div>` : ""}
      </article>`
    )
    .join("");

  const listHtml = cards
    ? cards + `\n    <p class="empty" id="empty" hidden>0 results for this filter.</p>`
    : `<p class="empty">no notes yet — drop a <code>.md</code> file into <code>content/posts/</code></p>`;

  const body = `
<main class="home">
  <section class="hero">
    <p class="hero-path">~/secnotes $ whoami</p>
    <h1>field notes on <span class="accent">cybersecurity</span></h1>
    <p class="tagline">${esc(config.tagline)}</p>
  </section>
  ${tags.length ? `<section class="tags-bar" aria-label="filter by tag"><span class="tags-label">filter:</span>${chips}</section>` : ""}
  <section id="post-list">${listHtml}
  </section>
</main>`;

  return layout({ title: config.title, rel: "", description: config.description, bodyHtml: body });
}

function postPage(p) {
  const body = `
<main class="post-page">
  <article class="post">
    <a class="back" href="../index.html">← all notes</a>
    <h1>${esc(p.title)}</h1>
    <div class="post-meta">
      ${p.dateLabel ? `<time datetime="${esc(p.date.toISOString())}">${esc(p.dateLabel)}</time>` : ""}
      ${p.category ? `<span class="cat">${esc(p.category)}</span>` : ""}
      ${p.tags.length ? `<span class="post-tags">${p.tags.map((t) => `<a class="tag" href="../index.html#tag=${encodeURIComponent(t)}">#${esc(t)}</a>`).join("")}</span>` : ""}
    </div>
    <div class="post-body">
${p.html}
    </div>
    <a class="back" href="../index.html">← back to all notes</a>
  </article>
</main>`;
  return layout({ title: p.title, rel: "../", description: p.description, bodyHtml: body });
}

function notFoundPage() {
  const body = `
<main class="home">
  <section class="hero">
    <p class="hero-path">~/secnotes $ ls ./lost-page</p>
    <h1><span class="accent">404</span> — page not found</h1>
    <p class="tagline">that path doesn't exist (or has been removed).</p>
    <p class="hero-cta"><a class="btn" href="index.html">← back to the notes</a></p>
  </section>
</main>`;
  return layout({ title: "404", rel: "", description: "Page not found", bodyHtml: body });
}

/* ---------------- build ---------------- */

function main() {
  const posts = loadPosts();
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, "posts"), { recursive: true });
  fs.cpSync(STATIC_DIR, OUT, { recursive: true });

  for (const p of posts) {
    fs.writeFileSync(path.join(OUT, "posts", p.slug + ".html"), postPage(p));
  }
  fs.writeFileSync(path.join(OUT, "index.html"), homePage(posts));
  fs.writeFileSync(path.join(OUT, "404.html"), notFoundPage());

  console.log(`✓ built ${posts.length} post(s) → docs/`);
}

main();
