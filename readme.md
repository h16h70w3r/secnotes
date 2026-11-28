# SecNotes

A dark, cyber-themed static blog for cybersecurity write-ups. Write posts in
Markdown, push to GitHub, and the site deploys to **GitHub Pages** — no server,
no database, no build machine needed.

## Features

- Markdown posts with front matter (title, date, tags, category, description)
- Tag filter bar on the home page — filter state is shareable via `#tag=...` links
- Categories shown as badges on every note
- Dark cyber theme, fully self-contained (no external fonts or CDNs)
- GitHub Actions auto-deploys on every push to `main`

## Project layout

```
SecNotes/
├── build/build.js            # Markdown → static HTML generator
├── config.json               # site title, tagline, author, meta, github link
├── content/posts/*.md        # ← your blog posts live here
├── static/css/style.css      # theme (colors are CSS variables at the top)
├── static/js/main.js         # tag filtering
├── docs/                     # built site (generated, not committed)
└── .github/workflows/        # GitHub Pages deploy workflow
```

## Getting started (local)

```bash
npm install
npm run build      # builds docs/
npm run preview    # serves docs/ at http://localhost:3000
```

## Writing a post

Create a new file, e.g. `content/posts/my-first-writeup.md`:

```markdown
---
title: "My First Writeup"
date: 2026-12-01
category: "CTF"
tags: [ctf, reverse-engineering]
description: "One-line summary shown on the home page."
---

Your markdown here. Code blocks, tables and images all work.
```

Rules of thumb:

- **Filename = URL slug** → `my-first-writeup.md` → `/posts/my-first-writeup.html`
- `tags` (list) and `category` (single) drive the filter bar and the badge
- Omit `description` and the first paragraph becomes the excerpt
- New tags appear in the filter bar automatically

**Images:** give every post its own folder under `static/images/`, named the
same as the post slug, and reference them with a `<figure>` block:

```
static/images/my-first-writeup/screenshot-1.png   ← post images live here
```

```html
<figure>
  <img src="../images/my-first-writeup/screenshot-1.png" alt="What it shows" loading="lazy">
  <figcaption>Short caption for the screenshot.</figcaption>
</figure>
```

After adding images, run `npm run build` — the folder is copied into the site as-is.

## Site settings

Edit `config.json`: `title`, `tagline`, `author`, the meta `description`,
and `github` (set it to your GitHub URL to add a header link).

## Deploying to GitHub

1. Create a new **empty** repository on GitHub, e.g. `secnotes`.
2. Push this folder:

   ```bash
   git remote add origin https://github.com/<you>/secnotes.git
   git push -u origin main
   ```

3. In the repo: **Settings → Pages → Build and deployment → Source: `GitHub Actions`**
4. Push any commit — the `deploy-pages.yml` workflow builds and publishes.
   Your site goes live at: `https://<you>.github.io/<repo>/`

All links are relative, so it works the same on a user site
(`you.github.io`) and a project page (`you.github.io/repo/`).

## Customizing

- **Colors & fonts** → CSS variables at the top of `static/css/style.css`
- **Layout, header, footer** → the `layout()` / `homePage()` / `postPage()`
  template functions in `build/build.js`
- **Client behavior** (tag filter, console easter egg) → `static/js/main.js`
