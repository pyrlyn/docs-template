<h1><picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg"><img src="assets/logo.svg" width="32" height="32" align="absmiddle" alt=""></picture> pyrlyn/docs-template</h1>

Shared documentation template for technical pyrlyn repositories that are not standalone products, such as `ci`, `tools`, `landing`, `brand` or `packages`. It reads the root `README.md` and the Obsidian vault in `docs/` and writes a plain, docs-first site to `website/dist/`. It uses Node.js built-ins only.

It is separate from [`pyrlyn/site-generator`](https://github.com/pyrlyn/site-generator), which builds the product websites. The technical docs template has no hero, marketing sections, cards or pricing: a light, quiet layout with a left navigation tree, an "on this page" table of contents, breadcrumbs, search, and a small `internal · technical` badge next to the repository name. A dark mode is available from the header toggle.

The current release is `v0.1.0`.

## Domain

Technical docs do not link back to pyrlyn.dev as their home. They belong to a separate technical domain, which has not been chosen yet. Until then the host is written as `<repo>.{{docs_domain}}` in the canonical URL and the footer. Set `docsDomain` in the config once the domain is known:

```json
{
  "generator": "pyrlyn/docs-template",
  "version": "v0.1.0",
  "docsDomain": "example.dev"
}
```

## Connect a repository

Add these files to the project:

- `website/site.json` pins the template (schema: [`site.schema.json`](./site.schema.json)). `docs/site.json` is also accepted when there is no `website/site.json`.

```json
{
  "$schema": "https://raw.githubusercontent.com/pyrlyn/docs-template/v0.1.0/site.schema.json",
  "generator": "pyrlyn/docs-template",
  "version": "v0.1.0"
}
```

- `website/build.mjs` is a small shim copied from [`shim-build.mjs`](./shim-build.mjs). It reads the pin, downloads the tag archive into `website/.template/<version>/` when needed, and builds the site.
- A CI workflow that builds the site and checks links, for example `.github/workflows/docs.yml`:

```yaml
name: Docs

on:
  pull_request:
    paths:
      - "website/**"
      - "docs/**"
      - "README.md"
      - "assets/**"
      - ".github/workflows/docs.yml"
  workflow_dispatch:

permissions:
  contents: read

jobs:
  docs:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: "22"
      - name: Read the pinned template version
        id: pin
        run: |
          version=$(node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync(fs.existsSync("website/site.json")?"website/site.json":"docs/site.json","utf8"));process.stdout.write(String(p.version||""))')
          echo "version=$version" >> "$GITHUB_OUTPUT"
      - name: Check out pyrlyn/docs-template
        uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          repository: pyrlyn/docs-template
          ref: ${{ steps.pin.outputs.version }}
          path: .docs-template
          persist-credentials: false
      - name: Build the documentation site
        env:
          PYRLYN_DOCS_TEMPLATE: ${{ github.workspace }}/.docs-template
        run: node website/build.mjs
      - name: Check generated pages and local links
        run: node .docs-template/scripts/check-site.mjs website/dist
```

The workflow only builds and checks. It does not deploy anything.

## Pages

- `index.html` is the root `README.md`.
- Every note in `docs/` becomes a page: `docs/Overview.md` becomes `overview.html`, and `docs/review/notes.md` becomes `review/notes.html`.
- The sidebar lists `readme`, then the notes in the order they are linked from `docs/Home.md`, then any remaining notes. Notes in subfolders are nested under their folder name.
- Obsidian wikilinks (`[[Overview]]`, `[[Architecture#Billing skip]]`, `[[consuming|Consuming]]`) and relative links between notes are rewritten to the generated pages. Links to other repository files point to the file on GitHub. Unresolved links are reported as warnings and never fail the build.
- Obsidian callouts (`> [!note]`), tables, fenced code blocks, task lists and YAML frontmatter are supported. Mermaid blocks are shown as code.
- Each page ends with "last updated" (the last commit that touched the source file), "edit on github" and "view source", plus previous/next links.

## Logo

The repository logo is read from the standard path, the same convention as `pyrlyn/site-generator`:

- `assets/logo.svg`: default / light-mode logo
- `assets/logo-dark.svg`: optional dark-mode variant

When present, it is shown small, to the left of the repository name in the header. When it is absent, nothing is shown: no placeholder and no error. `logo` in the config can point to another path, or `false` hides the logo.

## Configuration

| Key | Default | Meaning |
| --- | --- | --- |
| `generator` | `pyrlyn/docs-template` | Must name this repository when present. |
| `version` | required | Exact release tag, for example `v0.1.0`. |
| `docsDomain` | `{{docs_domain}}` | Technical docs domain; the host is `<repo>.<docsDomain>`. |
| `name` | repository name | Lowercase project name shown in the header. |
| `repoUrl` | `origin` remote | GitHub URL for edit and source links. |
| `branch` | remote default branch | Branch used in edit and source links. |
| `logo` | auto-detect | Path, `{ "light": ..., "dark": ... }`, or `false`. |
| `docsDir` | `docs` | Folder with the notes. |
| `readme` | `README.md` | File rendered as the index page. |
| `outDir` | `website/dist` | Output folder. |

Unknown keys and invalid values fail the build with a clear message.

## Build locally

From the project root, with Node.js 20 or newer:

```bash
node website/build.mjs
python3 -m http.server -d website/dist 4321
```

The first build downloads `pyrlyn/docs-template` at the pinned tag. Later builds reuse `website/.template/<version>/`. To use an existing checkout instead:

```bash
PYRLYN_DOCS_TEMPLATE=/path/to/docs-template node website/build.mjs
```

Or run the generator directly against a project:

```bash
node /path/to/docs-template/build.mjs /path/to/project
node /path/to/docs-template/scripts/check-site.mjs /path/to/project/website/dist
```

Add `?theme=dark` to a page URL to open it in dark mode.

## Update the pinned version

Change `version` in `website/site.json` to the new exact tag, for example `v0.2.0`. Do not pin `main`. Rebuild and commit the version bump.

## Tests

```bash
node --test
```
