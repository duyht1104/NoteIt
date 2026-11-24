# Build "Klout Notes" — a personal notes + project-board web app (Go · Docker · note.klout.id)

You are building a small, private, single-user web app for me. Keep everything as simple as possible: fewest files, fewest dependencies, no frameworks, no build step. Development time matters more than extensibility.

The attached file **`design/style-a.html`** is a working HTML/CSS/JS prototype and the **source of truth for the UI and UX**: layout, design tokens, components, light/dark theme, keyboard shortcuts and interactions. Port it; do not redesign it. Where this prompt and the prototype disagree, this prompt wins.

---

## 1. Non-negotiables

1. **Backend is 100% Go** (standard library only, except where noted). One static binary.
2. **Frontend is plain HTML + CSS + vanilla JS**, embedded into the binary with `go:embed`. No React/Vue/Svelte, no Node/npm build step, no runtime CDN requests. Third-party browser code is vendored into the repo once.
3. **Zero animation.** No CSS transitions, keyframes, smooth scrolling, fades, slide-ins or blinking cursor. Every click shows its result immediately. Keep the global rule from the prototype:
   `*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important}`
4. **Desktop-app design language for Windows (Style A "Notes"), premium and restrained**:
   - I use it on **Windows** (Edge/Chrome), so nothing should be Mac-specific: no ⌘/⌥/⌃ glyphs, no SF fonts, no Mac window chrome;
   - opaque full-height sidebar, a single toolbar, a centered segmented control for the two tabs;
   - **Segoe UI Variable** UI font and **Cascadia Mono** code font (§5.1);
   - **neutral surfaces with ONE accent used sparingly** (Graphite palette, §5.1);
   - **monochrome icons**, with status shown by shape rather than color;
   - **less-rounded corners** (§5.2);
   - no Liquid Glass, no translucency, no `backdrop-filter`, no gradients, no rainbow/per-language icon colors.
   The prototype's floating "Palette" switcher is a review aid only: do not ship it. Ship Graphite only.
5. **Light and dark mode**: Auto (follows `prefers-color-scheme`) / Light / Dark. The choice is saved per user.
6. **Responsive**: usable on a phone (≤820 px: sidebar becomes an overlay drawer, board columns stack vertically).
7. **Personal and private**: one username/password, nothing public except the login page.
8. Deploy with **Docker** now. The same binary must also run directly on Ubuntu later (systemd), with no code changes.

---

## 2. Features

There are two main tabs, switched by the segmented control in the toolbar (`Alt+1` / `Alt+2`).

### 2.1 Tab 1 — Notes (Notepad++-style editor)

- **Sidebar**: notes sorted by last edit. Each row shows a monochrome doc icon, the title, an edit time, a small outlined **project chip** (if the note belongs to a project) and a first-line preview. A search field filters by title and content. There is a "New" button (`Alt+N`).
- **Project link**: the editor bar has a **Project** popup ("No project" + all projects) next to the Language popup. When a project is set, a small `›` button opens that project on the board.
- **Title = filename** (e.g. `main.go`, `Ideas.md`). It is editable inline in the toolbar. The extension drives language auto-detection.
- **Editor: use [Ace](https://github.com/ajaxorg/ace-builds)** (vendor `ace-builds/src-min-noconflict` at a pinned exact version; check the latest with `npm view ace-builds version` or GitHub releases). Do not load it from a CDN. Ace is chosen because it needs no bundler and ships about 150 language modes. That covers the Notepad++ language list: C, C++, C#, Java, Go, Rust, Python, JS, TS, PHP, Ruby, Perl, Lua, Swift, Kotlin, SQL, Bash, PowerShell, Batch, HTML, XML, CSS, JSON, YAML, TOML, INI, Markdown, Dockerfile, Makefile, Diff, R, Haskell, Erlang, Fortran, Pascal, VB, Verilog, VHDL, LaTeX, Assembly, AutoHotkey, Tcl, MATLAB, etc.
  - Load only `ace.js`, `ext-language_tools.js`, `ext-modelist.js` and `ext-searchbox.js` up front. Modes and workers load lazily from `/vendor/ace/` (`ace.config.set('basePath', …)`).
  - Options: `enableBasicAutocompletion`, `enableLiveAutocompletion`, `enableSnippets`, `useWorker: true`, `highlightActiveLine`, `showPrintMargin: false`, `animatedScroll: false`, `fadeFoldWidgets: false`, `scrollPastEnd: 0.5`. Turn cursor blinking off (`editor.renderer.$cursorLayer.setBlinking(false)`). Font: `"Cascadia Mono", "Cascadia Code", Consolas, ui-monospace, monospace`.
  - **One custom Ace theme `klout`** whose CSS uses the prototype's CSS variables (`--s-kw`, `--s-st`, `--s-cm`, `--s-nu`, `--s-ty`, `--s-fn`, `--bg`, `--gutter`, `--curline`, `--textsel`, …). It then follows light/dark automatically. Colors = the prototype's **Graphite** syntax tokens: muted, low-chroma, light and dark.
- **Language**: a popup button ("Auto · Go" + every Ace mode via `ext-modelist`). Auto-detect order: special filenames (`Dockerfile`, `Makefile`), then extension (modelist), then content heuristics. Port `detectLang()` from the prototype for the content heuristics. A manual choice is stored on the note.
- **Auto-completion**: Ace's live autocomplete (keywords, snippets, words from the document). Also add Go snippets: `iferr`, `main`, `fori`, `handler`. Trigger manually with `Ctrl+Space`. Style the popup like the prototype's `.ac` menu.
- **Lint** — show problems as Ace gutter annotations, plus a **Problems panel** under the editor and error/warning counts in the status bar. Clicking a problem jumps to its line.
  - Use Ace's built-in workers where they exist (JS, JSON, CSS, HTML, XML, YAML, PHP, Lua, CoffeeScript).
  - **Merge them with a lightweight custom linter**: port the prototype's `lint()` function. It checks trailing whitespace, mixed tabs/spaces, lines over 120 characters, unbalanced brackets (skipping strings and comments), Go (missing `package`, `fmt`/`strings`/`os`/`http`/`json`/`time` used but not imported), Python (PEP 8 indentation, Python 2 `print`), JS/TS (`==`, `var`), Bash (missing shebang), Dockerfile (must start with `FROM`) and YAML (tabs). Debounce 300 ms.
- **Markdown live preview** (only for Markdown notes):
  - A small segmented control **Edit | Split | Preview** sits in the editor bar. Default is Split, and the choice is saved in prefs.
  - **Split** puts the editor on the left and a live preview on the right, updating on every change with no fade. Preview scroll follows the editor proportionally.
  - **Preview** hides the editor.
  - On phones, Split stacks the editor above the preview.
  - **Renderer**: port the prototype's `mdRender()`/`mdInline()` (no dependency). It covers headings, paragraphs, bold/italic/strike, inline code, links (opened with `target="_blank" rel="noopener noreferrer"`), autolinks, images, blockquotes, nested ordered/unordered lists, GFM tables with alignment, `---` rules and fenced code blocks.
  - Fenced code is syntax-highlighted with the same Graphite tokens. **Raw HTML is escaped, never rendered.**
  - **Task lists** render as checkboxes. Clicking one toggles `[ ]` ↔ `[x]` on that source line, through the editor so it is undoable.
  - **Mermaid**: ```` ```mermaid ```` blocks render as diagrams.
    - Vendor `mermaid.min.js` at a pinned exact version **≥ 11.16.1** (that release fixes recent CVEs) into `web/vendor/mermaid/`.
    - **Lazy-load** it only when a mermaid block exists.
    - Call `mermaid.initialize({ startOnLoad:false, securityLevel:'strict', theme:'base', themeVariables })` with the prototype's neutral `mmVars()` for light and dark, then `await mermaid.render(id, src)`.
    - Cache SVGs by theme + source, and keep showing the last good SVG while the user types. On a syntax error, show a one-line red message above the last good diagram.
    - Re-render when the theme changes.
  - Preview typography follows the prototype's `.md-preview`: 15 px/1.65 SF, max width 720 px, h1 26 px bold, h2 19 px, code blocks on `--lane`, hairline tables.
- **Editing extras**: Find & Replace (`Ctrl+F`; use Ace's searchbox, restyled to match the prototype's find bar), toggle comment (`Ctrl+/`), wrap lines (`Alt+Z`), tabs/spaces and tab width, font size. A **status bar** shows `Ln, Col`, selection length, chars/lines, indentation, `UTF-8`, `LF`, the language and a "Saved" state.
- **Autosave**: save 600 ms after the last keystroke and on blur/`visibilitychange`. `Ctrl+S` forces a save. A small "Saved" / "Saving…" / "Offline — retrying" label sits in the status bar. Never lose text: keep an unsent-draft copy in `localStorage` until the server confirms.
- **Delete note**: deletes immediately and shows an **Undo** toast for 6 s. Never use `confirm()`.
- **Ctrl+K command palette**: search notes and projects, and run commands (new note, new project, switch tab, set language, appearance, toggle wrap, lock).

### 2.2 Tab 2 — Projects (simple task board)

This follows my sketch: **one column per project**. Each column stacks three lanes, **To Do → In Progress → Done**, then a **Notes** section. A quiet text button **"+ Add Project"** sits at the end of the row.

Keep the visual hierarchy to **two levels only**: the column (no box, just a header with a hairline underline), then lanes (a subtle filled `--lane` container with white cards). Never put boxes inside boxes inside boxes.

- **Project column header**: the name (13 px semibold; double-click to rename, Enter saves, Esc cancels) and a `done/total` count. The header's hairline underline doubles as the **progress bar**: a 1.5 px `--progress` segment over the separator. A delete button appears on hover (Undo toast).
- **Lane header**: a monochrome **status glyph** (empty circle = To Do, half-filled circle = In Progress, filled check circle = Done), the label, a count and a "+" button. No colored dots.
- **Add task**: the "+" opens an inline input. Enter adds and keeps the input open for fast entry; Esc closes it.
- **Task card**:
  - a round checkbox: click toggles Done ↔ TODO;
  - double-click (or Enter) edits the text;
  - hover actions ← / → move the card one lane; × deletes it (Undo toast);
  - Delete/Backspace on a focused card deletes it.
- **Drag & drop** (HTML5 DnD) between lanes and between projects. Show a static insertion line, never an animated one. On touch devices the ← → buttons are always visible.
- **Notes section** (last block in every project column, styled like a lane):
  - The header shows a doc glyph, "Notes", a count and a "+" button. The "+" **creates a new note already linked to this project**, switches to the Notes tab and focuses its title.
  - It lists the project's linked notes, newest first. Each row has a doc icon, the title and the edit time.
  - **Each row is a real hyperlink** (`<a href="#note-{id}">`). Clicking it switches to the Notes tab and opens that note with the cursor in the editor. Underline the title on hover.
  - A hover × **unlinks** the note from the project (it does not delete the note; Undo toast).
  - A quiet "Link existing note…" popup at the bottom attaches any note not yet in this project.
  - A note belongs to at most one project. Deleting a project unlinks its notes, and Undo restores the links.
  - **Scratch memo**: directly under the "Notes" header there is a blank, auto-growing textarea (placeholder "Jot anything…", card style, 2 rows minimum, no resize handle) for quick free-form text per project.
    - Its text is saved as `project.memo`. Autosave uses the same debounce as notes.
    - Re-rendering the board must not steal focus from it or lose the caret.
- **Sidebar in this tab**: lists projects with their open-task count. Clicking one selects and scrolls to its column. The search field filters projects and highlights matching tasks.

### 2.3 Auth (single user)

- A login page styled like the prototype's `#login` card: app icon, "Klout Notes", "note.klout.id", Username, Password, Sign In.
- Credentials come from env: `APP_USERNAME`, `APP_PASSWORD`. Compare with `crypto/subtle.ConstantTimeCompare`.
- **Session**: an HMAC-SHA256-signed cookie (`APP_SECRET`, 32+ random bytes) holding the expiry. `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 30-day lifetime. No server-side session store.
- `POST /logout` and the toolbar lock button clear the cookie.
- **Rate-limit logins**: after 5 failed attempts per IP in 10 minutes, lock that IP out for 10 minutes and return `429`. Read the client IP from `CF-Connecting-IP`, falling back to `RemoteAddr`.
- Every route except `/login`, `/healthz` and the login page's own CSS/icon requires a valid session. `/api/*` returns `401` JSON; HTML routes redirect to `/login`.

---

## 3. Architecture (keep it this small)

```
klout-notes/
├── main.go          # flags/env, routes, server, graceful shutdown, -healthcheck flag
├── auth.go          # login, logout, cookie signing, rate limit, middleware
├── store.go         # JSON-file store (load, atomic save, backups)
├── api.go           # JSON handlers
├── store_test.go    # store round-trip + concurrent writes
├── auth_test.go     # cookie sign/verify/expiry, rate limit
├── web/             # embedded with //go:embed web
│   ├── index.html   # app shell (ported from design/style-a.html)
│   ├── login.html
│   ├── app.css      # tokens + components from the prototype (Style A)
│   ├── app.js       # app logic ported from the prototype, using Ace + fetch API
│   ├── icon.svg
│   └── vendor/
│       ├── ace/     # pinned ace-builds src-min-noconflict (only needed files + all mode-*/worker-*/snippets)
│       └── mermaid/ # pinned mermaid.min.js ≥ 11.16.1, lazy-loaded
├── design/style-a.html   # reference only, NOT served
├── Dockerfile
├── compose.yaml
├── .env.example
├── deploy.sh
└── README.md
```

### 3.1 Storage: one JSON file

- The file is `/data/db.json` (directory set by `DATA_DIR`, default `./data`). It is loaded into memory at start and guarded by a `sync.RWMutex`.
- Every write is **atomic**: write to `db.json.tmp`, `fsync`, then `rename`.
- **Daily backup**: on the first write of each day, copy the file to `backups/db-YYYYMMDD.json` and keep the last 14.
- Schema:

```json
{
  "version": 1,
  "notes": [
    { "id": "n_x7k2", "title": "main.go", "lang": "auto", "projectId": "p_a1", "content": "...", "created": 1764000000000, "updated": 1764000000000 }
  ],
  "projects": [
    { "id": "p_a1", "name": "project 1",
      "memo": "Server IP: 10.0.0.12 …",
      "tasks": [ { "id": "t_b2", "text": "Dockerfile", "status": "todo" } ] }
  ],
  "prefs": { "theme": "auto", "wrap": false, "tabSize": 4, "softTabs": false, "fontSize": 13, "lint": true, "problems": true, "sidebar": true }
}
```

- `status` ∈ `todo | doing | done`. Array order is display order. `projectId` is `null` or an existing project id. On load, any dangling `projectId` becomes `null`.
- IDs come from `crypto/rand` (8 base32 chars plus a prefix).
- On first run, seed one `Welcome.md` note (a short shortcut cheat-sheet) and one empty project named `project 1`.

### 3.2 HTTP API (Go 1.22+ `ServeMux` patterns, JSON, max body 5 MB)

| Method & path | Purpose |
|---|---|
| `GET /healthz` | `200 ok` (no auth) |
| `GET /login`, `POST /login`, `POST /logout` | auth |
| `GET /` | app shell (auth) |
| `GET /api/state` | `{notes, projects, prefs}`. Full content is fine at personal scale. |
| `POST /api/notes` | create → note |
| `PUT /api/notes/{id}` | update `title`, `lang`, `projectId`, `content`; server sets `updated` |
| `DELETE /api/notes/{id}` | delete (the client re-creates the note on Undo) |
| `PUT /api/projects` | replace the whole projects array (the board is small; simplest correct approach) |
| `PUT /api/prefs` | replace prefs |

- Last write wins: single user, no conflict handling.
- API responses send `Cache-Control: no-store`. Static assets get a long cache with a content hash or a `?v=<build>` query.
- **Security headers on every response**:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'`. Ace and Mermaid inject styles, so `'unsafe-inline'` is needed for styles only. Scripts stay `'self'`.
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: same-origin`
- **Graceful shutdown** on SIGTERM: flush any pending save. Log in plain one-line form to stdout.

---

## 4. Porting the prototype (`design/style-a.html`)

1. Copy the `<style>` block into `web/app.css` and fold the **Style A** override block at the bottom into the base rules. Drop the custom `.code`/`.ln`/`#ta` editor CSS, which Ace replaces.
2. Copy the body markup into `web/index.html`. Replace `<div class="scroller">…</div>` with a single `<div id="ace"></div>` inside `.editor`. Keep the toolbar, sidebar, `.ed-bar`, problems panel, status bar, board, palette, popover and toast markup and class names.
3. Port the JS into `web/app.js`:
   - **Keep as-is**: icons, theme handling, sidebar, toast/undo, board, drag & drop, palette, shortcuts, `detectLang()`, `lint()`.
   - **Replace**: the textarea editor, tokenizer, custom autocomplete, find bar, and the `localStorage` persistence. Use Ace plus a tiny `api.js`-style wrapper (`get`, `put`, `post`, `del` with retry/backoff and the offline label).
4. Keep the keyboard shortcuts, **Windows-style only**: `Ctrl+K` palette, `Alt+1`/`Alt+2` tabs, `Alt+N` new note, `Ctrl+F` find, `Ctrl+/` comment, `Alt+Z` wrap, `Ctrl+S` save, `Ctrl+Space` complete, `Esc` closes overlays. All labels, tooltips and the settings popover show `Ctrl+…`/`Alt+…` text, never Mac glyphs. Don't bind any shortcut Edge or Chrome on Windows reserves and won't release to pages (e.g. `Ctrl+N`, `Ctrl+T`, `Ctrl+W`, `Ctrl+1…9`).
5. Accessibility basics: real `<button>`s, `aria-label` on icon buttons, visible focus ring (`:focus-visible`), 4.5:1 text contrast in both themes.

---

## 5. Design system (from the prototype — keep exactly)

### 5.1 Tokens — Graphite palette (neutral, one accent)
Principles: neutrals carry the UI, the accent appears only on focus, checks, progress and the primary button, and icons are monochrome.

| Token | Light | Dark |
|---|---|---|
| `--bg` (content, toolbar, status bar, gutter) | `#FFFFFF` | `#1E1E1E` |
| `--sb` (sidebar) | `#F5F5F5` | `#252525` |
| `--lane` (board lanes) | `#F4F4F5` | `#262628` |
| `--card` | `#FFFFFF` | `#2E2E30` |
| `--panel` (problems, find bar) | `#FAFAFA` | `#222222` |
| `--fg` / `--fg2` / `--fg3` | `rgba(0,0,0,.92 / .72 / .58)` | `rgba(255,255,255,.94 / .72 / .54)` |
| `--sep` / `--sep-strong` | `rgba(0,0,0,.10 / .16)` | `rgba(255,255,255,.10 / .16)` |
| `--hover` / `--pressed` | `rgba(0,0,0,.04 / .075)` | `rgba(255,255,255,.05 / .09)` |
| `--icon` | `rgba(0,0,0,.66)` | `rgba(255,255,255,.66)` |
| `--gutter-fg` (line numbers) | `rgba(0,0,0,.46)` | `rgba(255,255,255,.42)` |
| `--accent` | `#6E6E73` | `#98989D` |
| `--done`, `--progress` | `#48484A` | `#C7C7CC` |
| `--btn` / `--btn-fg` (primary button) | `#1D1D1F` / `#FFFFFF` | `#E5E5EA` / `#1D1D1F` |
| `--sel` (sidebar selection, text keeps `--fg`) | `rgba(0,0,0,.075)` | `rgba(255,255,255,.09)` |
| `--textsel` | `rgba(0,0,0,.11)` | `rgba(255,255,255,.16)` |
| `--curline` | `rgba(0,0,0,.028)` | `rgba(255,255,255,.035)` |
| card shadow | `0 0 0 .5px rgba(0,0,0,.09), 0 1px 1px rgba(0,0,0,.03)` | `inset 0 0 0 .5px rgba(255,255,255,.06), 0 1px 1px rgba(0,0,0,.25)` |

- **Semantic colors, only for lint**: red `#FF3B30` / `#FF453A` and orange `#FF9500` / `#FF9F0A`.
- **Syntax (Graphite, muted)**. Light: kw `#8A4C8E`, string `#A04B3B`, comment `#6B6B70` italic, number `#3F5C9E`, type `#4D6878`, function `#3C6E69`, builtin `#6C5C8F`, attribute `#86672D`. Dark: kw `#D4A0CB`, string `#E0A08F`, comment `#9A9AA0`, number `#A9BBE6`, type `#A8C1CD`, function `#93C6BE`, builtin `#BDB0DA`, attribute `#D4B680`.
- **Contrast (required)**: every text token must reach **WCAG AA 4.5:1** on `--bg`, `--sb` and `--lane`, in both themes. With the values above: `--fg2` is about 9:1 and `--fg3` about 5.2:1; the 3:1 exception applies only to line numbers. Placeholders use `--fg3`. Never go lighter than these.
- **Type**: UI is `"Segoe UI Variable Text", "Segoe UI Variable", "Segoe UI", system-ui, sans-serif`. Code is `"Cascadia Mono", "Cascadia Code", Consolas, ui-monospace, monospace`.
  - Body 13 px. Titles 13 px semibold; secondary 11–11.5 px.
  - Section labels are sentence/title case, never tracked uppercase.
  - Use tabular numbers for counts and times.
- **Sizes**: toolbar 52 px, sidebar 280 px, two-line list rows about 44 px, status bar 24 px, icon buttons 28 px, segmented control 28 px.
- **App icon**: a monochrome squircle (`--fg` fill with a `--bg` doc glyph). No gradients.

### 5.2 Corner radii (less rounded — important)

| Element | Radius |
|---|---|
| Icon buttons, inputs, popup buttons, primary button | 4 px |
| Segmented control | 5 px outer, 3 px inner |
| Sidebar rows | 5 px |
| Task cards | 5 px |
| Lanes and the Notes section | 6 px |
| Popovers, toast | 6 px |
| Ctrl+K palette | 8 px |
| App icon | 14 px (at 72 px) |
| Progress line | 0 |

Project columns have no box at all.

---

## 6. Docker & deployment to `note.klout.id`

### 6.1 Container
- **Multi-stage `Dockerfile`**: `golang:<current stable>-alpine` builds with `CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=$GIT_SHA"`. The final image is `gcr.io/distroless/static-debian12:nonroot`.
- `USER nonroot`, `EXPOSE 8080`, `VOLUME /data`.
- `HEALTHCHECK CMD ["/app", "-healthcheck"]`. The binary itself pings `http://127.0.0.1:8080/healthz`, because distroless has no curl.
- **Env**: `APP_USERNAME`, `APP_PASSWORD`, `APP_SECRET`, `DATA_DIR=/data`, `ADDR=:8080`, `COOKIE_SECURE=true`. Fail fast with a clear message if any required one is missing.

### 6.2 `compose.yaml`
- **`app`**: built from `.`, `restart: unless-stopped`, named volume `notes-data:/data`, `env_file: .env`. **No public port**: either no `ports:` at all, or `127.0.0.1:8080:8080` for local debugging only.
- **`tunnel`**: `cloudflare/cloudflared:latest`, `command: tunnel --no-autoupdate run`, `environment: TUNNEL_TOKEN=${CF_TUNNEL_TOKEN}`, `restart: unless-stopped`, `depends_on: app`.
- A Cloudflare Tunnel means no open inbound ports and TLS is handled by Cloudflare. It works the same on this machine or a future Ubuntu box.

### 6.3 Cloudflare setup using the `cf` CLI (already installed and authenticated on my machine)
`cf` is Cloudflare's official CLI (beta). Do not guess its command names:
- find each command with `cf cli search "<task>"`;
- inspect it with `--help`;
- run every create/update command with `--dry-run` first.

Then:
1. Confirm the account and that the zone `klout.id` exists.
2. Create (or reuse) a remotely-managed **Cloudflare Tunnel** named `klout-notes` and get its token into `.env` as `CF_TUNNEL_TOKEN`.
3. Configure the tunnel ingress: `note.klout.id` → `http://app:8080`, with a catch-all `http_status:404`.
4. Create a **proxied CNAME** `note` → `<tunnel-id>.cfargotunnel.com`.
5. **Never modify or delete any other DNS record.** Show me the planned changes and wait for my OK before applying.
6. If `cf` lacks a needed tunnel command, fall back to the `cloudflared` CLI for that step only and tell me.

Optional, off by default: putting Cloudflare Access in front as a second factor. Mention it in the README; don't set it up.

### 6.4 `deploy.sh`
`set -euo pipefail`. It should:
1. Check that `.env` exists and has all keys; generate `APP_SECRET` with `openssl rand -hex 32` if missing.
2. Run `docker compose build --pull` and `docker compose up -d`.
3. Wait for the health check, then `curl -fsS https://note.klout.id/healthz`.
4. Print the URL.

Re-running it is a safe update: the data volume is untouched.

### 6.5 Later: plain Ubuntu (document only)
In the README, add a 10-line section covering: build the binary, a `/etc/klout-notes.env` file, a systemd unit with `DynamicUser=yes`, `StateDirectory=klout-notes` and `DATA_DIR=/var/lib/klout-notes`, and `cloudflared` installed as a service.

---

## 7. Acceptance checklist (verify before saying "done")

- [ ] `go vet ./...` and `go test ./...` pass. Tests cover the store's atomic write/reload, concurrent saves, cookie sign/verify/expiry, the login rate limit, and 401 on `/api/*` without a cookie.
- [ ] Final image under 25 MB. The container runs as non-root, and `docker compose ps` shows it healthy.
- [ ] A wrong password shows an inline error. The 6th rapid failure returns 429. The right password lands on Notes.
- [ ] Notes:
  - create, rename and switch notes;
  - highlighting changes with the extension (`.go`, `.py`, `.md`, `.json`, `.yaml`, `Dockerfile`);
  - live autocomplete appears while typing and `Ctrl+Space` works;
  - a trailing comma in JSON and an unclosed `{` in Go show in the gutter, the Problems panel and the status bar;
  - Find & Replace all works;
  - text survives a hard refresh and a container restart;
  - a `.md` note shows a live Split preview: a table, a task list (clicking toggles the source), a highlighted Go block and a Mermaid flowchart all render in light and dark; a Mermaid syntax error shows a message without breaking the preview; `<script>` typed in Markdown appears as text.
- [ ] Projects:
  - add, rename and delete a project (with Undo);
  - the scratch memo under "Notes" autosaves and survives a restart;
  - each project's Notes section lists its linked notes; clicking one opens it in the Notes tab; "+" creates a linked note; "Link existing note…" and unlink both work; the Project popup in the editor bar stays in sync;
  - add, edit, toggle, move (← →) and drag tasks across lanes and projects;
  - the progress bar updates;
  - state survives a restart.
- [ ] No Mac glyphs (⌘ ⌥ ⌃ ⇧ ↩) or SF fonts anywhere in the UI. All shortcuts work in Edge and Chrome on Windows 11.
- [ ] Light/Dark/Auto all correct, including the Ace theme. No element animates or fades anywhere (scan CSS for `transition`, `animation` and `@keyframes`; Ace's blinking cursor is off).
- [ ] At 390 px wide: the drawer sidebar opens and closes, the board columns stack, and the toolbar doesn't overflow.
- [ ] `https://note.klout.id` serves the login page over HTTPS via the tunnel. The origin port is not reachable from the internet.

## 8. Out of scope (do not build)
Multi-user, sharing, realtime sync, attachments/image uploads, raw-HTML rendering in Markdown, tags/folders, due dates, notifications, i18n, PWA/offline install, a database server, any JS build tooling.

## 9. How to work
- Work in phases and show me a short summary after each:
  1. scaffold + store + auth + tests;
  2. Notes UI with Ace;
  3. Projects board;
  4. Docker + compose;
  5. Cloudflare tunnel/DNS (needs my OK).
- Prefer deleting code over adding it. If something in this spec would add significant complexity, propose the simpler alternative instead of building it.
- Don't commit secrets. `.env` goes in `.gitignore`, and `.env.example` documents every key.
