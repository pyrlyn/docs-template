#!/usr/bin/env node
// Checks a generated documentation site: index page, local links, assets, and no links to pyrlyn.dev as home.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || "website/dist");
const errors = [];
const warnings = [];

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

if (!fs.existsSync(root)) {
  console.error("missing output directory " + root);
  process.exit(1);
}
if (!fs.existsSync(path.join(root, "index.html"))) errors.push("missing index.html");
for (const asset of ["assets/docs.css", "assets/docs.js", "search-index.json"]) {
  if (!fs.existsSync(path.join(root, asset))) errors.push("missing " + asset);
}

const htmlFiles = walk(root).filter((f) => f.endsWith(".html"));
const attr = /(?:href|src)="([^"]+)"/g;
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  const rel = path.relative(root, file);
  const dir = path.dirname(file);
  if (/pyrlyn\.dev/.test(html)) errors.push(rel + " links to pyrlyn.dev; technical docs live on the separate docs domain");
  if (!html.includes('class="badge">internal · technical<')) errors.push(rel + " is missing the internal · technical badge");
  for (const match of html.matchAll(attr)) {
    const raw = match[1];
    if (!raw || raw.startsWith("#") || /^(https?:|mailto:|data:)/.test(raw)) continue;
    const clean = decodeURIComponent(raw.split("#")[0].split("?")[0]);
    if (!clean) continue;
    const target = path.resolve(dir, clean);
    if (!target.startsWith(root)) { warnings.push(rel + " links outside the site: " + raw); continue; }
    if (!fs.existsSync(target)) errors.push(rel + " missing " + raw);
    const hash = raw.includes("#") ? decodeURIComponent(raw.split("#")[1]) : "";
    if (hash && fs.existsSync(target) && target.endsWith(".html")) {
      const targetHtml = fs.readFileSync(target, "utf8");
      if (!targetHtml.includes('id="' + hash + '"')) warnings.push(rel + " missing anchor " + raw);
    }
  }
  for (const match of html.matchAll(/href="#([^"]+)"/g)) {
    if (!html.includes('id="' + decodeURIComponent(match[1]) + '"')) warnings.push(rel + " missing anchor #" + match[1]);
  }
}

if (warnings.length) console.log(warnings.slice(0, 40).join("\n") + "\n" + warnings.length + " warning(s)");
if (errors.length) {
  console.error(errors.slice(0, 40).join("\n"));
  console.error(errors.length + " problem(s)");
  process.exit(1);
}
console.log("Checked " + htmlFiles.length + " HTML files in " + root);
