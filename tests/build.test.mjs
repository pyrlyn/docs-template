// node --test
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build, loadConfig, renderMarkdown } from "../build.mjs";

function repo(files, config = { generator: "pyrlyn/docs-template", version: "v0.1.0" }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docs-template-"));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  if (config) {
    fs.mkdirSync(path.join(dir, "website"), { recursive: true });
    fs.writeFileSync(path.join(dir, "website/site.json"), JSON.stringify(config));
  }
  return dir;
}
const base = {
  "README.md": "# pyrlyn/demo\n\nHello **world**. See [Home](docs/Home.md).\n",
  "docs/Home.md": "---\ntitle: demo\n---\n\n# demo\n\n## Start here\n\n- [[Overview]]: about.\n- [[review/Notes|notes]]\n",
  "docs/Overview.md": "# Overview\n\n## Details\n\n> [!note]\n> A note.\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```sh\necho hi\n```\n",
  "docs/review/Notes.md": "# Notes\n",
};
const read = (dir, rel) => fs.readFileSync(path.join(dir, "website/dist", rel), "utf8");

test("renders README and docs notes with docs layout", () => {
  const dir = repo(base);
  const result = build(dir);
  assert.equal(result.pages, 4);
  for (const p of ["index.html", "home.html", "overview.html", "review/notes.html"]) assert.ok(fs.existsSync(path.join(dir, "website/dist", p)), p);
  const html = read(dir, "overview.html");
  assert.match(html, /internal · technical/);
  assert.match(html, /class="callout callout--note"/);
  assert.match(html, /<div class="table-wrap"><table>/);
  assert.match(html, /<h2 id="details">/);
  assert.match(html, /On this page|on this page/);
  assert.match(read(dir, "index.html"), /href="home.html"/);
  assert.match(read(dir, "home.html"), /href="review\/notes.html"/);
  assert.match(read(dir, "review/notes.html"), /href="\.\.\/overview.html"/);
});

test("domain placeholder is configurable and never points home to pyrlyn.dev", () => {
  const dir = repo(base);
  build(dir);
  assert.ok(!read(dir, "index.html").includes("pyrlyn.dev"));
  assert.match(read(dir, "index.html"), /\{\{docs_domain\}\}/);
  const dir2 = repo(base, { generator: "pyrlyn/docs-template", version: "v0.1.0", docsDomain: "example.dev", name: "demo" });
  build(dir2);
  assert.match(read(dir2, "index.html"), /demo\.example\.dev/);
});

test("logo is shown only when assets/logo.svg exists", () => {
  const dir = repo(base);
  build(dir);
  assert.ok(!read(dir, "index.html").includes("brand__logo"));
  const dir2 = repo({ ...base, "assets/logo.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>", "assets/logo-dark.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>" });
  build(dir2);
  const html = read(dir2, "index.html");
  assert.match(html, /brand__logo--light has-dark/);
  assert.match(html, /brand__logo--dark/);
  assert.ok(fs.existsSync(path.join(dir2, "website/dist/assets/logo-dark.svg")));
  for (const [page, prefix] of [["index.html", ""], ["review/notes.html", "../"]]) {
    const content = read(dir2, page);
    for (const name of ["logo.svg", "logo-dark.svg"]) {
      const src = prefix + "assets/" + name;
      assert.ok(content.includes('src="' + src + '"'), page + " should reference " + src);
      assert.ok(fs.existsSync(path.resolve(dir2, "website/dist", path.dirname(page), src)));
    }
  }
});

test("config is validated strictly", () => {
  assert.throws(() => loadConfig(repo(base, { version: "main" })), /exact tag/);
  assert.throws(() => loadConfig(repo(base, { version: "v0.1.0", theme: "docs" })), /unknown key/);
  assert.throws(() => loadConfig(repo(base, { version: "v0.1.0", generator: "pyrlyn/site-generator" })), /generator/);
  assert.throws(() => loadConfig(repo(base, { version: "v0.1.0", docsDomain: "https://x.dev" })), /docsDomain/);
  assert.throws(() => loadConfig(repo(base, { version: "v0.1.0", logo: "../x.svg" })), /inside the repository/);
  assert.throws(() => loadConfig(repo(base, null)), /No config found/);
});

test("docs/site.json is accepted as an alternative config location", () => {
  const dir = repo(base, null);
  fs.writeFileSync(path.join(dir, "docs/site.json"), JSON.stringify({ version: "v0.1.0" }));
  assert.equal(loadConfig(dir).file, "docs/site.json");
});

test("links to repository source files do not fail the build", () => {
  const dir = repo({ ...base, "mise.toml": "", "docs/Build.md": "# Build\n\nSee [mise.toml](../mise.toml) and [missing](../nope.md).\n" });
  const result = build(dir);
  assert.equal(result.pages, 5);
  assert.match(read(dir, "build.html"), /mise\.toml/);
});

test("a repository without docs still renders the README", () => {
  const dir = repo({ "README.md": "# solo\n" });
  const result = build(dir);
  assert.equal(result.pages, 1);
});

test("markdown basics", () => {
  const ctx = { resolveAsset: (s) => s, resolveLink: (h) => ({ href: h }), resolveWiki: (t) => ({ href: t, text: t }) };
  const r = renderMarkdown("# Title\n\npara with `code` and [x](https://e.com)\n\n- a\n- b\n  - c\n", ctx);
  assert.match(r.html, /<h1 id="title">/);
  assert.match(r.html, /<code>code<\/code>/);
  assert.match(r.html, /<ul><li>a<\/li><li>b<ul><li>c<\/li><\/ul><\/li><\/ul>/);
});
