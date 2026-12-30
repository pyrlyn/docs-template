#!/usr/bin/env node
// pyrlyn/docs-template — zero-dependency static generator for technical documentation sites.
// Reads README.md and the Obsidian vault in docs/ of a technical repository and writes
// a plain documentation site to website/dist/.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const TEMPLATE_NAME = "pyrlyn/docs-template";
export const TEMPLATE_VERSION = "v0.1.0";
const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- config
export const CONFIG_CANDIDATES = ["website/site.json", "docs/site.json"];
const ALLOWED_KEYS = new Set(["$schema", "generator", "version", "docsDomain", "name", "repoUrl", "branch", "logo", "docsDir", "readme", "outDir"]);
const VERSION_RE = /^v\d+\.\d+\.\d+$/;
const DOMAIN_RE = /^(\{\{[a-z_]+\}\}|[a-z0-9.-]+)$/i;

function fail(msg) { throw new Error(msg); }

function relInside(value, field, file) {
  if (typeof value !== "string" || !value.trim()) fail(file + ': "' + field + '" must be a non-empty relative path');
  if (/^(https?:|data:|\/)/i.test(value) || path.isAbsolute(value)) fail(file + ': "' + field + '" must be repository-relative');
  const n = path.posix.normalize(value.replace(/\\/g, "/"));
  if (n === ".." || n.startsWith("../")) fail(file + ': "' + field + '" must stay inside the repository');
  return n;
}

export function loadConfig(root) {
  const found = CONFIG_CANDIDATES.map((c) => path.join(root, c)).filter((p) => fs.existsSync(p));
  if (found.length === 0) fail("No config found. Add website/site.json (or docs/site.json) pinning " + TEMPLATE_NAME + ".");
  const file = path.relative(root, found[0]);
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(found[0], "utf8")); } catch (e) { fail(file + ": invalid JSON: " + e.message); }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) fail(file + ": must be a JSON object");
  for (const k of Object.keys(cfg)) if (!ALLOWED_KEYS.has(k)) fail(file + ': unknown key "' + k + '"');
  if (cfg.generator !== undefined && cfg.generator !== TEMPLATE_NAME) fail(file + ': "generator" must be "' + TEMPLATE_NAME + '"');
  if (typeof cfg.version !== "string" || !VERSION_RE.test(cfg.version)) fail(file + ': "version" must pin an exact tag such as v0.1.0');
  const docsDomain = cfg.docsDomain === undefined ? "{{docs_domain}}" : cfg.docsDomain;
  if (typeof docsDomain !== "string" || !DOMAIN_RE.test(docsDomain)) fail(file + ': "docsDomain" must be a bare domain such as "example.dev" or the placeholder "{{docs_domain}}"');
  if (cfg.name !== undefined && (typeof cfg.name !== "string" || !cfg.name.trim())) fail(file + ': "name" must be a non-empty string');
  if (cfg.repoUrl !== undefined && (typeof cfg.repoUrl !== "string" || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(cfg.repoUrl))) fail(file + ': "repoUrl" must look like https://github.com/<owner>/<repo>');
  if (cfg.branch !== undefined && (typeof cfg.branch !== "string" || !/^[\w./-]+$/.test(cfg.branch))) fail(file + ': "branch" must be a branch name');
  let logo = null;
  if (cfg.logo !== undefined && cfg.logo !== false) {
    if (typeof cfg.logo === "string") logo = { light: relInside(cfg.logo, "logo", file), dark: null };
    else if (cfg.logo && typeof cfg.logo === "object" && !Array.isArray(cfg.logo)) {
      for (const k of Object.keys(cfg.logo)) if (k !== "light" && k !== "dark") fail(file + ': unknown key "logo.' + k + '"');
      logo = { light: relInside(cfg.logo.light, "logo.light", file), dark: cfg.logo.dark === undefined ? null : relInside(cfg.logo.dark, "logo.dark", file) };
    } else fail(file + ': "logo" must be a path, { light, dark } or false');
    for (const p of [logo.light, logo.dark]) if (p && !fs.existsSync(path.join(root, p))) fail(file + ': logo file not found: ' + p);
  }
  if (cfg.logo === undefined) {
    if (fs.existsSync(path.join(root, "assets/logo.svg"))) {
      logo = { light: "assets/logo.svg", dark: fs.existsSync(path.join(root, "assets/logo-dark.svg")) ? "assets/logo-dark.svg" : null };
    }
  }
  return {
    file,
    version: cfg.version,
    docsDomain,
    name: cfg.name,
    repoUrl: cfg.repoUrl ? cfg.repoUrl.replace(/\/$/, "") : undefined,
    branch: cfg.branch,
    logo,
    docsDir: cfg.docsDir === undefined ? "docs" : relInside(cfg.docsDir, "docsDir", file),
    readme: cfg.readme === undefined ? "README.md" : relInside(cfg.readme, "readme", file),
    outDir: cfg.outDir === undefined ? "website/dist" : relInside(cfg.outDir, "outDir", file),
  };
}

// ---------------------------------------------------------------- git helpers
function git(root, args) {
  try { return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
}
function detectRepoUrl(root) {
  const remote = git(root, ["remote", "get-url", "origin"]);
  const m = remote.match(/github\.com[:/]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
  return m ? "https://github.com/" + m[1] + "/" + m[2] : "";
}
function detectBranch(root) {
  const head = git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  if (head) return head.replace(/^origin\//, "");
  return "main";
}
function lastUpdated(root, rel) {
  const iso = git(root, ["log", "-1", "--format=%cI", "--", rel]);
  if (iso) return iso.slice(0, 10);
  try { return fs.statSync(path.join(root, rel)).mtime.toISOString().slice(0, 10); } catch { return ""; }
}

// ---------------------------------------------------------------- markdown
export function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
export function slugify(text) {
  return String(text).toLowerCase().replace(/<[^>]+>/g, "").replace(/[`*_~]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-") || "section";
}
function stripFrontmatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { body: src, meta: {} };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, "");
  }
  return { body: src.slice(m[0].length), meta };
}

// ctx: { resolveLink(href, text) -> {href, cls, text} , resolveWiki(target, label) }
function inline(src, ctx) {
  const codes = [];
  let s = String(src).replace(/`([^`]+)`/g, (_, c) => { codes.push("<code>" + escapeHtml(c) + "</code>"); return "\u0000" + (codes.length - 1) + "\u0000"; });
  s = escapeHtml(s);
  // images
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, alt, src2) => '<img src="' + escapeHtml(ctx.resolveAsset(src2)) + '" alt="' + alt + '">');
  // wikilinks [[Target#Heading|Label]]
  s = s.replace(/(!?)\[\[([^\]|]+?)(?:\|([^\]]+?))?\]\]/g, (_, bang, target, label) => {
    if (bang) return "";
    const r = ctx.resolveWiki(target.trim(), label ? label.trim() : null);
    return '<a href="' + escapeHtml(r.href) + '"' + (r.cls ? ' class="' + r.cls + '"' : "") + ">" + inlineNoLinks(r.text) + "</a>";
  });
  // links
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_, text, href) => {
    const r = ctx.resolveLink(href);
    return '<a href="' + escapeHtml(r.href) + '"' + (r.cls ? ' class="' + r.cls + '"' : "") + (r.external ? ' rel="noopener"' : "") + ">" + inlineNoLinks(text) + "</a>";
  });
  s = inlineNoLinks(s);
  s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
  return s;
}
function inlineNoLinks(s) {
  return s
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<strong>$1</strong>")
    .replace(/(^|[^\w*])\*([^*\s][^*]*?)\*(?![\w*])/g, "$1<em>$2</em>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/&lt;br\s*\/?&gt;/g, "<br>");
}

function splitRow(line) {
  let l = line.trim();
  if (l.startsWith("|")) l = l.slice(1);
  if (l.endsWith("|") && !l.endsWith("\\|")) l = l.slice(0, -1);
  const cells = [];
  let cur = "";
  let inCode = false;
  for (let i = 0; i < l.length; i++) {
    const ch = l[i];
    if (ch === "\\" && l[i + 1] === "|") { cur += "|"; i++; continue; }
    if (ch === "`") inCode = !inCode;
    if (ch === "|" && !inCode) { cells.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

export function renderMarkdown(src, ctx) {
  const { body, meta } = stripFrontmatter(src.replace(/\r\n/g, "\n"));
  const lines = body.split("\n");
  const out = [];
  const headings = [];
  const ids = new Map();
  let i = 0;
  const text = [];
  const uniq = (id) => { const n = ids.get(id) || 0; ids.set(id, n + 1); return n ? id + "-" + n : id; };

  function listBlock(start) {
    // returns [html, nextIndex]
    const items = [];
    let j = start;
    const first = lines[j].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    const baseIndent = first[1].length;
    const ordered = /\d/.test(first[2]);
    while (j < lines.length) {
      const m = lines[j].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
      if (m && m[1].length <= baseIndent + 1 && /\d/.test(m[2]) === ordered) {
        items.push({ text: m[3], children: [] });
        j++;
        continue;
      }
      if (items.length && /^\s+\S/.test(lines[j])) {
        const ind = lines[j].match(/^\s*/)[0].length;
        if (ind > baseIndent) {
          const nested = lines[j].match(/^(\s*)([-*+]|\d+[.)])\s+/);
          if (nested) {
            const [html, next] = listBlock(j);
            items[items.length - 1].children.push(html);
            j = next;
          } else {
            items[items.length - 1].text += " " + lines[j].trim();
            j++;
          }
          continue;
        }
      }
      if (items.length && lines[j].trim() === "" && j + 1 < lines.length && /^\s+([-*+]|\d+[.)])\s+/.test(lines[j + 1])) { j++; continue; }
      break;
    }
    const tag = ordered ? "ol" : "ul";
    const html = "<" + tag + ">" + items.map((it) => {
      let t = it.text;
      let box = "";
      const task = t.match(/^\[( |x|X)\]\s+(.*)$/);
      if (task) { box = '<input type="checkbox" disabled' + (task[1] === " " ? "" : " checked") + "> "; t = task[2]; }
      return "<li>" + box + inline(t, ctx) + it.children.join("") + "</li>";
    }).join("") + "</" + tag + ">";
    return [html, j];
  }

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      const lang = fence[2] || "";
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) { buf.push(lines[i]); i++; }
      i++;
      const cls = lang.toLowerCase() === "mermaid" ? " code--mermaid" : "";
      out.push('<div class="code' + cls + '">' + (lang ? '<span class="code__lang">' + escapeHtml(lang) + "</span>" : "") + '<pre><code' + (lang ? ' class="language-' + escapeHtml(lang) + '"' : "") + ">" + escapeHtml(buf.join("\n")) + "</code></pre></div>");
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      const level = h[1].length;
      const html = inline(h[2], ctx);
      const id = uniq(slugify(h[2]));
      headings.push({ level, id, text: h[2].replace(/[`*]/g, "").replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") });
      out.push("<h" + level + ' id="' + id + '">' + html + '<a class="heading-anchor" href="#' + id + '" aria-label="Link to this section">#</a></h' + level + ">");
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("<hr>"); i++; continue; }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { rows.push(splitRow(lines[i])); i++; }
      let t = '<div class="table-wrap"><table><thead><tr>' + head.map((c) => "<th>" + inline(c, ctx) + "</th>").join("") + "</tr></thead><tbody>";
      for (const r of rows) t += "<tr>" + head.map((_, k) => "<td>" + inline(r[k] || "", ctx) + "</td>").join("") + "</tr>";
      out.push(t + "</tbody></table></div>");
      for (const r of rows) text.push(r.join(" "));
      text.push(head.join(" "));
      continue;
    }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, "")); i++; }
      const callout = buf[0].match(/^\[!([\w-]+)\][+-]?\s*(.*)$/);
      const inner = renderMarkdown(buf.slice(callout ? 1 : 0).join("\n"), ctx);
      if (callout) {
        const kind = callout[1].toLowerCase();
        const title = callout[2].trim() || kind.charAt(0).toUpperCase() + kind.slice(1);
        out.push('<div class="callout callout--' + escapeHtml(kind) + '"><p class="callout__title">' + inline(title, ctx) + "</p>" + inner.html + "</div>");
      } else {
        out.push("<blockquote>" + inner.html + "</blockquote>");
      }
      text.push(inner.text);
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const [html, next] = listBlock(i);
      out.push(html);
      i = next;
      continue;
    }
    if (/^\s*<\/?(h1|p|div|picture|img|details|summary|br|a)\b/i.test(line)) {
      // pass through a small set of raw HTML blocks (e.g. README logo headings), sanitized loosely
      const buf = [];
      while (i < lines.length && lines[i].trim() !== "") { buf.push(lines[i]); i++; }
      let raw = buf.join("\n").replace(/<script[\s\S]*?<\/script>/gi, "");
      const h1 = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
      if (h1) {
        const label = h1[1].replace(/<[^>]+>/g, "").trim();
        const id = uniq(slugify(label));
        headings.push({ level: 1, id, text: label });
        raw = '<h1 id="' + id + '">' + escapeHtml(label) + "</h1>";
      } else {
        raw = "<p>" + inline(raw.replace(/<[^>]+>/g, ""), ctx) + "</p>";
      }
      out.push(raw);
      continue;
    }
    const buf = [];
    while (i < lines.length && lines[i].trim() !== "" && !/^\s*(```|~~~|#{1,6}\s|>|\||([-*+]|\d+[.)])\s)/.test(lines[i])) { buf.push(lines[i].trim()); i++; }
    if (buf.length === 0) { buf.push(lines[i].trim()); i++; }
    const para = buf.join(" ");
    text.push(para.replace(/[`*_]/g, "").replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, a, b) => b || a).replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"));
    out.push("<p>" + inline(para, ctx) + "</p>");
  }
  return { html: out.join("\n"), headings, meta, text: text.join(" ") };
}

// ---------------------------------------------------------------- site model
function walk(dir, base = dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (ent.name.startsWith(".")) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, base, acc);
    else if (/\.md$/i.test(ent.name)) acc.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return acc;
}

function noteUrl(rel) {
  // docs/Overview.md -> overview.html ; docs/review/x.md -> review/x.html
  const noExt = rel.replace(/\.md$/i, "");
  const parts = noExt.split("/");
  parts[parts.length - 1] = parts[parts.length - 1].toLowerCase();
  return parts.join("/") + ".html";
}

function titleFromBody(body, fallback) {
  const { body: b, meta } = stripFrontmatter(body);
  const h = b.match(/^#\s+(.+)$/m);
  if (h) return h[1].replace(/[`*]/g, "").trim();
  if (meta.title) return meta.title;
  return fallback;
}

function relHref(fromUrl, toUrl) {
  const fromDir = path.posix.dirname(fromUrl);
  let r = path.posix.relative(fromDir === "." ? "" : fromDir, toUrl);
  return r || path.posix.basename(toUrl);
}
function depthPrefix(url) {
  const d = url.split("/").length - 1;
  return d === 0 ? "" : "../".repeat(d);
}

export function build(root, opts = {}) {
  root = path.resolve(root);
  const cfg = loadConfig(root);
  const warnings = [];
  const repoUrl = cfg.repoUrl || detectRepoUrl(root);
  const repoName = (cfg.name || (repoUrl ? repoUrl.split("/").pop() : path.basename(root))).toLowerCase();
  const branch = cfg.branch || detectBranch(root);
  const docsAbs = path.join(root, cfg.docsDir);

  const pages = [];
  const readmeAbs = path.join(root, cfg.readme);
  if (fs.existsSync(readmeAbs)) {
    pages.push({ kind: "readme", src: cfg.readme, url: "index.html", title: "readme", group: "overview" });
  } else warnings.push("README not found: " + cfg.readme);
  const notes = walk(docsAbs);
  for (const rel of notes) {
    const src = cfg.docsDir + "/" + rel;
    const raw = fs.readFileSync(path.join(docsAbs, rel), "utf8");
    const base = path.posix.basename(rel, ".md");
    pages.push({ kind: "note", src, rel, url: noteUrl(rel), title: titleFromBody(raw, base), base, group: path.posix.dirname(rel) });
  }
  if (notes.length === 0) warnings.push("No markdown notes in " + cfg.docsDir + "/");

  // lookup maps
  const byPath = new Map();
  const byBase = new Map();
  for (const p of pages) {
    byPath.set(p.src.toLowerCase(), p);
    if (p.kind === "note") {
      const key = p.rel.replace(/\.md$/i, "").toLowerCase();
      if (!byBase.has(key)) byBase.set(key, p);
      const b = p.base.toLowerCase();
      if (!byBase.has(b)) byBase.set(b, p);
    }
  }
  const sourceUrl = (rel, kind = "blob") => repoUrl ? repoUrl + "/" + kind + "/" + branch + "/" + rel.split("/").map(encodeURIComponent).join("/") : "";

  // sidebar order: follow docs/Home.md link order when present, then the rest alphabetically
  const home = pages.find((p) => p.kind === "note" && p.rel.toLowerCase() === "home.md");
  const ordered = [];
  const seen = new Set();
  const topNotes = pages.filter((p) => p.kind === "note" && p.group === ".");
  if (home) { ordered.push(home); seen.add(home); }
  if (home) {
    const raw = fs.readFileSync(path.join(root, home.src), "utf8");
    for (const m of raw.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
      const p = byBase.get(m[1].trim().replace(/\.md$/i, "").toLowerCase());
      if (p && p.kind === "note" && p.group === "." && !seen.has(p)) { ordered.push(p); seen.add(p); }
    }
  }
  for (const p of topNotes) if (!seen.has(p)) { ordered.push(p); seen.add(p); }
  const nested = pages.filter((p) => p.kind === "note" && p.group !== ".");
  const readmePage = pages.find((p) => p.kind === "readme");

  function navLabel(p) {
    if (p.kind === "readme") return "readme";
    return p.base.toLowerCase();
  }

  function sidebar(current) {
    const item = (p) => '<li><a class="nav-item" href="' + escapeHtml(relHref(current.url, p.url)) + '"' + (p === current ? ' aria-current="page"' : "") + ">" + escapeHtml(navLabel(p)) + "</a></li>";
    let html = '<nav class="sidebar" id="sidebar" aria-label="Documentation">';
    if (readmePage) html += '<div class="nav-group"><p class="nav-group__title">overview</p><ul class="nav-list">' + item(readmePage) + "</ul></div>";
    html += '<div class="nav-group"><p class="nav-group__title">' + escapeHtml(cfg.docsDir.toLowerCase()) + "</p><ul class=\"nav-list\">" + ordered.map(item).join("");
    const folders = new Map();
    for (const p of nested) { if (!folders.has(p.group)) folders.set(p.group, []); folders.get(p.group).push(p); }
    for (const [folder, list] of folders) html += '<li><div class="nav-folder">' + escapeHtml(folder.toLowerCase()) + '/</div><ul class="nav-list">' + list.map(item).join("") + "</ul></li>";
    html += "</ul></div></nav>";
    return html;
  }

  const logoHtml = (() => {
    if (!cfg.logo) return "";
    const dark = cfg.logo.dark;
    return '<img class="brand__logo brand__logo--light' + (dark ? " has-dark" : "") + '" src="__BASE__assets/' + escapeHtml(path.posix.basename(cfg.logo.light)) + '" alt="" width="20" height="20">' +
      (dark ? '<img class="brand__logo brand__logo--dark" src="__BASE__assets/' + escapeHtml(path.posix.basename(cfg.logo.dark)) + '" alt="" width="20" height="20">' : "");
  })();

  const host = repoName + "." + cfg.docsDomain;
  const outAbs = path.join(root, cfg.outDir);
  fs.rmSync(outAbs, { recursive: true, force: true });
  fs.mkdirSync(path.join(outAbs, "assets"), { recursive: true });
  fs.copyFileSync(path.join(HERE, "assets/docs.css"), path.join(outAbs, "assets/docs.css"));
  fs.copyFileSync(path.join(HERE, "assets/docs.js"), path.join(outAbs, "assets/docs.js"));
  if (cfg.logo) {
    fs.copyFileSync(path.join(root, cfg.logo.light), path.join(outAbs, "assets", path.posix.basename(cfg.logo.light)));
    if (cfg.logo.dark) fs.copyFileSync(path.join(root, cfg.logo.dark), path.join(outAbs, "assets", path.posix.basename(cfg.logo.dark)));
  }
  fs.writeFileSync(path.join(outAbs, ".nojekyll"), "");

  const searchIndex = [];
  const sequence = [...(readmePage ? [readmePage] : []), ...ordered, ...nested];

  for (const page of pages) {
    const raw = fs.readFileSync(path.join(root, page.src), "utf8");
    const pageDir = path.posix.dirname(page.src);
    const base = depthPrefix(page.url);
    const ctx = {
      resolveAsset(src) {
        if (/^(https?:|data:)/i.test(src)) return src;
        const abs = path.resolve(root, pageDir, src);
        const rel = path.relative(root, abs).split(path.sep).join("/");
        if (fs.existsSync(abs) && /\.(png|jpe?g|gif|svg|webp)$/i.test(rel)) {
          const dest = "assets/media/" + rel.replace(/\//g, "__");
          fs.mkdirSync(path.join(outAbs, "assets/media"), { recursive: true });
          fs.copyFileSync(abs, path.join(outAbs, dest));
          return base + dest;
        }
        return src;
      },
      resolveLink(href) {
        if (/^(https?:|mailto:)/i.test(href)) return { href, external: true };
        if (href.startsWith("#")) return { href };
        const [p, hash] = href.split("#");
        const abs = path.posix.normalize(path.posix.join(pageDir, decodeURIComponent(p)));
        const target = byPath.get(abs.toLowerCase());
        if (target) return { href: relHref(page.url, target.url) + (hash ? "#" + slugify(decodeURIComponent(hash)) : "") };
        if (repoUrl) {
          const isDir = fs.existsSync(path.join(root, abs)) && fs.statSync(path.join(root, abs)).isDirectory();
          return { href: sourceUrl(abs, isDir ? "tree" : "blob") + (hash ? "#" + hash : ""), cls: "source-link", external: true };
        }
        warnings.push(page.src + ": unresolved link " + href);
        return { href: "#", cls: "unresolved" };
      },
      resolveWiki(target, label) {
        const [t, hash] = target.split("#");
        const clean = t.replace(/\.md$/i, "").trim();
        let p = null;
        if (!clean) p = page;
        else p = byBase.get(clean.toLowerCase()) || byBase.get(path.posix.basename(clean).toLowerCase()) || null;
        const text = label || (hash && !clean ? hash : path.posix.basename(clean || page.base));
        if (p) return { href: (p === page && !clean ? "" : relHref(page.url, p.url)) + (hash ? "#" + slugify(hash) : ""), text };
        // try a file elsewhere in the repo (e.g. cargo-target-slim/README)
        if (repoUrl) {
          const candidates = [clean + ".md", clean, cfg.docsDir + "/" + clean + ".md"];
          for (const c of candidates) {
            const hits = [];
            const find = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith(".") || e.name === "node_modules") continue; const fp = path.join(dir, e.name); if (e.isDirectory()) find(fp); else if (path.relative(root, fp).split(path.sep).join("/").toLowerCase().endsWith(c.toLowerCase())) hits.push(path.relative(root, fp).split(path.sep).join("/")); } };
            find(root);
            if (hits.length) return { href: sourceUrl(hits[0]), text, cls: "source-link" };
          }
          warnings.push(page.src + ": unresolved wikilink [[" + target + "]]");
          return { href: repoUrl, text, cls: "unresolved" };
        }
        warnings.push(page.src + ": unresolved wikilink [[" + target + "]]");
        return { href: "#", text, cls: "unresolved" };
      },
    };
    const rendered = renderMarkdown(raw, ctx);
    const toc = rendered.headings.filter((h) => h.level === 2 || h.level === 3);
    const tocHtml = toc.length ? '<ul>' + toc.map((h) => '<li class="lvl-' + h.level + '"><a href="#' + h.id + '">' + escapeHtml(h.text) + "</a></li>").join("") + "</ul>" : "";
    const crumbs = ['<a href="' + escapeHtml(relHref(page.url, "index.html")) + '">' + escapeHtml(repoName) + "</a>"];
    if (page.kind === "readme") crumbs.push('<span aria-current="page">readme</span>');
    else {
      if (page.group !== ".") crumbs.push("<span>" + escapeHtml(cfg.docsDir + "/" + page.group) + "</span>");
      else crumbs.push("<span>" + escapeHtml(cfg.docsDir) + "</span>");
      crumbs.push('<span aria-current="page">' + escapeHtml(page.base.toLowerCase()) + "</span>");
    }
    const idx = sequence.indexOf(page);
    const prev = idx > 0 ? sequence[idx - 1] : null;
    const next = idx >= 0 && idx < sequence.length - 1 ? sequence[idx + 1] : null;
    const pager = (prev || next) ? '<nav class="pager" aria-label="Previous and next">' +
      (prev ? '<a class="prev" href="' + escapeHtml(relHref(page.url, prev.url)) + '"><small>previous</small>' + escapeHtml(navLabel(prev)) + "</a>" : "") +
      (next ? '<a class="next" href="' + escapeHtml(relHref(page.url, next.url)) + '"><small>next</small>' + escapeHtml(navLabel(next)) + "</a>" : "") + "</nav>" : "";
    const updated = lastUpdated(root, page.src);
    const edit = repoUrl ? '<a href="' + escapeHtml(sourceUrl(page.src, "edit")) + '">edit on github</a>' : "";
    const title = page.kind === "readme" ? repoName : page.title;
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="${TEMPLATE_NAME} ${TEMPLATE_VERSION}">
<title>${escapeHtml(page.kind === "readme" ? repoName : page.base.toLowerCase() + " · " + repoName)}</title>
<link rel="canonical" href="https://${escapeHtml(host)}/${page.url === "index.html" ? "" : escapeHtml(page.url)}">
<link rel="stylesheet" href="${base}assets/docs.css">
<script>(function(){try{var t=new URLSearchParams(location.search).get("theme")||localStorage.getItem("pyrlyn-docs-theme");if(t==="dark")document.documentElement.setAttribute("data-theme","dark");}catch(e){}})();</script>
</head>
<body>
<a class="skip" href="#content">skip to content</a>
<header class="site-header">
  <button class="icon-btn nav-toggle" type="button" data-nav-toggle aria-controls="sidebar" aria-expanded="false" aria-label="Toggle navigation"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M2 4h12M2 8h12M2 12h12"/></svg></button>
  <a class="brand" href="${escapeHtml(relHref(page.url, "index.html"))}">${logoHtml.replace(/__BASE__/g, base)}<span>${escapeHtml(repoName)}</span></a>
  <span class="badge">internal · technical</span>
  <div class="header-spacer"></div>
  <div class="search" role="search">
    <label class="visually-hidden" for="search">Search documentation</label>
    <input id="search" type="search" placeholder="search" autocomplete="off" data-search data-base="${base}">
    <kbd aria-hidden="true">/</kbd>
    <div class="search-results" data-search-results role="listbox" hidden></div>
  </div>
  ${repoUrl ? '<a class="header-link" href="' + escapeHtml(repoUrl) + '" rel="noopener"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg><span>github</span></a>' : ""}
  <button class="icon-btn" type="button" data-theme-toggle aria-pressed="false" aria-label="Toggle dark mode"><svg class="i-moon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z"/></svg><svg class="i-sun" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1"/></svg></button>
</header>
<div class="layout">
${sidebar(page)}
<main class="main" id="content">
  <div class="article">
    <nav class="breadcrumbs" aria-label="Breadcrumb">${crumbs.join('<span aria-hidden="true">/</span>')}</nav>
    ${tocHtml ? '<details class="toc-mobile"><summary>on this page</summary>' + tocHtml + "</details>" : ""}
    <article class="prose">
${rendered.html}
    </article>
    ${pager}
    <footer class="page-footer"><span>${updated ? "last updated " + escapeHtml(updated) : ""}</span><span>${edit}${edit ? " · " : ""}<a href="${escapeHtml(sourceUrl(page.src))}">view source</a></span></footer>
  </div>
</main>
${tocHtml ? '<aside class="toc" aria-label="On this page"><p class="toc__title">on this page</p>' + tocHtml + "</aside>" : '<div class="toc" aria-hidden="true"></div>'}
</div>
<footer class="site-footer"><span>${escapeHtml(host)}</span><span>${escapeHtml(TEMPLATE_NAME)} ${TEMPLATE_VERSION}</span></footer>
<script src="${base}assets/docs.js" defer></script>
</body>
</html>
`;
    const dest = path.join(outAbs, page.url);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, html);
    searchIndex.push({ title: page.kind === "readme" ? repoName + " · readme" : page.base.toLowerCase(), path: page.src, url: page.url, text: (title + " " + rendered.text).slice(0, 4000) });
  }
  fs.writeFileSync(path.join(outAbs, "search-index.json"), JSON.stringify(searchIndex));
  for (const w of warnings) console.warn("warning: " + w);
  console.log(TEMPLATE_NAME + " " + TEMPLATE_VERSION + ": wrote " + pages.length + " pages to " + cfg.outDir + "/ (" + host + ")");
  return { pages: pages.length, warnings, outDir: outAbs, host };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = process.env.PYRLYN_DOCS_ROOT || process.argv[2] || process.cwd();
  try { build(root); } catch (e) { console.error("error: " + (e && e.message ? e.message : e)); process.exit(1); }
}
