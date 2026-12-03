# DonWells Cue scripts

Cross-platform helper scripts used by the monorepo `package.json` and by CI. Every script here is invoked from the **repository root**, not from this directory — paths inside the scripts are resolved relative to the repo root.

Node scripts use CommonJS (`require`) and target Node 20 LTS. Python scripts target Python 3 and reconfigure stdout to UTF-8 so they work on Windows.

---

## Build pipeline (Node)

These are the scripts wired into `npm run …` commands at the root. They are the supported entry points; CI calls them directly.

| Script | Invoked by | What it does |
|--------|-----------|--------------|
| [`build-all.js`](build-all.js)               | `npm run build`              | Unified release build: builds the C++ server, runs `nuxt generate` + `electron-builder`, and copies the installer artefacts (`.exe`, `.dmg`, `.zip`, `.AppImage`, `.deb`, `.rpm`) into `/build/` at the repo root. |
| [`build-clean.js`](build-clean.js)           | `npm run build:clean`        | Wipes build outputs, then delegates to `build-all.js`. Deliberately **preserves** `server/build/vcpkg_installed/` so the (slow) compiled C++ dependencies are not re-downloaded. |
| [`build-server.js`](build-server.js)         | `npm run server:build` / CI  | Configures (idempotently) and builds the C++ server using the appropriate CMake preset (`vs2022` on Windows, `default` elsewhere). On macOS, `DWCUE_MAC_ARCH=arm64|x64` selects the matching native server and vcpkg triplet. |
| [`build-server-app-mac.js`](build-server-app-mac.js) | Manual (macOS only) | Wraps `dwcue-server` as the standalone **DonWells Cue Server** development helper app. Release DMGs use the server embedded in DonWells Cue so every executable is covered by the release packaging/signing flow. Public website releases require Developer ID signing and the workflow's notarization/package checks; ad-hoc development builds are not a substitute. |
| [`ensure-server.js`](ensure-server.js)       | `npm run dev` | Pre-flight check before launching the desktop client. If the server binary is already built, this is a no-op; otherwise it triggers configure + build. Electron then owns its managed backend lifecycle. `npm run dev:client` skips this pre-flight check. |
| [`run-server.js`](run-server.js)             | `npm run server:run`          | Explicit server-only launcher. Locates the compiled `dwcue-server[.exe]` in single- or multi-config CMake output, then execs it with forwarded stdio and CLI arguments. |

Use `npm run dev` for the normal desktop loop with server-build pre-flight, or `npm run dev:client` when the backend is already built. Start `npm run server:run` separately only for server-only work or a renderer-only `npm run dev:nuxt --workspace=client` session; do not put a foreground server beside Electron's managed backend.

### Versioning

| Script | Invoked by | What it does |
|--------|-----------|--------------|
| [`version.js`](version.js) | `npm run version -- 2.8.4` (set) or `npm run bump -- patch|minor|major` (bump) | Updates `package.json`, `client/package.json`, `server/vcpkg.json` (`version-string`), and the About/Welcome UI version fallbacks. It does **not** update `package-lock.json`; synchronize its root and workspace version records separately without upgrading dependencies. The standalone website has separate build/runtime version metadata. |

Version changes, pushes and PR merges do **not** start the [release workflow](../.github/workflows/build-release.yml). It runs only by manual dispatch. `publish_release=false` builds artifacts without publishing; public publication requires an explicit `publish_release=true` dispatch. The matrix builds Windows x64, macOS arm64/Intel x64 and Linux x64. To publish the website in the same run, supply its exact `website_commit`; the app version, release tag, site version and installer URLs must agree. A website-only update uses the separate manual [Publish Website workflow](../.github/workflows/publish-website.yml) with an exact site commit and already published release tag. Do not infer deployment from a green build.

### Recovery verification

Run `npm run repo:check` to establish checkout identity before repository work. `npm run test:repo-safety` checks the safeguards in isolated fixtures. `npm run test:recovery -- --build-dir .scratch/recovery-2.8.4/engine` runs the JavaScript/contract checks and device-free native recovery fixtures using a project-local CMake build directory. It does not certify physical displays, audio devices, Windows file locks or installed packages. Run `npm run typecheck --workspace=client` and `npm run build:client` for the client checks; use the release workflow for the native platform/package matrix. Preserve the recovery fixtures' device-free boundary: they must not start the audio engine or replace a live full document.

### Show-document maintenance

The [`repair-generated-auto-gain.js`](repair-generated-auto-gain.js) helper repairs the generated auto-gain defaults in canonical `.dwcue` documents. Run it on a copy and inspect the resulting show before live use. A `.liveplay` document is an immutable legacy input, not an alternate save extension; import it into a fresh `.dwcue` destination before running maintenance. `.dwcuepack` and `.lpa` files are ZIP archives and are never direct document inputs; current native import requires exactly one root `.dwcue`, and legacy import exactly one root `.liveplay`.

## Operator manual PDF

The show-day guide lives in [`docs/operators-manual.md`](../docs/operators-manual.md), with the generated [`operators-manual.pdf`](../docs/operators-manual.pdf) beside it. The Markdown is the maintained source; update it and regenerate the PDF together after operator-visible changes.

Use Python 3.11 or newer in a virtual environment. Install the pinned rendering dependencies, then build from the repository root:

```sh
python3 -m pip install -r scripts/manual-requirements.txt
python3 scripts/generate-operators-manual.py
```

On Windows, use the virtual environment's Python or `py -3` in place of `python3`. The script resolves its default paths from its own location and also supports `--source PATH --output PATH`; it does not fetch network resources while rendering. It embeds ReportLab's bundled Vera fonts rather than depending on operating-system fonts. Unsupported presentation symbols use explicit readable equivalents (`→` becomes `->`); characters without a supported glyph or known safe equivalent fail the build rather than rendering empty boxes.

The source supports H1/H2/H3 headings, paragraphs, bold/italic/inline code, linked images with captions, lists/checklists, pipe tables, fenced code, blockquote safety notes, internal/external links, `<!-- pagebreak -->`, and six diagram directives: `signal-flow`, `recovery`, `gain-stages`, `duck-envelope`, `cue-lifecycle`, and `save-recovery`. Unknown directives, broken internal/local links, missing images, and malformed blocks fail the build without replacing the previous PDF. Landscape images fit within 105 mm height; portrait control panels may use up to 165 mm so their labels remain readable.

Screenshots and attributed equipment photographs live in [`docs/manual-assets/`](../docs/manual-assets/). [`captures.json`](../docs/manual-assets/captures.json) records the current source revision, capture conditions, dimensions and SHA-256 of every interface image, plus photo authors, licences and source links. Refresh screenshots whenever the pictured controls, layout or state presentation change. For a behavior-only repair, existing captures may remain when template/style/assets compatibility is verified and recorded; retain their actual source revisions, dates and hashes. Prefer a useful overview plus readable detail views, identify any added callouts or rearranged close-ups, and distinguish schematic charts from measured results. Photographs illustrate physical setup; they do not certify pictured hardware. Do not include user projects, credentials, or private paths in published illustrations.

After regeneration, inspect the cover, contents, diagrams, screenshots, tables, and checklist pages visually. Also check searchable text, actual font glyph coverage, embedded fonts, outline destinations, and every link annotation. Extractable Unicode can still render as an empty box when a font lacks its glyph; successful compilation or text extraction alone does not prove a readable manual. Source revision and package version are separate: a current-source manual must not imply that unshipped fixes exist in downloaded installers.

---

## Localisation helpers

| Script | What it does |
|--------|--------------|
| [`sync-locale-keys.js`](sync-locale-keys.js) | Walks every JSON file in `client/locales/` and copies any keys missing relative to `en.json` (the source of truth). Run after adding new strings to `en.json`. Idempotent. |

### The icon font

`python3 scripts/subset-icon-font.py` rebuilds the small icon font from the full Material Symbols font in `node_modules` (needs `fonttools` and `brotli`). Run it after using an icon the app has not used before.

### Adding strings to every language

Add the string to `client/locales/en.json`, run `sync-locale-keys.js` to copy it into the other languages as an English placeholder, then translate. The one-off Python scripts that once bulk-added keys were removed; they are in the git history if one is needed as a model.

---

## Conventions

- **Working directory**: every script resolves paths from `path.resolve(__dirname, '..')` and is safe to invoke from anywhere — never `cd` first.
- **Cross-platform**: avoid shell-specific syntax. Use `spawnSync({ shell: process.platform === 'win32' })` only when calling `npm`/`npx` on Windows.
- **Idempotent**: scripts should be safe to re-run. `ensure-server.js`, `build-server.js`, and `sync-locale-keys.js` all follow this.
- **Failure exits with non-zero**: any non-zero status from a child process should propagate up via `process.exit(res.status ?? 1)`.
- **Print, don't decorate**: stdio is forwarded to the user / CI log. Add a short `[script-name]` prefix on summary lines; don't add ANSI colour (CI logs choke on it).
