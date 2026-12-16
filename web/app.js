/* Klout Notes · app logic ported from design/style-a.html, using Ace and the JSON API. */
(function () {
'use strict';
const STATIC = document.documentElement.dataset.static;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => Date.now();
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
const newId = p => p + '_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), x => B32[x & 31]).join('');
const MOD = 'Ctrl+', ALT = 'Alt+';
// per-account browser storage; account 1 keeps the original keys so unsent edits survive the upgrade
const UID = document.documentElement.dataset.uid || '1';
const LP = UID === '1' ? 'kn.' : 'kn.u' + UID + '.';
const local = {
  get(k, d) { try { const v = localStorage.getItem(LP + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(LP + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
};

/* ---------- Icons (monochrome line icons) ---------- */
const I = {
  sidebar: '<svg viewBox="0 0 20 20"><rect x="2.5" y="4" width="15" height="12" rx="2.5"/><path d="M8 4v12"/></svg>',
  compose: '<svg viewBox="0 0 20 20"><path d="M10 4H5.5a2 2 0 0 0-2 2v8.5a2 2 0 0 0 2 2H14a2 2 0 0 0 2-2V10"/><path d="M14.5 3.5l2 2L10 12l-2.6.6.6-2.6z"/></svg>',
  search: '<svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5"/><path d="M12.3 12.3l4.2 4.2"/></svg>',
  sun: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="3.4"/><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4"/></svg>',
  moon: '<svg viewBox="0 0 20 20"><path d="M15.8 12.6A6.6 6.6 0 0 1 7.4 4.2a6.6 6.6 0 1 0 8.4 8.4z"/></svg>',
  auto: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/><path d="M10 3.5v13a6.5 6.5 0 0 0 0-13z" fill="currentColor" stroke="none"/></svg>',
  gear: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="2.6"/><path d="M10 2.8v2M10 15.2v2M3.8 6.4l1.7 1M14.5 12.6l1.7 1M3.8 13.6l1.7-1M14.5 7.4l1.7-1"/><circle cx="10" cy="10" r="5.4"/></svg>',
  lock: '<svg viewBox="0 0 20 20"><rect x="4.5" y="9" width="11" height="8" rx="2"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/></svg>',
  plus: '<svg viewBox="0 0 20 20"><path d="M10 4.5v11M4.5 10h11"/></svg>',
  trash: '<svg viewBox="0 0 20 20"><path d="M4 6h12M8 6V4.5h4V6M5.5 6l.8 10h7.4l.8-10"/></svg>',
  doc: '<svg viewBox="0 0 20 20"><path d="M5.5 2.5h6l3.5 3.5v11.5h-9.5z"/><path d="M11.5 2.5V6H15M8 10h5M8 13h5"/></svg>',
  folder: '<svg viewBox="0 0 20 20"><path d="M2.5 6V15a1.5 1.5 0 0 0 1.5 1.5h12A1.5 1.5 0 0 0 17.5 15V7.5A1.5 1.5 0 0 0 16 6H9.5L8 4H4A1.5 1.5 0 0 0 2.5 5.5z"/></svg>',
  wrap: '<svg viewBox="0 0 20 20"><path d="M3 5h14M3 10h11a2.5 2.5 0 0 1 0 5H10M3 15h4"/><path d="M11.5 13l-1.8 2 1.8 2"/></svg>',
  warn: '<svg viewBox="0 0 20 20"><path d="M10 3l7.5 13h-15z"/><path d="M10 8v4M10 14.2v.1"/></svg>',
  err: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M7.5 7.5l5 5M12.5 7.5l-5 5"/></svg>',
  info: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><path d="M10 9v5M10 6.3v.1"/></svg>',
  check: '<svg viewBox="0 0 20 20"><path d="M5 10.5l3.2 3.2L15 6.5"/></svg>',
  x: '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>',
  left: '<svg viewBox="0 0 20 20"><path d="M12 5l-5 5 5 5"/></svg>',
  right: '<svg viewBox="0 0 20 20"><path d="M8 5l5 5-5 5"/></svg>',
  cmd: '<svg viewBox="0 0 20 20"><path d="M5 6l4.5 4L5 14M11 14.5h4.5"/></svg>',
  circ: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/></svg>',
  half: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5"/><path d="M10 3.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" stroke="none"/></svg>',
  checkc: '<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="6.5" fill="currentColor" stroke="none"/><path d="M7 10.2l2.1 2.1L13.2 8" stroke="var(--lane)" stroke-width="1.7"/></svg>',
  find: '<svg viewBox="0 0 20 20"><circle cx="8.5" cy="8.5" r="5"/><path d="M12.3 12.3l4.2 4.2M6.5 8.5h4"/></svg>',
  person: '<svg viewBox="0 0 20 20"><circle cx="10" cy="7" r="3"/><path d="M4 16.5c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5"/></svg>',
  upload: '<svg viewBox="0 0 20 20"><path d="M10 13V3.5M6 7.5l4-4 4 4M4 13v2.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V13"/></svg>',
  copy: '<svg viewBox="0 0 20 20"><rect x="7" y="7" width="9.5" height="9.5" rx="1.5"/><path d="M13 7V5a1.5 1.5 0 0 0-1.5-1.5h-6A1.5 1.5 0 0 0 4 5v6a1.5 1.5 0 0 0 1.5 1.5H7"/></svg>',
  widen: '<svg viewBox="0 0 20 20"><path d="M2.5 10h15M5.5 7l-3 3 3 3M14.5 7l3 3-3 3M2.5 4v0M2.5 16v0"/><path d="M7.5 4.5h5M7.5 15.5h5"/></svg>',
  expand: '<svg viewBox="0 0 20 20"><path d="M12 3.5h4.5V8M8 16.5H3.5V12M16.5 3.5L11.5 8.5M3.5 16.5l5-5"/></svg>',
  minus: '<svg viewBox="0 0 20 20"><path d="M4.5 10h11"/></svg>',
  fit: '<svg viewBox="0 0 20 20"><path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4"/><rect x="7" y="7" width="6" height="6" rx="1"/></svg>',
  download: '<svg viewBox="0 0 20 20"><path d="M10 3.5V13M6 9l4 4 4-4M4 13v2.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V13"/></svg>',
  key: '<svg viewBox="0 0 20 20"><circle cx="7" cy="12.5" r="3.5"/><path d="M9.5 10L16 3.5M13.5 6l2 2M11.5 8l1.5 1.5"/></svg>'
};

/* ---------- Languages: Ace modes + comment/string syntax for the custom linter ---------- */
let modelist = null;
const modeInfo = m => (modelist && modelist.modesByName[m]) || null;
const modeName = m => (modeInfo(m) || { caption: 'Plain Text' }).caption;
const CB = [['/*', '*/']];
const C_LIKE = { line: ['//'], blocks: CB, str: '"\'' };
const SYN = {
  golang: { line: ['//'], blocks: [...CB, ['`', '`']], str: '"\'' },
  javascript: { line: ['//'], blocks: [...CB, ['`', '`']], str: '"\'' },
  typescript: { line: ['//'], blocks: [...CB, ['`', '`']], str: '"\'' },
  tsx: { line: ['//'], blocks: [...CB, ['`', '`']], str: '"\'' },
  jsx: { line: ['//'], blocks: [...CB, ['`', '`']], str: '"\'' },
  java: C_LIKE, c_cpp: C_LIKE, csharp: C_LIKE, kotlin: C_LIKE, swift: { line: ['//'], blocks: CB, str: '"' }, scala: C_LIKE, dart: C_LIKE, groovy: C_LIKE,
  rust: { line: ['//'], blocks: CB, str: '"' },
  php: { line: ['//', '#'], blocks: CB, str: '"\'' },
  python: { line: ['#'], blocks: [['"""', '"""'], ["'''", "'''"]], str: '"\'' },
  ruby: { line: ['#'], str: '"\'' }, perl: { line: ['#'], str: '"\'' }, r: { line: ['#'], str: '"\'' },
  sh: { line: ['#'], str: '"\'', loose: true },
  powershell: { line: ['#'], blocks: [['<#', '#>']], str: '"\'', loose: true },
  batchfile: { line: ['::', 'REM ', 'rem '], str: '"', loose: true },
  lua: { line: ['--'], blocks: [['--[[', ']]']], str: '"\'' },
  sql: { line: ['--'], blocks: CB, str: '\'"' },
  css: { line: [], blocks: CB, str: '"\'' }, scss: { line: ['//'], blocks: CB, str: '"\'' }, less: { line: ['//'], blocks: CB, str: '"\'' },
  yaml: { line: ['#'], str: '"\'', loose: true }, toml: { line: ['#'], str: '"\'', loose: true }, ini: { line: [';', '#'], str: '"', loose: true },
  dockerfile: { line: ['#'], str: '"\'', loose: true }, makefile: { line: ['#'], str: '"\'', loose: true }
};
const FENCE_ALIAS = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', py: 'python', sh: 'sh', bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh', yml: 'yaml', go: 'golang', md: 'markdown', c: 'c_cpp', cpp: 'c_cpp', 'c++': 'c_cpp', h: 'c_cpp', cs: 'csharp', 'c#': 'csharp', rs: 'rust', rb: 'ruby', kt: 'kotlin', ps1: 'powershell', bat: 'batchfile', cmd: 'batchfile', docker: 'dockerfile', make: 'makefile', htm: 'html', svg: 'xml', text: 'text', txt: 'text', plaintext: 'text' };

function detectLang(title, content) {
  const t = (title || '').trim(), tl = t.toLowerCase();
  if (tl === 'dockerfile' || tl.endsWith('.dockerfile') || tl.startsWith('dockerfile.')) return 'dockerfile';
  if (tl === 'makefile' || tl === 'gnumakefile') return 'makefile';
  const ext = tl.includes('.') ? tl.split('.').pop() : '';
  if (ext === 'txt' || ext === 'log' || ext === 'text') return 'text';
  if (ext && modelist) { const m = modelist.getModeForPath(t).name; if (m !== 'text') return m; }
  const c = (content || '').trimStart();
  if (/^package \w+/.test(c)) return 'golang';
  if (/^#!.*\b(bash|sh|zsh)\b/.test(c)) return 'sh';
  if (/^#!.*python/.test(c) || /^(def|import|from) \w/.test(c)) return 'python';
  if (/^[{[]/.test(c)) { try { JSON.parse(c); return 'json'; } catch (e) {} }
  if (/^<\?xml/.test(c)) return 'xml';
  if (/^<(!doctype|html)/i.test(c)) return 'html';
  if (/^FROM \S+/m.test(c) && /^(RUN|COPY|CMD) /m.test(c)) return 'dockerfile';
  if (/^#{1,6} /.test(c)) return 'markdown';
  if (/^(select|create|insert) /i.test(c)) return 'sql';
  return 'text';
}
function modeOf(n) {
  const m = !n.lang || n.lang === 'auto' ? detectLang(n.title, n.content) : n.lang;
  return modeInfo(m) ? m : 'text';
}

/* ---------- Linter (ported from the prototype; Ace annotation format) ---------- */
function lint(text, id) {
  const out = [], lines = text.split('\n'), L = SYN[id];
  // Only real errors: no style nags (whitespace, line length, == vs ===, …) in a notes app.
  const add = (row, type, msg, extra) => out.push(Object.assign({ row, column: 0, type, text: msg }, extra));
  if (id === 'text' || id === 'markdown') return out;
  if (id === 'json' && text.trim()) {
    try { JSON.parse(text); } catch (e) {
      let ln = 0; const msg = String(e.message);
      const a = msg.match(/line (\d+)/), b = msg.match(/position (\d+)/);
      if (a) ln = +a[1] - 1; else if (b) ln = text.slice(0, +b[1]).split('\n').length - 1;
      add(ln, 'error', 'Invalid JSON: ' + msg.replace(/^JSON\.parse: /, '').replace(/ in JSON at.*$/, ''), { json: true });
    }
  } else if (L) {
    // bracket balance, skipping strings & comments
    const stack = [], pairs = { ')': '(', ']': '[', '}': '{' }; let blk = -1;
    for (let li = 0; li < lines.length; li++) {
      const s = lines[li]; let i = 0;
      while (i < s.length) {
        if (blk >= 0) { const e = L.blocks[blk][1]; const j = s.indexOf(e, i); if (j < 0) { i = s.length; break; } i = j + e.length; blk = -1; continue; }
        let hit = false;
        if (L.blocks) for (let k = 0; k < L.blocks.length; k++) if (s.startsWith(L.blocks[k][0], i)) { blk = k; i += L.blocks[k][0].length; hit = true; break; }
        if (hit) continue;
        if (L.line && L.line.some(lc => s.startsWith(lc, i))) break;
        const ch = s[i];
        if (L.str && L.str.includes(ch)) { let j = i + 1; while (j < s.length && s[j] !== ch) { if (s[j] === '\\') j++; j++; } if (j >= s.length && !L.loose) add(li, 'error', 'Unterminated string literal', { column: i }); i = j + 1; continue; }
        if ('([{'.includes(ch)) stack.push({ ch, li, i });
        else if (')]}'.includes(ch)) {
          const top = stack.pop();
          if (!top) add(li, 'error', `Unexpected '${ch}'`, { column: i });
          else if (top.ch !== pairs[ch]) add(li, 'error', `Mismatched '${ch}' — expected closer for '${top.ch}' from line ${top.li + 1}`, { column: i });
        }
        i++;
      }
    }
    stack.forEach(t => add(t.li, 'error', `Unclosed '${t.ch}'`, { column: t.i }));
  }
  if (id === 'yaml') lines.forEach((l, i) => { if (/^\t/.test(l)) add(i, 'error', 'Tabs are not allowed for YAML indentation'); });
  if (id === 'python') lines.forEach((l, i) => {
    if (/^\s*print\s+[^(=\s]/.test(l)) add(i, 'error', 'print is a function in Python 3 — use print(...)');
  });
  if (id === 'golang' && text.trim()) {
    if (!/^\s*package\s+\w+/m.test(text)) add(0, 'error', 'Missing package clause');
    ['fmt', 'strings', 'os', 'http', 'json', 'time'].forEach(p => {
      const i = lines.findIndex(l => new RegExp('\\b' + p + '\\.\\w').test(l) && !/^\s*\/\//.test(l));
      if (i >= 0 && !new RegExp('"([\\w/]+/)?' + p + '"').test(text)) add(i, 'error', `${p} is used but not imported`);
    });
  }
  if (id === 'dockerfile' && text.trim() && !/^\s*(#.*\n|\s*\n|ARG .*\n)*\s*FROM\s/i.test(text)) add(0, 'error', 'Dockerfile must start with FROM');
  return out;
}
const SEV = { error: 0, warning: 1, info: 2 };

/* ---------- State ---------- */
const DEFAULT_PREFS = { theme: 'auto', wrap: false, tabSize: 4, softTabs: false, fontSize: 13, lint: true, problems: true, sidebar: true, mdView: 'split' };
const S = { tab: 'notes', current: null, notes: [], projects: [], prefs: Object.assign({}, DEFAULT_PREFS) };
const noteById = id => S.notes.find(n => n.id === id);
const curNote = () => noteById(S.current);
const STATUSES = [['todo', 'To Do'], ['doing', 'In Progress'], ['done', 'Done']];
const saveUI = () => local.set('ui', { tab: S.tab, current: S.current });
const clone = v => JSON.parse(JSON.stringify(v));

/* ---------- Sync: pending changes live in localStorage until the server confirms ---------- */
// P.notes[id] = full note snapshot (+ _new when it must be POSTed, _base = the server version it
// was edited from); P.del = ids to DELETE. bases[id] = last server-confirmed version of each note.
const P = Object.assign({ notes: {}, del: [], projects: null, prefs: null }, local.get('pending', {}));
const bases = {};
const CID = newId('c'); // this tab; the server tags events with it so we can skip our own echoes
const baseOf = n => ({ rev: n.rev || 0, title: n.title, lang: n.lang, projectId: n.projectId || null, content: n.content });
let flushT = 0, flushing = false, flushAgain = false, retryMs = 1000, syncState = 'saved', storageWarned = false;
function persistP() {
  if (!local.set('pending', P) && !storageWarned) { storageWarned = true; toast('Browser storage is full — keep this tab open until “Saved”'); }
}
const hasPending = () => Object.keys(P.notes).length || P.del.length || P.projects || P.prefs;
function markNote(n, isNew) {
  const prev = P.notes[n.id];
  P.notes[n.id] = Object.assign({}, n, { _new: !!(isNew || (prev && prev._new)), _base: bases[n.id] || null });
  P.del = P.del.filter(x => x !== n.id);
  persistP(); scheduleFlush();
}
function markDeleted(id) { delete P.notes[id]; delete bases[id]; if (!P.del.includes(id)) P.del.push(id); persistP(); scheduleFlush(); }
function saveProjects() { P.projects = clone(S.projects); persistP(); scheduleFlush(); }
function savePrefs() { P.prefs = Object.assign({}, S.prefs); persistP(); scheduleFlush(); }
// Send right away: only one request is in flight at a time, so fast typing batches itself.
// While offline, the backoff timer in flush() decides when to retry.
function scheduleFlush(ms = 0) {
  if (syncState === 'offline') return;
  clearTimeout(flushT); flushT = setTimeout(flush, ms); setSync('saving');
}
function setSync(s) {
  syncState = s;
  const el = $('#stSaved'); if (!el) return;
  el.textContent = s === 'saved' ? 'Saved' : s === 'saving' ? 'Saving…' : 'Offline — retrying';
  el.classList.toggle('st-off', s === 'offline');
}
async function api(method, url, body) {
  const headers = { 'X-Client-Id': CID };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(url, { method, credentials: 'same-origin', headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  if (!r.ok) { const e = new Error(method + ' ' + url + ' → ' + r.status); e.status = r.status; try { e.body = await r.json(); } catch (x) {} throw e; }
  return r.status === 204 ? null : r.json();
}
// Full note for POST; for PUT, just the edit against the server version it started from.
function noteBody(n, full) {
  const b = { id: n.id, title: n.title, lang: n.lang, projectId: n.projectId || null, created: n.created };
  if (full || !n._base) return Object.assign(b, { content: n.content, baseRev: n._base ? n._base.rev : 0 });
  return Object.assign(b, { patch: diff1(n._base.content, n.content), baseRev: n._base.rev });
}
async function flush() {
  clearTimeout(flushT);
  if (flushing) { flushAgain = true; return; }
  if (!hasPending()) { setSync('saved'); return; }
  flushing = true;
  try {
    // projects first, so notes can link to a project created in the same batch
    if (P.projects) { const v = P.projects; await api('PUT', '/api/projects', v); if (P.projects === v) P.projects = null; persistP(); }
    for (const id of Object.keys(P.notes)) {
      const snap = P.notes[id]; if (!snap) continue;
      let res;
      try {
        if (snap._new) res = await api('POST', '/api/notes', noteBody(snap, true));
        else {
          try { res = await api('PUT', '/api/notes/' + encodeURIComponent(id), noteBody(snap)); }
          catch (e) { if (e.status === 404) res = await api('POST', '/api/notes', noteBody(snap, true)); else throw e; }
        }
      } catch (e) {
        // another device saved first: merge its version into ours, then send again
        if (e.status === 409 && e.body) { onRemoteNote(e.body); flushAgain = true; continue; }
        if (e.status === 400 || e.status === 413) { delete P.notes[id]; persistP(); toast(e.status === 413 ? `“${snap.title}” is over 5 MB and can't be saved` : `Couldn't save “${snap.title}”`); continue; }
        throw e;
      }
      // the server now has exactly what we sent, at the revision it returned
      if (res) { bases[id] = baseOf(Object.assign({}, snap, { rev: res.rev })); const n = noteById(id); if (n) n.rev = res.rev; }
      if (P.notes[id] === snap) delete P.notes[id];
      else if (P.notes[id]) { P.notes[id]._new = false; P.notes[id]._base = bases[id]; }
      persistP();
    }
    for (const id of P.del.slice()) {
      try { await api('DELETE', '/api/notes/' + encodeURIComponent(id)); } catch (e) { if (e.status !== 404) throw e; }
      P.del = P.del.filter(x => x !== id); persistP();
    }
    if (P.prefs) { const v = P.prefs; await api('PUT', '/api/prefs', v); if (P.prefs === v) P.prefs = null; persistP(); }
    retryMs = 1000;
    setSync(hasPending() ? 'saving' : 'saved');
  } catch (e) {
    if (e.status === 401) { toLogin(); return; }
    setSync('offline');
    flushT = setTimeout(flush, retryMs); retryMs = Math.min(retryMs * 2, 30000);
  } finally {
    flushing = false;
    if (flushAgain) { flushAgain = false; scheduleFlush(0); }
  }
}
function toLogin() { location.href = '/login'; }

/* ---------- Live sync between devices (Server-Sent Events) ---------- */
// The single region where a and b differ: replace a[s, end) with text to get b.
// Never splits an emoji (surrogate pair): the server couldn't decode half of one.
function diff1(a, b) {
  const n = Math.min(a.length, b.length), low = c => c >= 0xDC00 && c <= 0xDFFF; let s = 0, e = 0;
  while (s < n && a.charCodeAt(s) === b.charCodeAt(s)) s++;
  if (s > 0 && low(a.charCodeAt(s)) || s > 0 && low(b.charCodeAt(s))) s--;
  while (e < n - s && a.charCodeAt(a.length - 1 - e) === b.charCodeAt(b.length - 1 - e)) e++;
  if (e > 0 && (low(a.charCodeAt(a.length - e)) || low(b.charCodeAt(b.length - e)))) e--;
  return { s, end: a.length - e, text: b.slice(s, b.length - e) };
}
// Three-way merge of two edits made from the same base. null when they touch the same spot.
function merge3(base, mine, theirs) {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  const M = diff1(base, mine), T = diff1(base, theirs);
  if (M.end <= T.s) return base.slice(0, M.s) + M.text + base.slice(M.end, T.s) + T.text + base.slice(T.end);
  if (T.end <= M.s) return base.slice(0, T.s) + T.text + base.slice(T.end, M.s) + M.text + base.slice(M.end);
  return null;
}
// Apply new text as one minimal edit, so the cursor and scroll position stay put and Ctrl+Z skips it.
// The note's content is already updated, so the session's change handler sees nothing new to save.
function setSessionText(sess, text) {
  const cur = sess.getValue(); if (cur === text) return;
  const d = diff1(cur, text), doc = sess.getDocument(), a = doc.indexToPosition(d.s), b = doc.indexToPosition(d.end);
  const um = sess.getUndoManager(), rev = um.getRevision();
  sess.mergeUndoDeltas = false;
  sess.replace(new Range(a.row, a.column, b.row, b.column), d.text);
  um.markIgnored(rev);
}
const sameNote = (a, b) => a.title === b.title && a.lang === b.lang && (a.projectId || null) === (b.projectId || null) && a.content === b.content;
function onRemoteNote(r) {
  if (!r || !r.id || P.del.includes(r.id)) return;
  if (bases[r.id] && r.rev <= bases[r.id].rev) return; // already have it
  const n = noteById(r.id), pend = P.notes[r.id], base = (pend && pend._base) || bases[r.id];
  bases[r.id] = baseOf(r);
  if (!n) { S.notes.push(Object.assign({}, r)); afterRemote(r.id); return; }
  const merged = Object.assign({}, r); let clash = false;
  if (pend) {
    const b = base || r;
    for (const k of ['title', 'lang', 'projectId']) if ((n[k] || null) !== (b[k] || null)) merged[k] = n[k];
    const c = merge3(b.content, n.content, r.content);
    if (c == null) { merged.content = n.content; clash = true; } else merged.content = c;
  }
  Object.assign(n, merged);
  if (pend) { if (sameNote(n, r)) { delete P.notes[r.id]; persistP(); } else markNote(n); }
  const sess = sessions.get(r.id); if (sess) setSessionText(sess, n.content);
  afterRemote(r.id);
  if (clash) toast(`“${n.title}” was edited on two devices at the same spot — kept this device's text`);
}
// A patch event: rebuild the new text from our copy of the previous revision.
function onRemotePatch(m) {
  const b = bases[m.id];
  if (!b || m.rev !== b.rev + 1) { if (!b || m.rev > b.rev) resync(); return; } // missed an event: catch up
  const content = b.content.slice(0, m.s) + m.text + b.content.slice(m.end);
  const n = noteById(m.id);
  onRemoteNote({ id: m.id, rev: m.rev, updated: m.updated, title: m.title, lang: m.lang, projectId: m.projectId, content, created: n ? n.created : m.updated });
}
// The text itself is applied immediately; everything else redraws at most once per frame.
const remoteIds = new Set(); let remoteFrame = 0;
function afterRemote(id) {
  remoteIds.add(id);
  if (!remoteFrame) remoteFrame = document.hidden ? setTimeout(drawRemote, 100) : requestAnimationFrame(drawRemote);
}
function drawRemote() {
  remoteFrame = 0;
  if (remoteIds.has(S.current) && curNote()) {
    const n = curNote(), ti = $('#titleInput');
    if (ti && document.activeElement !== ti && ti.value !== n.title) ti.value = n.title;
    const sub = $('#tbSub'); if (sub) sub.textContent = 'Edited ' + fmtDate(n.updated);
    applyMode(editor.session, modeOf(n));
    renderLangSelect(); renderProjSel(); renderPreview(); queueStatus();
    clearTimeout(lintT); lintT = setTimeout(runLint, 300);
  }
  remoteIds.clear();
  renderSidebar(); if (S.tab === 'projects' && !editing) renderBoard();
}
function onRemoteDelete(id, quiet) {
  delete bases[id];
  const i = S.notes.findIndex(n => n.id === id); if (i < 0) return;
  const [n] = S.notes.splice(i, 1); delete P.notes[id]; persistP(); sessions.delete(id);
  if (!S.notes.length) { const b = blankNote(); S.notes.push(b); markNote(b, true); }
  if (S.current === id) openNote(S.notes.slice().sort((a, b) => b.updated - a.updated)[0].id);
  renderSidebar(); if (S.tab === 'projects' && !editing) renderBoard();
  if (!quiet) toast(`“${n.title || 'Untitled'}” was deleted on another device`);
}
function onRemoteProjects(ps) {
  if (P.projects || !Array.isArray(ps)) return; // our own unsent board change wins (last write)
  S.projects = ps;
  if (S.tab === 'projects' && !editing) renderBoard();
  renderSidebar(); renderProjSel();
}
function onRemotePrefs(p) {
  if (P.prefs || !p) return;
  const wasLint = S.prefs.lint;
  S.prefs = Object.assign({}, DEFAULT_PREFS, p);
  applyTheme(); applyEditorPrefs(); renderPreview(); renderProblems(); queueStatus();
  if (wasLint !== S.prefs.lint) { editor.session.setUseWorker(S.prefs.lint); hookWorker(editor.session); runLint(); }
}
let resyncing = false;
// After (re)connecting, catch up on anything missed while offline or asleep.
async function resync() {
  if (resyncing) return; resyncing = true;
  try {
    const st = await api('GET', '/api/state');
    const ids = new Set(st.notes.map(n => n.id));
    st.notes.forEach(onRemoteNote);
    S.notes.filter(n => !ids.has(n.id) && bases[n.id] && !(P.notes[n.id] && P.notes[n.id]._new)).forEach(n => onRemoteDelete(n.id));
    if (JSON.stringify(st.projects) !== JSON.stringify(S.projects)) onRemoteProjects(st.projects);
    if (JSON.stringify(Object.assign({}, DEFAULT_PREFS, st.prefs)) !== JSON.stringify(S.prefs)) onRemotePrefs(st.prefs);
  } catch (e) { if (e.status === 401) toLogin(); }
  finally { resyncing = false; }
}
function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('hello', resync);
  es.onmessage = e => {
    let m; try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.origin === CID) return;
    if (m.type === 'patch') onRemotePatch(m);
    else if (m.type === 'note') onRemoteNote(m.note);
    else if (m.type === 'noteDeleted') onRemoteDelete(m.id);
    else if (m.type === 'projects') onRemoteProjects(m.projects);
    else if (m.type === 'prefs') onRemotePrefs(m.prefs);
  };
  // the browser retries by itself; it gives up only on an HTTP error (e.g. 401 after sign-out)
  es.onerror = () => { if (es.readyState === EventSource.CLOSED) { resync(); setTimeout(connectEvents, 5000); } };
}
async function lock() { await flush().catch(() => {}); const f = document.createElement('form'); f.method = 'post'; f.action = '/logout'; document.body.appendChild(f); f.submit(); }

/* ---------- Theme ---------- */
const mq = window.matchMedia('(prefers-color-scheme: dark)');
const isDark = () => document.documentElement.dataset.theme === 'dark';
function applyTheme() {
  const t = S.prefs.theme === 'auto' ? (mq.matches ? 'dark' : 'light') : S.prefs.theme;
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('kn.theme', S.prefs.theme); } catch (e) {}
  const b = $('#btnTheme'); if (b) { b.innerHTML = S.prefs.theme === 'auto' ? I.auto : t === 'dark' ? I.moon : I.sun; b.title = 'Appearance: ' + S.prefs.theme[0].toUpperCase() + S.prefs.theme.slice(1); }
  $$('[data-theme-opt]').forEach(x => x.classList.toggle('on', x.dataset.themeOpt === S.prefs.theme));
  if (editor) editor.setTheme({ cssClass: 'ace-klout', isDark: t === 'dark', cssText: '' });
  if (editor) { mmLast.length = 0; renderPreview(); }
}
mq.addEventListener('change', applyTheme);
function setTheme(t) { S.prefs.theme = t; applyTheme(); savePrefs(); }
function cycleTheme() { const o = ['auto', 'light', 'dark']; setTheme(o[(o.indexOf(S.prefs.theme) + 1) % 3]); }

/* ---------- Toast (undo) ---------- */
let toastT = 0;
function toast(msg, undo) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button class="btn-link" id="toastUndo">Undo</button>' : '');
  t.hidden = false;
  if (undo) $('#toastUndo').onclick = () => { t.hidden = true; undo(); };
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 6000);
}

/* ---------- Tabs ---------- */
function setTab(t) {
  S.tab = t;
  $$('[data-tab]').forEach(b => { b.classList.toggle('on', b.dataset.tab === t); b.setAttribute('aria-selected', b.dataset.tab === t); });
  $('#viewNotes').hidden = t !== 'notes';
  $('#viewProjects').hidden = t !== 'projects';
  document.body.dataset.tab = t;
  renderSidebar(); renderTitle(); renderProjSel();
  if (t === 'projects') renderBoard(); else if (editor) editor.resize();
  saveUI();
}

/* ---------- Sidebar ---------- */
let sbFilter = '';
function fmtDate(ts) {
  const d = new Date(ts), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { day: '2-digit', month: 'short' });
}
function renderSidebar() {
  const list = $('#sbList'); if (!list) return;
  // don't rebuild the list under an inline rename in progress (it would lose the text box)
  if ((renaming || renamingProj) && document.activeElement && document.activeElement.matches('.sb-rename')) return;
  const q = sbFilter.toLowerCase();
  if (S.tab === 'notes') {
    $('#sbSearch').placeholder = 'Search notes';
    const items = S.notes.filter(n => !q || n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q)).sort((a, b) => b.updated - a.updated);
    list.innerHTML = `<div class="sb-group">Notes <span class="sb-count">${S.notes.length}</span></div>` + (items.map(n => {
      const first = n.content.slice(0, 400).split('\n').find(l => l.trim()) || 'No additional text';
      const pj = n.projectId && S.projects.find(p => p.id === n.projectId);
      return `<div class="sb-item ${n.id === S.current ? 'sel' : ''}" data-note="${n.id}" role="button" tabindex="0" title="${esc(n.title || 'Untitled')}">
        <span class="sb-icon">${I.doc}</span>
        <span class="sb-text">${renaming === n.id ? `<input class="sb-rename" data-rename-note="${n.id}" value="${esc(n.title)}" aria-label="New name" spellcheck="false" autocomplete="off">` : `<span class="sb-title">${esc(n.title || 'Untitled')}</span>`}<span class="sb-sub"><b>${fmtDate(n.updated)}</b>${pj ? `<span class="sb-proj">${esc(pj.name)}</span>` : ''} ${esc(first.trim().slice(0, 60))}</span></span></div>`;
    }).join('') || '<div class="sb-empty">No notes found</div>');
    $('#sbNew').title = 'New note (' + ALT + 'N)';
  } else {
    $('#sbSearch').placeholder = 'Search projects';
    const items = S.projects.filter(p => !q || p.name.toLowerCase().includes(q) || p.tasks.some(t => t.text.toLowerCase().includes(q)));
    list.innerHTML = `<div class="sb-group">Projects <span class="sb-count">${S.projects.length}</span></div>` + (items.map(p => {
      const done = p.tasks.filter(t => t.status === 'done').length, open = p.tasks.length - done;
      return `<div class="sb-item ${p.id === selProject ? 'sel' : ''}" data-proj="${p.id}" role="button" tabindex="0" title="${esc(p.name)} · drag to reorder" draggable="${renamingProj === p.id ? 'false' : 'true'}">
        <span class="sb-icon">${I.folder}</span>
        <span class="sb-text">${renamingProj === p.id ? `<input class="sb-rename" data-rename-proj="${p.id}" value="${esc(p.name)}" aria-label="New project name" spellcheck="false" autocomplete="off">` : `<span class="sb-title">${esc(p.name)}</span>`}<span class="sb-sub">${done}/${p.tasks.length} done</span></span>
        <span class="sb-badge" title="${open} open task${open === 1 ? '' : 's'}">${open}</span></div>`;
    }).join('') || '<div class="sb-empty">No projects found</div>');
    $('#sbNew').title = 'New project';
  }
}

/* ---------- Notes: Ace editor ---------- */
let editor = null, Range = null, UndoManager = null;
const sessions = new Map();
let problems = [], custom = [];
function setupAce() {
  ace.config.set('basePath', STATIC + '/vendor/ace');
  modelist = ace.require('ace/ext/modelist');
  Range = ace.require('ace/range').Range;
  UndoManager = ace.require('ace/undomanager').UndoManager;
  ace.require('ace/ext/language_tools');
  // Like the prototype: in the live popup, Enter on a suggestion equal to the typed word is a
  // newline (so "main" + Enter doesn't expand the main snippet). Ctrl+Space / Tab still insert it.
  // Must be patched before ace.edit(), which creates the Autocomplete instance.
  ace.require('ace/autocomplete').Autocomplete.prototype.commands.Return = ed => {
    const c = ed.completer, it = c.popup && c.popup.getData(c.popup.getRow());
    if (c.autoShown && it && (it.caption || it.value) === (c.completions && c.completions.filterText)) { c.detach(); return false; }
    return c.insertMatch();
  };
  editor = ace.edit('ace', {
    theme: { cssClass: 'ace-klout', isDark: isDark(), cssText: '' },
    fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, ui-monospace, monospace',
    fontSize: S.prefs.fontSize,
    enableBasicAutocompletion: true, enableLiveAutocompletion: true, enableSnippets: true,
    liveAutocompletionThreshold: 2,
    highlightActiveLine: true, showPrintMargin: false, animatedScroll: false, fadeFoldWidgets: false,
    scrollPastEnd: 0.5, displayIndentGuides: true, showFoldWidgets: true
  });
  editor.renderer.$cursorLayer.setBlinking(false);

  editor.renderer.setScrollMargin(8, 8, 0, 0);
  editor.renderer.setPadding(12);
  editor.container.setAttribute('aria-label', 'Note content');
  editor.textInput.getElement().setAttribute('aria-label', 'Note content');

  // Go snippets on top of Ace's own
  const sm = ace.require('ace/snippets').snippetManager;
  sm.register(sm.parseSnippetFile([
    'snippet iferr', '\tif err != nil {', '\t\treturn ${1:err}', '\t}',
    'snippet main', '\tpackage main', '\t', '\tfunc main() {', '\t\t${1}', '\t}',
    'snippet fori', '\tfor ${1:i} := 0; ${1:i} < ${2:n}; ${1:i}++ {', '\t\t${3}', '\t}',
    'snippet handler', '\tfunc ${1:handler}(w http.ResponseWriter, r *http.Request) {', '\t\t${2}', '\t}'
  ].join('\n')), 'golang');

  // Ctrl+K belongs to the palette (Ace binds it to "find next"); F3 / Shift+F3 instead
  editor.commands.bindKey('Ctrl-K', null);
  editor.commands.bindKey('Ctrl-Shift-K', null);
  editor.commands.bindKey('F3', 'findnext');
  editor.commands.bindKey('Shift-F3', 'findprevious');
  const cmd = (name, key, exec) => editor.commands.addCommand({ name, bindKey: { win: key, mac: key }, exec, readOnly: true });
  cmd('find', 'Ctrl-F', openFind);
  cmd('knPalette', 'Ctrl-K', openPalette);
  cmd('knSave', 'Ctrl-S', saveNow);
  cmd('knNotes', 'Alt-1', () => setTab('notes'));
  cmd('knProjects', 'Alt-2', () => setTab('projects'));
  cmd('knNew', 'Alt-N', () => newNote());
  cmd('knWrap', 'Alt-Z', toggleWrap);
  cmd('knMdWide', 'Alt-W', () => { if (isMd()) toggleMdWide(); });

  editor.on('changeSelection', queueStatus);
  editor.on('blur', () => { if (hasPending()) flush(); });
  $('#editor').addEventListener('click', e => { if (e.target.closest('.ace_gutter-cell.ace_error, .ace_gutter-cell.ace_warning')) S.prefs.problems || togglePanel(true); });
}
function createSession(n) {
  const id = n.id;
  // newLineMode 'unix': pasted Windows text (CRLF) is stored with plain \n line endings
  const sess = ace.createEditSession(n.content.replace(/\r\n?/g, '\n'), 'ace/mode/text');
  sess.setNewLineMode('unix');
  sess.setUseWorker(false);
  sess.on('change', () => queueEdit(id));
  sess.on('changeMode', () => { hookWorker(sess); if (sess === editor.session) runLint(); });
  sess.on('changeScrollTop', () => { if (sess === editor.session) syncPreviewScroll(); });
  sessions.set(id, sess);
  return sess;
}
function hookWorker(sess) {
  const w = sess.$worker; if (!w || w.knHooked) return;
  w.knHooked = true;
  // Ace's own listener runs first and sets the worker's annotations; this one merges in ours.
  w.on('annotate', e => { sess.knWorker = e.data || []; if (sess === editor.session) applyAnnotations(); });
  w.on('terminate', () => { sess.knWorker = []; });
}
function applySessionPrefs(sess) {
  sess.setTabSize(S.prefs.tabSize); sess.setUseSoftTabs(S.prefs.softTabs); sess.setUseWrapMode(S.prefs.wrap);
}
function applyMode(sess, m) { if (sess.$modeId !== 'ace/mode/' + m) sess.setMode('ace/mode/' + m); }
let editQ = new Set(), sbT = 0, lintT = 0;
function queueEdit(id) {
  if (editQ.has(id)) return;
  editQ.add(id);
  queueMicrotask(() => { editQ.delete(id); commitEdit(id); });
}
function commitEdit(id) {
  const n = noteById(id), sess = sessions.get(id); if (!n || !sess) return;
  const v = sess.getValue(); if (v === n.content) return;
  n.content = v; n.updated = now(); markNote(n);
  if (id !== S.current) return;
  renderPreview(); queueStatus();
  clearTimeout(lintT); lintT = setTimeout(runLint, 300);
  clearTimeout(sbT); sbT = setTimeout(() => { renderSidebar(); renderLangSelect(); const s = $('#tbSub'); if (s) s.textContent = 'Edited ' + fmtDate(n.updated); }, 400);
}
function runLint() {
  clearTimeout(lintT);
  const n = curNote(); if (!n || !editor) return;
  const m = modeOf(n); applyMode(editor.session, m);
  custom = S.prefs.lint ? lint(editor.session.getValue(), m) : [];
  applyAnnotations();
}
function applyAnnotations() {
  const sess = editor.session, m = modeOf(curNote() || {});
  // Ace's own checkers also report style warnings (missing semicolons, …); keep only their errors
  const w = S.prefs.lint ? (sess.knWorker || []).filter(a => a.type === 'error') : [];
  const c = m === 'json' && w.some(a => a.type === 'error') ? custom.filter(a => !a.json) : custom;
  problems = w.concat(c).sort((a, b) => a.row - b.row || SEV[a.type] - SEV[b.type]);
  sess.setAnnotations(problems);
  renderProblems(); queueStatus();
}
function renderTitle() {
  const t = $('#tbTitle'); if (!t) return;
  if (S.tab === 'notes') {
    const n = curNote();
    t.innerHTML = `<input id="titleInput" class="title-input" value="${esc(n ? n.title : '')}" spellcheck="false" autocomplete="off" aria-label="Note title" placeholder="Untitled"><span class="tb-sub" id="tbSub">${n ? 'Edited ' + fmtDate(n.updated) : ''}</span>`;
    const ti = $('#titleInput');
    ti.oninput = () => { const n = curNote(); if (n) setNoteTitle(n, ti.value); };
    ti.onkeydown = e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); editor.focus(); } };
  } else {
    const total = S.projects.reduce((a, p) => a + p.tasks.length, 0), done = S.projects.reduce((a, p) => a + p.tasks.filter(t => t.status === 'done').length, 0);
    t.innerHTML = `<span class="title-static">Projects</span><span class="tb-sub">${done} of ${total} tasks done</span>`;
  }
}
function renderProjSel() {
  const sel = $('#projSel'), n = curNote(); if (!sel || !n) return;
  if (n.projectId && !S.projects.some(p => p.id === n.projectId)) n.projectId = null;
  sel.innerHTML = '<option value="">No project</option>' + S.projects.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  sel.value = n.projectId || '';
  $('#btnProjLink').hidden = !n.projectId;
}
let langBuilt = false;
function renderLangSelect() {
  const sel = $('#langSel'), n = curNote(); if (!sel || !n || !modelist) return;
  if (!langBuilt) {
    langBuilt = true;
    sel.innerHTML = '<option value="auto"></option>' + modelist.modes.slice().sort((a, b) => a.caption.localeCompare(b.caption)).map(m => `<option value="${m.name}">${esc(m.caption)}</option>`).join('');
  }
  sel.options[0].textContent = 'Auto · ' + modeName(detectLang(n.title, n.content));
  sel.value = n.lang && modeInfo(n.lang) ? n.lang : 'auto';
}
function setLang(m) { const n = curNote(); if (!n) return; n.lang = m; markNote(n); runLint(); renderLangSelect(); renderPreview(); }
function applyEditorPrefs() {
  if (editor) { editor.setFontSize(S.prefs.fontSize); applySessionPrefs(editor.session); }
  $('#btnWrap').classList.toggle('on', S.prefs.wrap);
  document.body.classList.toggle('no-sidebar', !S.prefs.sidebar);
  renderSettings();
}
function renderSettings() {
  $$('[data-indent]').forEach(b => b.classList.toggle('on', (b.dataset.indent === 'spaces') === S.prefs.softTabs));
  $('#optTab').value = S.prefs.tabSize; $('#optFont').value = S.prefs.fontSize;
  $('#optWrap').checked = S.prefs.wrap; $('#optLint').checked = S.prefs.lint;
}
function setPref(k, v) { S.prefs[k] = v; applyEditorPrefs(); savePrefs(); queueStatus(); if (k === 'lint') { editor.session.setUseWorker(v); hookWorker(editor.session); runLint(); } }
function toggleWrap() { setPref('wrap', !S.prefs.wrap); }
function openNote(id, focus) {
  const n = noteById(id); if (!n) return;
  const prev = editor.session;
  S.current = id; saveUI();
  const sess = sessions.get(id) || createSession(n);
  if (prev !== sess) prev.setUseWorker(false);
  applySessionPrefs(sess);
  applyMode(sess, modeOf(n));
  editor.setSession(sess);
  sess.setUseWorker(S.prefs.lint); hookWorker(sess);
  mmLast.length = 0;
  renderTitle(); renderLangSelect(); renderProjSel(); runLint(); renderPreview(); renderSidebar();
  closeMobileSidebar();
  if (focus) editor.focus();
}
function blankNote(projectId) { const t = now(); return { id: newId('n'), title: 'Untitled.txt', lang: 'auto', projectId: projectId || null, content: '', created: t, updated: t }; }
function newNote(projectId) {
  const n = blankNote(typeof projectId === 'string' ? projectId : null);
  S.notes.unshift(n); markNote(n, true);
  setTab('notes'); openNote(n.id);
  const ti = $('#titleInput'); ti.focus(); ti.setSelectionRange(0, ti.value.lastIndexOf('.') > 0 ? ti.value.lastIndexOf('.') : ti.value.length);
}
function deleteNote(id) {
  const idx = S.notes.findIndex(n => n.id === id); if (idx < 0) return;
  const [n] = S.notes.splice(idx, 1); markDeleted(n.id);
  if (!S.notes.length) { const b = blankNote(); S.notes.push(b); markNote(b, true); }
  if (S.current === id) openNote(S.notes.slice().sort((a, b) => b.updated - a.updated)[0].id);
  else renderSidebar();
  if (S.tab === 'projects') renderBoard();
  toast(`Deleted “${n.title || 'Untitled'}”`, () => {
    if (n.projectId && !S.projects.some(p => p.id === n.projectId)) n.projectId = null;
    S.notes.splice(Math.min(idx, S.notes.length), 0, n); markNote(n, true);
    if (S.tab === 'notes') openNote(n.id); else { renderBoard(); renderSidebar(); }
  });
}
function setNoteTitle(n, title) {
  n.title = title; n.updated = now(); markNote(n);
  if (n.id === S.current) {
    const ti = $('#titleInput'); if (ti && ti.value !== title) ti.value = title;
    runLint(); renderLangSelect(); renderPreview();
  }
  renderSidebar(); if (S.tab === 'projects') renderBoard();
}
function setNoteProject(n, pid) {
  n.projectId = pid || null; markNote(n);
  renderProjSel(); renderSidebar(); if (S.tab === 'projects') renderBoard();
}
function duplicateNote(id) {
  const src = noteById(id); if (!src) return;
  const t = now(), dot = src.title.lastIndexOf('.');
  const title = dot > 0 ? src.title.slice(0, dot) + ' copy' + src.title.slice(dot) : (src.title || 'Untitled') + ' copy';
  const content = id === S.current && editor ? editor.getValue() : src.content;
  const n = { id: newId('n'), title, lang: src.lang, projectId: src.projectId || null, content, created: t, updated: t };
  S.notes.unshift(n); markNote(n, true);
  if (S.tab === 'projects') { renderBoard(); renderSidebar(); } else openNote(n.id);
  toast(`Duplicated as “${title}”`);
}

/* ---------- Project actions (board header, sidebar right-click) ---------- */
function deleteProject(pid) {
  const i = S.projects.findIndex(p => p.id === pid); if (i < 0) return;
  const [p] = S.projects.splice(i, 1);
  if (selProject === pid) selProject = null;
  const linked = S.notes.filter(n => n.projectId === p.id); linked.forEach(n => { n.projectId = null; markNote(n); });
  boardChanged(); renderProjSel();
  toast(`Deleted “${p.name}”`, () => { S.projects.splice(Math.min(i, S.projects.length), 0, p); linked.forEach(n => { if (noteById(n.id)) { n.projectId = p.id; markNote(n); } }); boardChanged(); renderProjSel(); });
}
function duplicateProject(pid) {
  const src = S.projects.find(p => p.id === pid); if (!src) return;
  const p = { id: newId('p'), name: src.name + ' copy', memo: src.memo || '', tasks: src.tasks.map(t => ({ id: newId('t'), text: t.text, status: t.status })) };
  S.projects.splice(S.projects.indexOf(src) + 1, 0, p); selProject = p.id;
  boardChanged(); renderProjSel(); if (S.tab === 'projects') scrollToProject(p.id);
  toast(`Duplicated as “${p.name}”`);
}
function moveProject(pid, d) {
  const i = S.projects.findIndex(p => p.id === pid), j = i + d; if (i < 0 || j < 0 || j >= S.projects.length) return;
  const [p] = S.projects.splice(i, 1); S.projects.splice(j, 0, p); boardChanged(); renderProjSel();
}
function setTasksStatus(pid, from, to) {
  const p = S.projects.find(x => x.id === pid); if (!p) return;
  const hit = p.tasks.filter(t => from === '*' ? t.status !== to : t.status === from); if (!hit.length) return toast('Nothing to change');
  const before = hit.map(t => [t, t.status]); hit.forEach(t => { t.status = to; }); boardChanged();
  toast(`${to === 'done' ? 'Completed' : 'Reopened'} ${hit.length} task${hit.length === 1 ? '' : 's'}`, () => { before.forEach(([t, s]) => { t.status = s; }); boardChanged(); });
}
function clearDone(pid) {
  const p = S.projects.find(x => x.id === pid); if (!p) return;
  const old = p.tasks.slice(), n = old.filter(t => t.status === 'done').length; if (!n) return toast('No done tasks');
  p.tasks = p.tasks.filter(t => t.status !== 'done'); boardChanged();
  toast(`Removed ${n} done task${n === 1 ? '' : 's'}`, () => { p.tasks = old; boardChanged(); });
}
function newNoteInProject(pid) { newNote(pid); }

/* ---------- Inline rename in the sidebar ---------- */
let renaming = null, renamingProj = null;
function startRenameProject(pid) {
  if (!S.projects.some(p => p.id === pid)) return;
  if (S.tab !== 'projects') setTab('projects');
  if (innerWidth <= 820) document.body.classList.add('sb-open');
  else if (!S.prefs.sidebar) { S.prefs.sidebar = true; applyEditorPrefs(); savePrefs(); }
  renamingProj = pid; renderSidebar();
  const inp = $(`[data-rename-proj="${pid}"]`); if (!inp) { renamingProj = null; return; }
  inp.scrollIntoView({ block: 'nearest' }); inp.focus(); inp.select();
}
function endRenameProject(save) {
  const inp = $('.sb-rename[data-rename-proj]'), pid = renamingProj; renamingProj = null;
  const p = S.projects.find(x => x.id === pid), v = inp ? inp.value.trim() : '';
  if (save && p && v && v !== p.name) { p.name = v; boardChanged(); renderProjSel(); return; }
  renderSidebar();
}
function startRename(id) {
  const n = noteById(id); if (!n) return;
  if (S.tab !== 'notes') setTab('notes');
  if (innerWidth <= 820) document.body.classList.add('sb-open'); // phones: open the drawer so the field is visible
  else if (!S.prefs.sidebar) { S.prefs.sidebar = true; applyEditorPrefs(); savePrefs(); }
  renaming = id; renderSidebar();
  const inp = $(`[data-rename-note="${id}"]`); if (!inp) { renaming = null; return; }
  inp.scrollIntoView({ block: 'nearest' }); inp.focus();
  const dot = inp.value.lastIndexOf('.'); inp.setSelectionRange(0, dot > 0 ? dot : inp.value.length); // keep the extension
}
function endRename(save) {
  const inp = $('.sb-rename'), id = renaming; renaming = null;
  if (save && inp) { const n = noteById(id), v = inp.value.trim(); if (n && v && v !== n.title) { setNoteTitle(n, v); return; } }
  renderSidebar();
}

/* ---------- Right-click menu for notes (sidebar, project boards) ---------- */
let ctxId = null;
function openNoteMenu(id, x, y) {
  const n = noteById(id); if (!n) return;
  ctxKind = 'note'; ctxId = id; $('#palette').hidden = true; $('#settingsPop').hidden = true;
  const item = (act, label, icon, extra = '') => `<button class="ctx-item ${extra}" role="menuitem" data-ctx="${act}">${icon ? I[icon] : '<span class="ctx-sp"></span>'}<span>${label}</span></button>`;
  const proj = (pid, name) => `<button class="ctx-item" role="menuitemradio" aria-checked="${(n.projectId || '') === pid}" data-ctx="proj" data-pid="${pid}">${(n.projectId || '') === pid ? I.check : '<span class="ctx-sp"></span>'}<span>${esc(name)}</span></button>`;
  const m = $('#ctxMenu');
  m.innerHTML = `<div class="ctx-h" title="${esc(n.title)}">${esc(n.title || 'Untitled')}</div>` +
    item('open', 'Open', 'doc') + item('rename', 'Rename', 'compose') + item('duplicate', 'Duplicate', 'plus') + item('download', 'Download', 'download') + item('copy', 'Copy contents', '') +
    `<div class="ctx-sep"></div><div class="ctx-h2">Project</div><div class="ctx-projs">` + proj('', 'No project') + S.projects.map(p => proj(p.id, p.name)).join('') + `</div>` +
    item('newproj', 'New project from this note…', 'plus') +
    `<div class="ctx-sep"></div>` + item('delete', 'Delete', 'trash', 'ctx-danger');
  placeMenu(m, x, y);
}
function placeMenu(m, x, y) {
  m.hidden = false;
  const W = m.offsetWidth, H = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(x, innerWidth - W - 6)) + 'px';
  m.style.top = Math.max(6, Math.min(y, innerHeight - H - 6)) + 'px';
  const first = $('.ctx-item', m); if (first) first.focus();
}
let ctxKind = 'note';
function openProjectMenu(pid, x, y) {
  const p = S.projects.find(q => q.id === pid); if (!p) return;
  ctxKind = 'proj'; ctxId = pid; $('#palette').hidden = true; $('#settingsPop').hidden = true;
  const i = S.projects.indexOf(p), open = p.tasks.filter(t => t.status !== 'done').length, done = p.tasks.length - open;
  const notes = S.notes.filter(n => n.projectId === pid).length;
  const item = (act, label, icon, extra = '', dis = false) => `<button class="ctx-item ${extra}" role="menuitem" data-ctx="${act}"${dis ? ' disabled aria-disabled="true"' : ''}>${icon ? I[icon] : '<span class="ctx-sp"></span>'}<span>${label}</span></button>`;
  const m = $('#ctxMenu');
  m.innerHTML = `<div class="ctx-h" title="${esc(p.name)}">${esc(p.name)}</div>` +
    item('p-open', 'Show on board', 'folder') + item('p-rename', 'Rename', 'compose') + item('p-dup', 'Duplicate', 'plus') +
    `<div class="ctx-sep"></div>` + item('p-note', 'New note in project', 'doc') + item('p-upload', 'Upload files into project…', 'upload') +
    `<div class="ctx-sep"></div><div class="ctx-h2">Tasks · ${open} open, ${done} done</div>` +
    item('p-alldone', 'Mark all done', 'check', '', !open) + item('p-reopen', 'Reopen all', 'circ', '', !done) + item('p-clear', 'Clear done tasks', 'x', '', !done) +
    `<div class="ctx-sep"></div>` + item('p-up', 'Move up', 'left', 'ctx-rot', i === 0) + item('p-down', 'Move down', 'right', 'ctx-rot', i === S.projects.length - 1) +
    `<div class="ctx-sep"></div>` + item('p-del', `Delete project${notes ? ` (unlinks ${notes} note${notes === 1 ? '' : 's'})` : ''}`, 'trash', 'ctx-danger');
  placeMenu(m, x, y);
}
function closeNoteMenu(refocus) {
  const m = $('#ctxMenu'); if (m.hidden) return; m.hidden = true;
  if (refocus) { const r = $(ctxKind === 'proj' ? `#sbList [data-proj="${ctxId}"]` : `#sbList [data-note="${ctxId}"]`); if (r) r.focus(); }
}
async function runProjectMenu(act) {
  const pid = ctxId;
  switch (act) {
    case 'p-open': selProject = pid; setTab('projects'); renderBoard(); scrollToProject(pid); closeMobileSidebar(); return;
    case 'p-rename': return startRenameProject(pid);
    case 'p-dup': return duplicateProject(pid);
    case 'p-note': return newNoteInProject(pid);
    case 'p-upload': uploadTarget = pid; return pickFiles();
    case 'p-alldone': return setTasksStatus(pid, '*', 'done');
    case 'p-reopen': return setTasksStatus(pid, 'done', 'todo');
    case 'p-clear': return clearDone(pid);
    case 'p-up': return moveProject(pid, -1);
    case 'p-down': return moveProject(pid, 1);
    case 'p-del': return deleteProject(pid);
  }
}
async function runNoteMenu(btn) {
  if (btn.disabled) return;
  if (ctxKind === 'proj') { closeNoteMenu(false); return runProjectMenu(btn.dataset.ctx); }
  const id = ctxId, n = noteById(id), act = btn.dataset.ctx; closeNoteMenu(false); if (!n) return;
  switch (act) {
    case 'open': return openLinkedNote(id);
    case 'rename': return startRename(id);
    case 'duplicate': return duplicateNote(id);
    case 'download': return downloadNote(id);
    case 'copy': {
      const text = id === S.current && editor ? editor.getValue() : n.content;
      try { await navigator.clipboard.writeText(text); toast('Copied to clipboard'); } catch (e) { toast("Couldn't copy (clipboard blocked)"); }
      return;
    }
    case 'proj': {
      const was = n.projectId || null, pid = btn.dataset.pid || null; if (was === pid) return;
      setNoteProject(n, pid);
      const p = pid && S.projects.find(x => x.id === pid);
      return toast(p ? `Moved to “${p.name}”` : 'Removed from project', () => { if (noteById(id) && (!was || S.projects.some(x => x.id === was))) setNoteProject(n, was); });
    }
    case 'newproj': {
      const name = (n.title || 'Untitled').replace(/\.[^.]+$/, '') || 'Untitled project';
      const p = { id: newId('p'), name, memo: '', tasks: [] }; S.projects.push(p); saveProjects();
      setNoteProject(n, p.id); return toast(`Created project “${name}”`);
    }
    case 'delete': return deleteNote(id);
  }
}
function initNoteMenu() {
  const m = $('#ctxMenu');
  // sidebar rows + project board note rows; Android long-press also fires contextmenu
  const ROWS = '#sbList [data-note], .pn-row [data-open-note], #sbList [data-proj], .proj-h';
  const openFor = (row, x, y) => {
    if (row.dataset.proj || row.matches('.proj-h')) openProjectMenu(row.dataset.proj || row.closest('[data-pid]').dataset.pid, x, y);
    else openNoteMenu(row.dataset.note || row.dataset.openNote, x, y);
  };
  document.addEventListener('contextmenu', e => {
    const row = e.target.closest(ROWS);
    if (!row || e.target.closest('.sb-rename, input, textarea')) return;
    e.preventDefault();
    openFor(row, e.clientX, e.clientY);
  });
  // keyboard: Shift+F10 or the Menu key on a focused row
  document.addEventListener('keydown', e => {
    if (!(e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) return;
    const row = document.activeElement && document.activeElement.closest && document.activeElement.closest('#sbList [data-note], [data-open-note], #sbList [data-proj]');
    if (!row) return; e.preventDefault();
    const r = row.getBoundingClientRect(); openFor(row, r.left + 24, r.bottom);
  });
  m.addEventListener('click', e => { const b = e.target.closest('[data-ctx]'); if (b) runNoteMenu(b); });
  m.addEventListener('keydown', e => {
    const items = $$('.ctx-item:not(:disabled)', m), i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); closeNoteMenu(true); }
  });
  document.addEventListener('mousedown', e => { if (!m.hidden && !m.contains(e.target)) closeNoteMenu(false); }, true);
  addEventListener('resize', () => closeNoteMenu(false));
  $('#sbList').addEventListener('scroll', () => closeNoteMenu(false));
  // inline rename: Enter saves, Esc cancels, leaving the field saves
  const sb = $('#sbList');
  const end = save => (renamingProj ? endRenameProject : endRename)(save);
  sb.addEventListener('keydown', e => {
    if (!e.target.matches('.sb-rename')) return;
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); end(true); }
    else if (e.key === 'Escape') { e.preventDefault(); end(false); }
  }, true);
  sb.addEventListener('focusout', e => { if (e.target.matches('.sb-rename') && (renaming || renamingProj)) setTimeout(() => { if (renaming || renamingProj) end(true); }, 0); });
  sb.addEventListener('click', e => { if (e.target.matches('.sb-rename')) e.stopPropagation(); }, true);
  // F2 renames the focused sidebar note or project
  sb.addEventListener('keydown', e => {
    if (e.key !== 'F2') return;
    const r = e.target.closest('[data-note], [data-proj]'); if (!r) return;
    e.preventDefault(); r.dataset.note ? startRename(r.dataset.note) : startRenameProject(r.dataset.proj);
  });
}

function openFind() {
  setTab('notes');
  if (mdView() === 'preview' && isMd()) setMdView(phone.matches ? 'edit' : 'split');
  ace.require('ace/ext/searchbox').Search(editor, true);
}
function saveNow() { flush().then(() => { if (syncState === 'saved') toast('All changes saved'); }); }
function gotoProblem(row, col) { editor.focus(); editor.gotoLine(row + 1, col || 0, false); editor.scrollToLine(row, true, false); }

/* ---------- Status bar + problems ---------- */
let statusQ = false;
function queueStatus() { if (statusQ) return; statusQ = true; queueMicrotask(() => { statusQ = false; renderStatus(); }); }
function renderStatus() {
  const el = $('#status'), n = curNote(); if (!el || !n || !editor) return;
  const c = editor.getCursorPosition(), sel = editor.session.getTextRange(editor.getSelectionRange()).length;
  const e = problems.length;
  el.innerHTML = `<button class="st-item st-prob ${e ? 'has-err' : ''}" id="stProb" title="Toggle problems" aria-label="${e} errors">${I.err}<span>${e}</span></button>
    <span class="st-item">Ln ${c.row + 1}, Col ${c.column + 1}${sel ? ` (${sel} selected)` : ''}</span>
    <span class="st-sep"></span>
    <span class="st-item st-hide-sm">${n.content.length} chars · ${editor.session.getLength()} lines</span>
    <button class="st-item" id="stIndent" title="Toggle tabs/spaces">${S.prefs.softTabs ? 'Spaces' : 'Tab Size'}: ${S.prefs.tabSize}</button>
    <span class="st-item st-hide-sm">UTF-8</span><span class="st-item st-hide-sm">LF</span>
    <button class="st-item st-lang" id="stLang" title="Change language">${esc(modeName(modeOf(n)))}</button>
    <span class="st-item st-saved" id="stSaved"></span>`;
  setSync(syncState);
}
function renderProblems() {
  const el = $('#problems'); if (!el) return;
  const was = el.hidden;
  el.hidden = !S.prefs.problems || !problems.length;
  el.innerHTML = `<div class="pr-head">Problems <span class="pr-count">${problems.length}</span><button class="icon-btn sm" id="prClose" title="Hide" aria-label="Hide problems">${I.x}</button></div>` +
    problems.slice(0, 200).map(p => `<button class="pr-row pr-${p.type}" data-row="${p.row}" data-col="${p.column || 0}"><span class="pr-ic">${p.type === 'error' ? I.err : p.type === 'warning' ? I.warn : I.info}</span><span class="pr-msg">${esc(p.text)}</span><span class="pr-ln">Ln ${p.row + 1}</span></button>`).join('');
  if (was !== el.hidden && editor) editor.resize();
}
function togglePanel(on) { S.prefs.problems = on; renderProblems(); savePrefs(); }

/* ---------- Markdown live preview (+ Mermaid) ---------- */
const modeCache = {}, modeLoading = {};
function fenceMode(l) {
  l = (l || '').toLowerCase(); if (!l || !modelist) return null;
  const m = FENCE_ALIAS[l] || (modeInfo(l) ? l : modelist.getModeForPath('x.' + l).name);
  return m && m !== 'text' && modeInfo(m) ? m : null;
}
function hlBlock(code, m) {
  if (!modeCache[m] && !modeLoading[m]) {
    // the callback runs synchronously if the mode is already loaded, async otherwise
    let sync = true;
    modeLoading[m] = true;
    ace.config.loadModule('ace/mode/' + m, mod => { if (mod && mod.Mode) { modeCache[m] = new mod.Mode(); if (!sync) renderPreview(); } });
    sync = false;
  }
  const mode = modeCache[m];
  if (!mode) return esc(code);
  const tk = mode.getTokenizer(); let state = 'start';
  return code.split('\n').map(line => {
    const r = tk.getLineTokens(line, state); state = r.state;
    return r.tokens.map(t => t.type === 'text' ? esc(t.value) : `<span class="${t.type.split('.').map(c => 'ace_' + c).join(' ')}">${esc(t.value)}</span>`).join('');
  }).join('\n');
}
const safeUrl = u => /^(https?:|mailto:|#|\/(?!\/))/i.test(u);
/* ---------- LaTeX math ($…$, $$…$$) via KaTeX, loaded only when a note has math ---------- */
let katexState = 0; const mathCache = new Map();
function loadKatex() {
  if (katexState) return; katexState = 1;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = STATIC + '/vendor/katex/katex.min.css'; document.head.appendChild(l);
  const s = document.createElement('script'); s.src = STATIC + '/vendor/katex/katex.min.js';
  s.onload = () => { katexState = window.katex ? 2 : -1; renderPreview(); };
  s.onerror = () => { katexState = -1; renderPreview(); };
  document.head.appendChild(s);
}
function mathHTML(tex, display) {
  if (katexState !== 2) { loadKatex(); return `<span class="md-math-src${display ? ' md-math-d' : ''}">${esc(display ? '$$' + tex + '$$' : '$' + tex + '$')}</span>`; }
  const key = (display ? 'D' : 'I') + tex;
  let h = mathCache.get(key);
  if (h == null) {
    try { h = window.katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', trust: false, output: 'html', maxExpand: 500 }); }
    catch (e) { h = `<span class="md-math-err" title="${esc(String(e.message || e))}">${esc(tex)}</span>`; }
    if (mathCache.size > 2000) mathCache.clear();
    mathCache.set(key, h);
  }
  return h;
}
// Pull math out of a line before other Markdown rules run (so _ * | inside formulas stay intact).
// Rules as in Pandoc: an opening $ is followed by a non-space, the closing $ follows a non-space and
// isn't followed by a digit, so prices like "$20k ... $60k" stay plain text. \$ is a literal dollar.
function extractMath(s, keep) {
  let out = '', i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '$') { out += '$'; i += 2; continue; }
    if (ch === '$' && s[i + 1] === '$') {
      const j = s.indexOf('$$', i + 2);
      if (j > i + 2) { out += keep(s.slice(i + 2, j), true); i = j + 2; continue; }
    }
    if (ch === '$' && s[i + 1] && !/\s/.test(s[i + 1]) && s[i + 1] !== '$') {
      let j = i + 1, found = -1;
      while ((j = s.indexOf('$', j + 1)) > 0) {
        if (s[j - 1] === '\\') continue;
        if (/\s/.test(s[j - 1]) || /\d/.test(s[j + 1] || '')) continue;
        found = j; break;
      }
      if (found > 0) { out += keep(s.slice(i + 1, found), false); i = found + 1; continue; }
    }
    out += ch; i++;
  }
  return out;
}
function mdInline(s) {
  const codes = [], maths = [];
  s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  if (s.includes('$')) s = extractMath(s, (tex, d) => { maths.push(mathHTML(tex, d)); return '\u0001' + (maths.length - 1) + '\u0001'; });
  s = esc(s)
    .replace(/!\[([^\]]*)\]\(([^)\s]*)\)/g, (_, a, u) => !u ? `<span class="md-uploading">${a}</span>` : safeUrl(u) ? `<img alt="${a}" src="${u}" loading="lazy" title="Click to enlarge">` : a)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => safeUrl(u) ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>` : t)
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`).replace(/\u0001(\d+)\u0001/g, (_, i) => maths[+i]);
}
function mdList(lines, i) {
  const base = lines[i].match(/^\s*/)[0].length; const ordered = /^\s*\d/.test(lines[i]); let html = '';
  while (i < lines.length) {
    const l = lines[i]; const m = l.match(/^(\s*)([-*+]|\d+[.)])\s+([\s\S]*)$/);
    if (!m) { if (l.trim() && /^\s+/.test(l) && html) { html = html.replace(/<\/li>$/, ' ' + mdInline(l.trim()) + '</li>'); i++; continue; } break; }
    const ind = m[1].length;
    if (ind < base) break;
    if (ind > base) { const r = mdList(lines, i); if (r.next <= i) break; html = html.replace(/<\/li>$/, r.html + '</li>'); i = r.next; continue; }
    if (/^\d/.test(m[2]) !== ordered) break;
    let text = m[3], cb = ''; const t = text.match(/^\[([ xX])\]\s+(.*)$/);
    if (t) { cb = `<input type="checkbox" class="md-task" data-line="${i}" ${t[1] !== ' ' ? 'checked' : ''} aria-label="Toggle task">`; text = t[2]; }
    html += `<li${t ? ' class="task"' : ''} data-line="${i}">${cb}${mdInline(text)}</li>`; i++;
  }
  return { html: `<${ordered ? 'ol' : 'ul'}>${html}</${ordered ? 'ol' : 'ul'}>`, next: i };
}
function mdRender(src, off = 0) {
  const lines = src.split(/\r\n?|\n|\u2028|\u2029/); let i = 0, out = ''; const para = []; let pStart = 0;
  const flushP = () => { if (para.length) { out += `<p data-line="${pStart + off}">${mdInline(para.join(' '))}</p>`; para.length = 0; } };
  const row = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
  while (i < lines.length) {
    const l = lines[i]; let m;
    if ((m = l.match(/^\s*(```|~~~)\s*([\w+#.-]*)/))) {
      flushP(); const fence = m[1], lang = m[2], s = i, buf = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) { buf.push(lines[i]); i++; }
      i++; const code = buf.join('\n');
      if (lang.toLowerCase() === 'mermaid') out += `<div class="md-mermaid" data-line="${s + off}" data-src="${esc(code)}"></div>`;
      else { const fm = fenceMode(lang); out += `<pre class="md-code" data-line="${s + off}"><code>${fm ? hlBlock(code, fm) : esc(code)}</code></pre>`; }
      continue;
    }
    if (!l.trim()) { flushP(); i++; continue; }
    // display math: "$$ … $$" on one line, or "$$" … lines … "$$"
    if (/^\s*\$\$/.test(l)) {
      const t = l.trim(), s0 = i;
      if (t.length > 4 && t.endsWith('$$') && t.indexOf('$$', 2) === t.length - 2) { flushP(); out += `<div class="md-math" data-line="${s0 + off}">${mathHTML(t.slice(2, -2), true)}</div>`; i++; continue; }
      let j = i + 1; const buf = [t.slice(2)];
      while (j < lines.length && !lines[j].trim().endsWith('$$') && j - i < 200) { buf.push(lines[j]); j++; }
      if (j < lines.length && lines[j].trim().endsWith('$$')) {
        buf.push(lines[j].trim().slice(0, -2)); flushP();
        out += `<div class="md-math" data-line="${s0 + off}">${mathHTML(buf.join('\n'), true)}</div>`; i = j + 1; continue;
      }
    }
    if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) { flushP(); const n = m[1].length; out += `<h${n} data-line="${i + off}">${mdInline(m[2])}</h${n}>`; i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flushP(); out += '<hr>'; i++; continue; }
    if (/^\s*>/.test(l)) { flushP(); const s = i, buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; } out += `<blockquote data-line="${s + off}">${mdRender(buf.join('\n'), s + off)}</blockquote>`; continue; }
    if (l.includes('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      flushP(); const head = row(l), al = row(lines[i + 1]).map(c => c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : ''); const s = i; i += 2; let body = '';
      const cell = (tag, c, k) => `<${tag}${al[k] ? ` style="text-align:${al[k]}"` : ''}>${mdInline(c)}</${tag}>`;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { body += '<tr>' + row(lines[i]).map((c, k) => cell('td', c, k)).join('') + '</tr>'; i++; }
      out += `<div class="md-table" data-line="${s + off}"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${body}</tbody></table></div>`; continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) { flushP(); const r = mdList(lines, i); if (r.next > i) { out += r.html.replace(/data-line="(\d+)"/g, (_, n) => `data-line="${+n + off}"`); i = r.next; continue; } }
    // anything else (including a list line the list parser couldn't take) is paragraph text, so i always advances
    if (!para.length) pStart = i; para.push(l.trim()); i++;
  }
  flushP(); return out;
}
let mermaidState = 0, mmSeq = 0, mmGen = 0, mmTheme = '';
const mmCache = new Map(), mmLast = [];
function loadMermaid() {
  if (mermaidState) return; mermaidState = 1;
  const s = document.createElement('script'); s.src = STATIC + '/vendor/mermaid/mermaid.min.js';
  s.onload = () => { mermaidState = window.mermaid ? 2 : -1; renderPreview(); };
  s.onerror = () => { mermaidState = -1; renderPreview(); };
  document.head.appendChild(s);
}
function mmVars(dark) {
  return dark
    ? { darkMode: true, background: '#1E1E1E', primaryColor: '#2E2E30', primaryBorderColor: '#4A4A4D', primaryTextColor: '#F2F2F7', secondaryColor: '#262628', tertiaryColor: '#232325', lineColor: '#8E8E93', textColor: '#E5E5EA', noteBkgColor: '#2A2A2C', noteBorderColor: '#4A4A4D', noteTextColor: '#E5E5EA', clusterBkg: '#232325', clusterBorder: '#3A3A3C', edgeLabelBackground: '#1E1E1E', fontSize: '13px' }
    : { darkMode: false, background: '#FFFFFF', primaryColor: '#FFFFFF', primaryBorderColor: '#C7C7CC', primaryTextColor: '#1D1D1F', secondaryColor: '#F4F4F5', tertiaryColor: '#FAFAFA', lineColor: '#8E8E93', textColor: '#1D1D1F', noteBkgColor: '#F4F4F5', noteBorderColor: '#D1D1D6', noteTextColor: '#1D1D1F', clusterBkg: '#FAFAFA', clusterBorder: '#E5E5EA', edgeLabelBackground: '#FFFFFF', fontSize: '13px' };
}
async function renderMermaid(root) {
  const els = $$('.md-mermaid', root); if (!els.length) return;
  els.forEach((el, k) => { if (mmLast[k]) setMermaidHTML(el, mmLast[k]); });
  if (mermaidState !== 2) {
    loadMermaid();
    els.forEach(el => { if (mermaidState === -1) el.innerHTML = `<div class="mm-err">Mermaid couldn't load. Showing source.</div><pre class="md-code"><code>${esc(el.dataset.src)}</code></pre>`; else if (!el.innerHTML) el.innerHTML = '<div class="mm-wait">Rendering diagram…</div>'; });
    return;
  }
  const dark = isDark(), gen = ++mmGen, theme = dark ? 'd' : 'l';
  if (mmTheme !== theme) {
    mmTheme = theme;
    window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'base', look: 'classic', fontFamily: '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif', themeVariables: mmVars(dark), htmlLabels: false, flowchart: { curve: 'basis', htmlLabels: false } });
  }
  for (let k = 0; k < els.length; k++) {
    const el = els[k], src = el.dataset.src, key = theme + '|' + src;
    let html = mmCache.get(key), ok = !!html;
    if (!html) {
      const id = 'mm' + (++mmSeq);
      try { const r = await window.mermaid.render(id, src); html = r.svg; ok = true; if (mmCache.size > 50) mmCache.clear(); mmCache.set(key, html); }
      catch (e) { html = `<div class="mm-err" title="${esc(String(e && e.message || e))}">${esc(String(e && e.message || e).split('\n')[0])}</div>` + (mmLast[k] || ''); const j = document.getElementById('d' + id); if (j) j.remove(); }
      if (gen !== mmGen) return; // a newer render started while this one was waiting
    }
    if (ok) mmLast[k] = html;
    if (el.isConnected) setMermaidHTML(el, html);
  }
}
const isMd = () => { const n = curNote(); return !!n && modeOf(n) === 'markdown'; };
// Phones get Edit | Preview only, remembered on that device (a stacked split leaves both halves too small).
const phone = matchMedia('(max-width:820px)');
const mdView = () => phone.matches ? (local.get('mdViewSm', 'edit') === 'preview' ? 'preview' : 'edit') : (S.prefs.mdView || 'split');
function setMdView(v) { if (phone.matches) local.set('mdViewSm', v); else { S.prefs.mdView = v; savePrefs(); } renderPreview(); }
function toggleMdWide() { local.set('mdWide', !local.get('mdWide', false)); applyMdMode(); syncPreviewScroll(); }
function applyMdMode() {
  const body = $('.ed-body'), seg = $('#mdSeg');
  const md = isMd(), mode = md ? mdView() : 'edit';
  const cls = 'mode-' + mode;
  if (!body.classList.contains(cls)) {
    body.classList.remove('mode-edit', 'mode-split', 'mode-preview'); body.classList.add(cls);
    if (editor) editor.resize();
  }
  seg.hidden = !md; $$('[data-mdview]', seg).forEach(b => b.classList.toggle('on', b.dataset.mdview === mode));
  // full width: the preview uses all its space instead of a centred 720 px column (remembered per device)
  const wide = !!local.get('mdWide', false), wb = $('#btnMdWide');
  wb.hidden = !md || mode === 'edit';
  wb.classList.toggle('on', wide); wb.setAttribute('aria-pressed', wide);
  wb.title = (wide ? 'Narrow preview' : 'Full-width preview') + ' (Alt+W)';
  $('#mdPreview').classList.toggle('wide', wide);
}
function renderPreview() {
  const pv = $('#mdPreview'); if (!pv || !editor) return;
  applyMdMode();
  if (!isMd() || mdView() === 'edit') return;
  const top = pv.scrollTop;
  pv.innerHTML = mdRender(editor.session.getValue()) || '<p class="md-empty">Nothing to preview yet.</p>';
  pv.scrollTop = top;
  renderMermaid(pv);
}
function syncPreviewScroll() {
  const pv = $('#mdPreview'); if (!pv || mdView() !== 'split' || !isMd()) return;
  const r = editor.renderer, max = Math.max(1, editor.session.getScreenLength() * r.lineHeight - r.$size.scrollerHeight);
  pv.scrollTop = Math.min(1, editor.session.getScrollTop() / max) * (pv.scrollHeight - pv.clientHeight);
}
/* ---------- Download a note as a file (the title is the filename) ---------- */
function safeFilename(title) {
  let n = (title || '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  if (!n) n = 'Untitled';
  else if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = '_' + n; // reserved names on Windows
  if (!n.includes('.') && !/^(dockerfile|makefile|gnumakefile)$/i.test(n)) n += '.txt';
  return n.slice(0, 200);
}
function downloadNote(id) {
  const n = noteById(id); if (!n) return;
  // the open note's editor text is the freshest copy
  const text = id === S.current && editor ? editor.getValue() : n.content;
  // octet-stream: with text/plain the browser appends ".txt" to names like "Dockerfile"
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = safeFilename(n.title);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ---------- Change password (settings) ---------- */
function openPassword() {
  $('#settingsPop').hidden = true; closeMobileSidebar();
  $('#pwForm').reset(); $('#pwErr').textContent = ''; $('#pwSave').disabled = false;
  $('#pwWrap').hidden = false; $('#pwCur').focus();
}
function closePassword() { $('#pwWrap').hidden = true; if (S.tab === 'notes' && editor) editor.focus(); }
async function submitPassword(e) {
  e.preventDefault();
  const cur = $('#pwCur').value, nw = $('#pwNew').value, conf = $('#pwConf').value, err = $('#pwErr');
  if (nw !== conf) { err.textContent = "The new passwords don't match."; $('#pwConf').focus(); return; }
  $('#pwSave').disabled = true; err.textContent = '';
  try {
    const r = await fetch('/api/password', { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Client-Id': CID }, body: JSON.stringify({ current: cur, new: nw, confirm: conf }) });
    if (r.status === 401) return toLogin();
    if (!r.ok) { let m = 'Something went wrong. Try again.'; try { m = (await r.json()).error || m; } catch (x) {} err.textContent = m; if (r.status === 403) $('#pwCur').select(); return; }
    $('#pwForm').reset(); closePassword();
    toast('Password changed · other devices were signed out');
  } catch (x) { err.textContent = "Couldn't reach the server. Try again."; }
  finally { $('#pwSave').disabled = false; }
}

/* ---------- Upload text files as notes (button, Ctrl+K, or drop anywhere) ---------- */
const MAX_UPLOAD = 4 << 20; // the API takes 5 MB per request, JSON escaping included
let uploadTarget = null; // project to link the next picked files to (project right-click menu)
// Text only: valid UTF-8 (or UTF-16 with a BOM) and no NUL bytes. Line endings become LF.
function decodeText(buf) {
  let b = new Uint8Array(buf), enc = 'utf-8';
  if (b[0] === 0xFF && b[1] === 0xFE) enc = 'utf-16le'; else if (b[0] === 0xFE && b[1] === 0xFF) enc = 'utf-16be';
  else if (b.subarray(0, 8192).includes(0)) return null;
  let s; try { s = new TextDecoder(enc, { fatal: true }).decode(b); } catch (e) { return null; }
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  if (s.includes('\u0000')) return null;
  return s.replace(/\r\n?/g, '\n');
}
async function uploadFiles(files, projectId) {
  const added = [], skipped = [];
  for (const f of files) {
    if (!f.name || f.size > MAX_UPLOAD) { skipped.push(`${f.name || 'item'} (over 4 MB)`); continue; }
    let text; try { text = decodeText(await f.arrayBuffer()); } catch (e) { text = null; }
    if (text == null) { skipped.push(`${f.name} (not a text file)`); continue; }
    const t = now(), n = { id: newId('n'), title: f.name.slice(0, 255), lang: 'auto', projectId: projectId || null, content: text, created: t, updated: t };
    S.notes.unshift(n); markNote(n, true); added.push(n);
  }
  if (added.length) {
    if (projectId && S.tab === 'projects') { renderBoard(); renderSidebar(); renderProjSel(); }
    else { setTab('notes'); openNote(added[added.length - 1].id); }
  }
  const msg = added.length ? `Added ${added.length} note${added.length === 1 ? '' : 's'}` : 'Nothing added';
  toast(skipped.length ? `${msg} · skipped ${skipped.slice(0, 2).join(', ')}${skipped.length > 2 ? ` +${skipped.length - 2} more` : ''}` : msg);
}
function pickFiles() { closeMobileSidebar(); $('#fileIn').click(); }
function initUpload() {
  const fi = $('#fileIn'), dz = $('#dropZone');
  fi.addEventListener('change', () => { const fs = Array.from(fi.files || []), pid = uploadTarget; fi.value = ''; uploadTarget = null; if (fs.length) uploadFiles(fs, pid); });
  // a cancelled file dialog fires no change event; drop the target when focus comes back
  addEventListener('focus', () => setTimeout(() => { if (!fi.files || !fi.files.length) uploadTarget = null; }, 500));
  const isFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  const projAt = e => { const c = S.tab === 'projects' && document.elementFromPoint(e.clientX, e.clientY); const p = c && c.closest && c.closest('[data-pid]'); return p ? p.dataset.pid : null; };
  // capture phase, so the editor never gets a file drop
  document.addEventListener('dragenter', e => { if (!isFiles(e)) return; depth++; dz.hidden = false; }, true);
  document.addEventListener('dragleave', e => { if (!isFiles(e)) return; if (--depth <= 0) { depth = 0; dz.hidden = true; } }, true);
  document.addEventListener('dragover', e => {
    if (!isFiles(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy';
    const pid = projAt(e), p = pid && S.projects.find(x => x.id === pid);
    $('#dropHint').textContent = p ? `They become notes in “${p.name}”.` : 'They become notes. Code, Markdown, logs, configs… up to 4 MB each.';
  }, true);
  document.addEventListener('drop', e => {
    if (!isFiles(e)) return; e.preventDefault(); e.stopPropagation(); depth = 0; dz.hidden = true;
    const fs = Array.from(e.dataTransfer.files || []); if (!fs.length) return;
    // images dropped on the open note go into it; everything else becomes notes as before
    const imgs = fs.filter(f => IMG_TYPES.includes(f.type)), rest = fs.filter(f => !IMG_TYPES.includes(f.type));
    if (imgs.length) {
      const onEditor = S.tab === 'notes' && e.target.closest && e.target.closest('#editor, #mdPreview');
      if (onEditor) { const pos = editor.renderer.screenToTextCoordinates(e.clientX, e.clientY); editor.moveCursorToPosition(pos); editor.clearSelection(); }
      else setTab('notes');
      insertImages(imgs);
    }
    if (rest.length) uploadFiles(rest, projAt(e));
  }, true);
}

/* ---------- Images: paste or drop into a note ---------- */
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// Upload each image and put a Markdown image link at the cursor. A placeholder holds the spot
// while it uploads; it's swapped for the real link (or removed) wherever it ended up.
async function insertImages(files) {
  const n = curNote(); if (!n || !editor) return;
  const sess = editor.session;
  for (const f of files) {
    if (f.size > 10 << 20) { toast(`“${f.name || 'image'}” is over 10 MB`); continue; }
    const tag = `![uploading ${newId('i').slice(2)}…]()`;
    const base = (f.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(f.name) ? f.name.replace(/\.[^.]+$/, '') : 'image').replace(/[\[\]]/g, '');
    editor.insert((editor.getCursorPosition().column ? '\n' : '') + tag + '\n');
    const swap = text => {
      const s = sessions.get(n.id) || sess, r = s.getDocument().getValue().indexOf(tag);
      if (r < 0) return false;
      const doc = s.getDocument(), a = doc.indexToPosition(r), b = doc.indexToPosition(r + tag.length);
      s.replace(new Range(a.row, a.column, b.row, b.column), text); return true;
    };
    try {
      const res = await fetch('/api/images', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': f.type || 'application/octet-stream', 'X-Client-Id': CID }, body: f });
      if (res.status === 401) return toLogin();
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { swap(''); toast(j.error ? `Image not added: ${j.error}` : 'Image not added'); continue; }
      swap(`![${base}](${j.url})`);
    } catch (e) { swap(''); toast("Couldn't upload the image (offline?)"); }
  }
  if (isMd()) renderPreview(); else if (modeOf(n) === 'text') toast('Tip: rename the note to .md to see images in the preview');
}
function initImagePaste() {
  // capture phase so Ace doesn't paste the image's filename as text first
  $('#editor').addEventListener('paste', e => {
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    const files = items.filter(i => i.kind === 'file' && IMG_TYPES.includes(i.type)).map(i => i.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault(); e.stopPropagation(); insertImages(files);
  }, true);
}

// Split divider: drag, arrow keys (5%) or double-click to reset. Remembered per device.
function setSplit(pct, save) {
  pct = Math.round(Math.min(80, Math.max(20, pct)) * 10) / 10;
  $('.ed-body').style.setProperty('--split', pct + '%');
  $('#splitHandle').setAttribute('aria-valuenow', Math.round(pct));
  if (editor) editor.resize();
  if (save) local.set('split', pct);
}
function initSplit() {
  const h = $('#splitHandle'), body = $('.ed-body');
  setSplit(local.get('split', 50), false);
  let lastClick = 0;
  h.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault(); h.focus(); h.setPointerCapture(e.pointerId);
    h.classList.add('dragging'); document.body.classList.add('resizing');
    const r = body.getBoundingClientRect(), x0 = e.clientX;
    let moved = false;
    const onMove = ev => { if (Math.abs(ev.clientX - x0) > 2) moved = true; if (moved) setSplit((ev.clientX - r.left) / r.width * 100, false); };
    const onUp = ev => {
      h.removeEventListener('pointermove', onMove); h.removeEventListener('pointerup', onUp); h.removeEventListener('pointercancel', onUp);
      h.classList.remove('dragging'); document.body.classList.remove('resizing');
      if (moved) { setSplit((ev.clientX - r.left) / r.width * 100, true); lastClick = 0; return; }
      // pointer capture eats the browser's dblclick, so detect it here
      if (ev.timeStamp - lastClick < 450) { setSplit(50, true); lastClick = 0; } else lastClick = ev.timeStamp;
    };
    h.addEventListener('pointermove', onMove); h.addEventListener('pointerup', onUp); h.addEventListener('pointercancel', onUp);
  });
  h.addEventListener('keydown', e => {
    const cur = +local.get('split', 50), step = e.shiftKey ? 1 : 5;
    if (e.key === 'ArrowLeft') { e.preventDefault(); setSplit(cur - step, true); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); setSplit(cur + step, true); }
    else if (e.key === 'Home' || e.key === 'Enter') { e.preventDefault(); setSplit(50, true); }
  });
}
/* ---------- Full-screen diagram viewer: drag / Space+drag to pan, wheel or pinch to zoom ---------- */
function setMermaidHTML(el, html) {
  el.innerHTML = html;
  if (el.querySelector('svg')) el.insertAdjacentHTML('beforeend', `<button class="mm-expand icon-btn sm" data-mm-expand title="Full screen (double-click the diagram)" aria-label="Open diagram full screen">${I.expand}</button>`);
}
const view = { s: 1, x: 0, y: 0, w: 0, h: 0, open: false, space: false, drag: null, pts: new Map(), pinch: null };
function vwApply() {
  $('#vwStage').style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`;
  $('#vwZoom').textContent = Math.round(view.s * 100) + '%';
}
function vwZoomAt(f, cx, cy) {
  const s = Math.min(8, Math.max(0.05, view.s * f)); f = s / view.s;
  const r = $('#vwCanvas').getBoundingClientRect(), px = cx - r.left, py = cy - r.top;
  view.x = px - (px - view.x) * f; view.y = py - (py - view.y) * f; view.s = s; vwApply();
}
function vwCenter(s) {
  const r = $('#vwCanvas').getBoundingClientRect();
  view.s = s; view.x = (r.width - view.w * s) / 2; view.y = (r.height - view.h * s) / 2; vwApply();
}
function vwFit() { const r = $('#vwCanvas').getBoundingClientRect(), pad = 48; vwCenter(Math.min(4, Math.max(0.05, Math.min((r.width - pad * 2) / view.w, (r.height - pad * 2) / view.h)))); }
function openViewer(box) {
  if (box.tagName === 'IMG') return openImageViewer(box);
  const src = box.querySelector('svg'); if (!src) return;
  view.img = null;
  const svg = src.cloneNode(true); // keeps the id, so the diagram's own <style> still applies
  const vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  const bb = src.getBoundingClientRect();
  view.w = vb.length === 4 && vb[2] > 0 ? vb[2] : bb.width; view.h = vb.length === 4 && vb[3] > 0 ? vb[3] : bb.height;
  svg.removeAttribute('style'); svg.setAttribute('width', view.w); svg.setAttribute('height', view.h);
  svg.style.width = view.w + 'px'; svg.style.height = view.h + 'px'; // beats the global 16px icon rule
  const st = $('#vwStage'); st.replaceChildren(svg); st.style.width = view.w + 'px'; st.style.height = view.h + 'px';
  $('#viewer').hidden = false; view.open = true; closeNoteMenu(false);
  vwFit(); $('#vwCanvas').focus();
}
function openImageViewer(src) {
  if (!src.naturalWidth) return;
  const img = new Image(); img.src = src.currentSrc || src.src; img.alt = src.alt; img.draggable = false;
  view.img = img.src; view.w = src.naturalWidth; view.h = src.naturalHeight;
  img.style.cssText = `display:block;width:${view.w}px;height:${view.h}px;max-width:none`;
  const st = $('#vwStage'); st.replaceChildren(img); st.style.width = view.w + 'px'; st.style.height = view.h + 'px';
  $('#viewer').hidden = false; view.open = true; closeNoteMenu(false);
  vwFit(); $('#vwCanvas').focus();
}
// Copy what's in the viewer to the clipboard as a PNG (diagrams are rasterised at 2x).
async function vwCopy() {
  try {
    if (!navigator.clipboard || !window.ClipboardItem) throw new Error('clipboard');
    const png = new Promise(async (resolve, reject) => {
      try {
        const w = view.w, h = view.h; let url;
        if (view.img) url = view.img;
        else {
          const c = $('#vwStage svg').cloneNode(true);
          c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', w); c.setAttribute('height', h);
          c.removeAttribute('style');
          // data: URL, since the page's security policy allows images from 'self' and data: only (not blob:)
          url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c));
        }
        const im = new Image(); im.decoding = 'sync'; im.src = url; await im.decode();
        const scale = view.img ? 1 : 2, cv = document.createElement('canvas');
        cv.width = Math.round(w * scale); cv.height = Math.round(h * scale);
        const g = cv.getContext('2d'); if (!view.img) { g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(0, 0, cv.width, cv.height); }
        g.drawImage(im, 0, 0, cv.width, cv.height);
        cv.toBlob(b => b ? resolve(b) : reject(new Error('encode')), 'image/png');
      } catch (e) { reject(e); }
    });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Image copied');
  } catch (e) { console.warn('copy failed', e); toast("Couldn't copy the image (the browser blocked it)"); }
}
function closeViewer() {
  if (!view.open) return;
  view.open = view.space = false; view.drag = view.pinch = null; view.pts.clear();
  $('#viewer').hidden = true; $('#vwStage').replaceChildren(); $('#viewer').classList.remove('vw-grab', 'vw-grabbing');
}
function initViewer() {
  const v = $('#viewer'), cv = $('#vwCanvas');
  $('#mdPreview').addEventListener('click', e => { const b = e.target.closest('[data-mm-expand]'); if (b) { e.preventDefault(); openViewer(b.closest('.md-mermaid')); } });
  $('#mdPreview').addEventListener('dblclick', e => { const m = e.target.closest('.md-mermaid'); if (m && m.querySelector('svg')) { e.preventDefault(); openViewer(m); } });
  $('#mdPreview').addEventListener('click', e => { const im = e.target.closest('img'); if (im && !e.target.closest('a')) { e.preventDefault(); openViewer(im); } });
  v.addEventListener('click', e => {
    const a = e.target.closest('[data-vw]'); if (!a) return;
    const r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    ({ in: () => vwZoomAt(1.25, cx, cy), out: () => vwZoomAt(0.8, cx, cy), fit: vwFit, one: () => vwCenter(1), close: closeViewer, save: vwSave, copy: vwCopy })[a.dataset.vw]();
  });
  // wheel: zoom around the pointer (trackpad pinch arrives as ctrl+wheel); Shift+wheel pans sideways
  cv.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.shiftKey && !e.ctrlKey) { view.x -= e.deltaY || e.deltaX; vwApply(); return; }
    const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    vwZoomAt(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX, e.clientY);
  }, { passive: false });
  cv.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.button !== 1) return;
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {} cv.focus({ preventScroll: true });
    view.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (view.pts.size === 2) { const [a, b] = [...view.pts.values()]; view.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 }; view.drag = null; }
    else { view.drag = { x: e.clientX, y: e.clientY }; v.classList.add('vw-grabbing'); }
  });
  cv.addEventListener('pointermove', e => {
    if (!view.pts.has(e.pointerId)) return;
    view.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (view.pinch && view.pts.size === 2) {
      const [a, b] = [...view.pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      view.x += mx - view.pinch.mx; view.y += my - view.pinch.my;
      vwZoomAt(d / (view.pinch.d || d), mx, my); view.pinch = { d, mx, my }; return;
    }
    if (view.drag) { view.x += e.clientX - view.drag.x; view.y += e.clientY - view.drag.y; view.drag = { x: e.clientX, y: e.clientY }; vwApply(); }
  });
  const up = e => { view.pts.delete(e.pointerId); if (view.pts.size < 2) view.pinch = null; if (!view.pts.size) { view.drag = null; v.classList.remove('vw-grabbing'); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('dblclick', e => vwZoomAt(e.shiftKey ? 0.5 : 2, e.clientX, e.clientY));
  // keyboard (captured so the editor underneath never sees it)
  document.addEventListener('keydown', e => {
    if (!view.open) return;
    const k = e.key, step = e.shiftKey ? 200 : 60, r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const act = {
      ' ': () => { if (!view.space) { view.space = true; v.classList.add('vw-grab'); } },
      Escape: closeViewer, '+': () => vwZoomAt(1.25, cx, cy), '=': () => vwZoomAt(1.25, cx, cy), '-': () => vwZoomAt(0.8, cx, cy), _: () => vwZoomAt(0.8, cx, cy),
      '0': vwFit, f: vwFit, F: vwFit, '1': () => vwCenter(1),
      ArrowLeft: () => { view.x += step; vwApply(); }, ArrowRight: () => { view.x -= step; vwApply(); },
      ArrowUp: () => { view.y += step; vwApply(); }, ArrowDown: () => { view.y -= step; vwApply(); }
    }[k];
    if (!act || e.ctrlKey && k !== '0' && k !== '+' && k !== '-' && k !== '=') return;
    if (e.target.closest && e.target.closest('.vw-bar button') && (k === ' ' || k === 'Enter')) return; // let toolbar buttons work
    e.preventDefault(); e.stopPropagation(); act();
  }, true);
  document.addEventListener('keyup', e => { if (view.open && e.key === ' ') { view.space = false; v.classList.remove('vw-grab'); } }, true);
  addEventListener('resize', () => { if (view.open) vwApply(); });
}
function vwSave() {
  if (view.img) { const a = document.createElement('a'); a.href = view.img; a.download = view.img.split('/').pop(); document.body.appendChild(a); a.click(); a.remove(); return; }
  const svg = $('#vwStage svg'); if (!svg) return;
  const c = svg.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const url = URL.createObjectURL(new Blob([c.outerHTML], { type: 'image/svg+xml' }));
  const a = document.createElement('a'); a.href = url;
  a.download = (((curNote() || {}).title || 'diagram').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'diagram') + '-diagram.svg';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function previewClick(e) {
  const cb = e.target.closest('.md-task'); if (!cb) return;
  const row = +cb.dataset.line, sess = editor.session, line = sess.getLine(row);
  const nl = line.replace(/\[([ xX])\]/, (_, c) => c === ' ' ? '[x]' : '[ ]');
  if (nl !== line) sess.replace(new Range(row, 0, row, line.length), nl);
}

/* ---------- Projects board ---------- */
let selProject = null, dragId = null, editing = null;
function renderBoard() {
  const b = $('#board'); if (!b) return;
  const q = sbFilter.toLowerCase();
  // keep focus + caret in a scratch memo across re-renders
  const ae = document.activeElement, memo = ae && ae.dataset && ae.dataset.memo ? { id: ae.dataset.memo, s: ae.selectionStart, e: ae.selectionEnd } : null;
  b.innerHTML = S.projects.map(p => {
    const done = p.tasks.filter(t => t.status === 'done').length; const pct = p.tasks.length ? Math.round(done / p.tasks.length * 100) : 0;
    return `<section class="proj ${p.id === selProject ? 'sel' : ''}" data-pid="${p.id}" aria-label="${esc(p.name)}">
      <header class="proj-h" draggable="${editing === 'p:' + p.id ? 'false' : 'true'}" title="Drag to reorder">
        ${editing === 'p:' + p.id ? `<input class="proj-name-in" data-rename="${p.id}" value="${esc(p.name)}" aria-label="Project name">` : `<h3 class="proj-name" data-pname="${p.id}" title="Double-click to rename">${esc(p.name)}</h3>`}
        <span class="proj-meta">${done}/${p.tasks.length}</span>
        <button class="icon-btn sm" data-pdel="${p.id}" title="Delete project" aria-label="Delete project ${esc(p.name)}">${I.trash}</button>
        <div class="proj-bar"><i style="width:${pct}%"></i></div>
      </header>
      ${STATUSES.map(([s, label]) => {
        const tasks = p.tasks.filter(t => t.status === s);
        return `<div class="lane lane-${s}" data-drop="${p.id}|${s}">
          <div class="lane-h"><span class="lane-ic">${s === 'todo' ? I.circ : s === 'doing' ? I.half : I.checkc}</span>${label}<span class="lane-c">${tasks.length}</span><button class="icon-btn sm lane-add" data-add="${p.id}|${s}" title="Add task" aria-label="Add task to ${label}">${I.plus}</button></div>
          <div class="lane-list">
          ${tasks.map(t => {
            const hit = q && t.text.toLowerCase().includes(q);
            return editing === 't:' + t.id
              ? `<div class="card editing"><textarea class="card-in" data-edit="${t.id}" rows="1" aria-label="Task text" spellcheck="false">${esc(t.text)}</textarea></div>`
              : `<div class="card ${hit ? 'hit' : ''} st-${s}" draggable="true" data-tid="${t.id}" tabindex="0">
                  <button class="chk ${s === 'done' ? 'on' : ''}" data-toggle="${t.id}" aria-label="${s === 'done' ? 'Mark as to do' : 'Mark as done'}">${s === 'done' ? I.check : ''}</button>
                  <span class="card-t" data-tedit="${t.id}">${esc(t.text)}</span>
                  <span class="card-act">
                    ${s !== 'todo' ? `<button class="icon-btn xs" data-move="${t.id}|-1" title="Move left" aria-label="Move left">${I.left}</button>` : ''}
                    ${s !== 'done' ? `<button class="icon-btn xs" data-move="${t.id}|1" title="Move right" aria-label="Move right">${I.right}</button>` : ''}
                    <button class="icon-btn xs" data-tdel="${t.id}" title="Delete" aria-label="Delete task">${I.x}</button>
                  </span></div>`;
          }).join('')}
          ${editing === 'n:' + p.id + '|' + s ? `<div class="card editing"><textarea class="card-in" data-new="${p.id}|${s}" rows="1" placeholder="New task — Enter to add, Shift+Enter for a new line" aria-label="New task" spellcheck="false"></textarea></div>` : ''}
          ${!tasks.length && editing !== 'n:' + p.id + '|' + s ? `<button class="lane-empty" data-add="${p.id}|${s}">No tasks · Add</button>` : ''}
          </div></div>`;
      }).join('')}
      ${(() => {
        const ns = S.notes.filter(n => n.projectId === p.id).sort((a, b) => b.updated - a.updated);
        const free = S.notes.filter(n => n.projectId !== p.id);
        return `<div class="lane lane-notes">
          <div class="lane-h"><span class="lane-ic">${I.doc}</span>Notes<span class="lane-c">${ns.length}</span><button class="icon-btn sm lane-add" data-pnote-new="${p.id}" title="New note in ${esc(p.name)}" aria-label="New note in ${esc(p.name)}">${I.plus}</button></div>
          <textarea class="pn-memo" data-memo="${p.id}" rows="2" placeholder="Jot anything…" aria-label="Scratch notes for ${esc(p.name)}" spellcheck="false">${esc(p.memo || '')}</textarea>
          <div class="pn-list">
          ${ns.map(n => `<div class="pn-row"><a class="pn-item" href="#note-${n.id}" data-open-note="${n.id}" title="Open in Notes"><span class="pn-ic">${I.doc}</span><span class="pn-t">${esc(n.title || 'Untitled')}</span><span class="pn-d">${fmtDate(n.updated)}</span></a><button class="icon-btn xs pn-x" data-pnote-dl="${n.id}" title="Download" aria-label="Download ${esc(n.title)}">${I.download}</button><button class="icon-btn xs pn-x" data-pnote-unlink="${n.id}" title="Remove from project" aria-label="Remove ${esc(n.title)} from project">${I.x}</button></div>`).join('')}
          ${free.length ? `<select class="pn-link" data-pnote-link="${p.id}" aria-label="Link an existing note"><option value="">Link existing note…</option>${free.map(n => `<option value="${n.id}">${esc(n.title || 'Untitled')}</option>`).join('')}</select>` : ''}
          </div></div>`;
      })()}
    </section>`;
  }).join('') + `<button class="add-proj" id="addProj">${I.plus}<span>Add Project</span></button>`;
  $$('.pn-memo', b).forEach(autosize);
  if (memo) { const m = b.querySelector(`[data-memo="${memo.id}"]`); if (m) { m.focus({ preventScroll: true }); m.setSelectionRange(memo.s, memo.e); } }
  $$('.card-in', b).forEach(autosize);
  if (!memo) { const inp = b.querySelector(BOARD_FIELD); if (inp) { inp.focus(); if (inp.dataset.rename || inp.dataset.edit) inp.select(); } }
  renderTitle();
}
// Grow a textarea to fit its text. It's measured with an off-screen copy instead of collapsing the
// real one to height:auto first: that collapse briefly shortened the page, and the browser then
// scrolled the board on every keystroke. The height only changes when a line is added or removed.
let sizer = null;
function autosize(el) {
  if (!sizer) { sizer = document.createElement('textarea'); sizer.setAttribute('aria-hidden', 'true'); sizer.tabIndex = -1; sizer.style.cssText = 'position:fixed;left:-9999px;top:0;visibility:hidden;height:0;overflow:hidden;pointer-events:none'; document.body.appendChild(sizer); }
  const cs = getComputedStyle(el);
  sizer.className = el.className; sizer.rows = el.rows || 2;
  for (const k of ['width', 'font', 'letterSpacing', 'padding', 'border', 'boxSizing', 'whiteSpace', 'wordBreak', 'overflowWrap', 'tabSize']) sizer.style[k] = cs[k];
  sizer.style.minHeight = '0'; sizer.style.height = '0';
  sizer.value = el.value;
  const border = cs.boxSizing === 'border-box' ? parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth) : 0;
  const h = Math.max(sizer.scrollHeight + border, parseFloat(cs.minHeight) || 0);
  if (Math.abs(el.offsetHeight - h) > 0.5) el.style.height = h + 'px';
}
function findTask(tid) { for (const p of S.projects) { const i = p.tasks.findIndex(t => t.id === tid); if (i >= 0) return [p, i, p.tasks[i]]; } return []; }
function boardChanged() { saveProjects(); renderBoard(); renderSidebar(); }
function scrollToProject(id) { const el = $(`[data-pid="${id}"]`); if (el) el.scrollIntoView({ block: 'nearest', inline: 'center' }); }
function addProject() { const p = { id: newId('p'), name: 'Untitled project', memo: '', tasks: [] }; S.projects.push(p); editing = 'p:' + p.id; selProject = p.id; saveProjects(); setTab('projects'); scrollToProject(p.id); }
function openLinkedNote(id) { setTab('notes'); openNote(id, true); }
const touch = matchMedia('(hover:none) and (pointer:coarse)');
function boardClick(e) {
  const g = a => e.target.closest('[' + a + ']');
  let el;
  if ((el = g('data-toggle'))) { const [, , t] = findTask(el.dataset.toggle); t.status = t.status === 'done' ? 'todo' : 'done'; boardChanged(); return; }
  if ((el = g('data-move'))) { const [tid, d] = el.dataset.move.split('|'); const [, , t] = findTask(tid); const ord = STATUSES.map(x => x[0]); t.status = ord[Math.min(2, Math.max(0, ord.indexOf(t.status) + +d))]; boardChanged(); const c = $(`[data-tid="${tid}"]`); if (c) c.focus(); return; }
  if ((el = g('data-tdel'))) { const [p, i, t] = findTask(el.dataset.tdel); p.tasks.splice(i, 1); boardChanged(); toast(`Deleted task “${t.text}”`, () => { if (!S.projects.includes(p)) return; p.tasks.splice(i, 0, t); boardChanged(); }); return; }
  if ((el = g('data-pdel'))) { deleteProject(el.dataset.pdel); return; }
  if ((el = g('data-open-note'))) { e.preventDefault(); openLinkedNote(el.dataset.openNote); return; }
  if ((el = g('data-pnote-new'))) { newNote(el.dataset.pnoteNew); return; }
  if ((el = g('data-pnote-dl'))) { downloadNote(el.dataset.pnoteDl); return; }
  if ((el = g('data-pnote-unlink'))) { const n = noteById(el.dataset.pnoteUnlink); const was = n.projectId; n.projectId = null; markNote(n); renderBoard(); renderSidebar(); renderProjSel(); toast(`Removed “${n.title}” from project`, () => { if (!S.projects.some(p => p.id === was)) return; n.projectId = was; markNote(n); renderBoard(); renderSidebar(); renderProjSel(); }); return; }
  if ((el = g('data-add'))) { editing = 'n:' + el.dataset.add; renderBoard(); return; }
  if (e.target.closest('#addProj')) { addProject(); return; }
  // no double-click on a phone: a tap on a task or project name edits it
  if (touch.matches && ((el = g('data-tedit')) || (el = g('data-pname')))) { editing = (el.dataset.tedit ? 't:' + el.dataset.tedit : 'p:' + el.dataset.pname); renderBoard(); return; }
  if ((el = g('data-pid')) && !e.target.closest('input,button,textarea,select,a')) { selProject = el.dataset.pid; $$('.proj').forEach(x => x.classList.toggle('sel', x.dataset.pid === selProject)); renderSidebar(); }
}
function boardDbl(e) {
  let el;
  if ((el = e.target.closest('[data-pname]'))) { editing = 'p:' + el.dataset.pname; renderBoard(); }
  else if ((el = e.target.closest('[data-tedit]'))) { editing = 't:' + el.dataset.tedit; renderBoard(); }
}
// the board's inline edit fields: task text (multi-line) and project name
const BOARD_FIELD = '.card-in, .proj-name-in';
const isBoardField = el => !!el && el.matches && el.matches(BOARD_FIELD);
function commitInput(inp, keepOpen) {
  const v = inp.value.replace(/[ \t]+$/gm, '').trim();
  if (inp.dataset.rename) { const p = S.projects.find(x => x.id === inp.dataset.rename); if (p && v) p.name = v; editing = null; }
  else if (inp.dataset.edit) { const [, , t] = findTask(inp.dataset.edit); if (t && v) t.text = v; editing = null; }
  else if (inp.dataset.new) { const [pid, s] = inp.dataset.new.split('|'); const p = S.projects.find(x => x.id === pid); if (p && v) p.tasks.push({ id: newId('t'), text: v, status: s }); if (!v || !keepOpen) editing = null; }
  boardChanged(); renderProjSel();
}
function boardKey(e) {
  const t = e.target;
  if (t.classList.contains('card') && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); const b = t.querySelector('[data-tdel]'); if (b) b.click(); return; }
  // preventDefault: otherwise this Enter lands in the new text box and replaces the selected text
  if (t.classList.contains('card') && e.key === 'Enter') { e.preventDefault(); editing = 't:' + t.dataset.tid; renderBoard(); return; }
  if (t.matches('.pn-memo') && e.key === 'Enter' && e.altKey) { e.preventDefault(); t.setRangeText('\n', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new Event('input', { bubbles: true })); return; }
  if (!isBoardField(t)) return;
  if (e.key === 'Escape') { e.stopPropagation(); editing = null; renderBoard(); return; }
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  // Shift+Enter / Alt+Enter: line break inside a task; plain Enter saves
  if ((e.shiftKey || e.altKey) && t.tagName === 'TEXTAREA') { t.setRangeText('\n', t.selectionStart, t.selectionEnd, 'end'); autosize(t); return; }
  commitInput(t, true);
}
function boardBlur(e) {
  const inp = e.target; if (!isBoardField(inp) || !editing || !inp.isConnected) return;
  setTimeout(() => {
    if (!inp.isConnected) return; // re-rendered meanwhile (Enter / Esc already handled it)
    const a = document.activeElement;
    if (isBoardField(a) && $('#board').contains(a)) return;
    commitInput(inp, false);
  }, 0);
}
function initDnD() {
  const b = $('#board');
  const clear = () => $$('.drop-on,.drop-before,.drop-end').forEach(x => x.classList.remove('drop-on', 'drop-before', 'drop-end'));
  b.addEventListener('dragstart', e => { const c = e.target.closest('[data-tid]'); if (!c) return; dragId = c.dataset.tid; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); c.classList.add('dragging'); });
  b.addEventListener('dragend', () => { dragId = null; clear(); $$('.dragging').forEach(x => x.classList.remove('dragging')); });
  b.addEventListener('dragover', e => {
    const lane = e.target.closest('[data-drop]'); if (!lane || !dragId) return; e.preventDefault();
    clear(); lane.classList.add('drop-on');
    const c = e.target.closest('[data-tid]');
    if (c && c.dataset.tid !== dragId) c.classList.add('drop-before'); else if (!c) $('.lane-list', lane).classList.add('drop-end');
  });
  b.addEventListener('drop', e => {
    const lane = e.target.closest('[data-drop]'); if (!lane || !dragId) return; e.preventDefault();
    const [pid, s] = lane.dataset.drop.split('|'); const [p0, i0, t] = findTask(dragId); if (!t) return;
    p0.tasks.splice(i0, 1); t.status = s;
    const p = S.projects.find(x => x.id === pid); const c = e.target.closest('[data-tid]');
    let at = p.tasks.length; if (c) { const j = p.tasks.findIndex(x => x.id === c.dataset.tid); if (j >= 0) at = j; }
    p.tasks.splice(at, 0, t); dragId = null; boardChanged();
  });
  initProjectDnD();
}

/* ---------- Reorder projects by dragging: board column headers or sidebar rows ---------- */
let dragProj = null;
function initProjectDnD() {
  const clear = () => $$('.drop-l,.drop-r,.drop-t,.drop-b').forEach(x => x.classList.remove('drop-l', 'drop-r', 'drop-t', 'drop-b'));
  // where would the dragged project land relative to `el`? (columns stack vertically on phones)
  const side = (el, e) => {
    const r = el.getBoundingClientRect();
    const vertical = el.matches('.sb-item') || getComputedStyle($('#board')).flexDirection === 'column';
    return vertical ? (e.clientY < r.top + r.height / 2 ? 'before' : 'after') : (e.clientX < r.left + r.width / 2 ? 'before' : 'after');
  };
  const targetOf = e => e.target.closest('#board .proj[data-pid], #sbList [data-proj]');
  const pidOf = el => el.dataset.pid || el.dataset.proj;
  document.addEventListener('dragstart', e => {
    const h = e.target.closest && e.target.closest('#board .proj-h, #sbList [data-proj]');
    if (!h || e.target.closest('input,textarea,button')) return;
    dragProj = h.matches('.proj-h') ? h.closest('[data-pid]').dataset.pid : h.dataset.proj;
    e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'project');
    (h.closest('.proj') || h).classList.add('dragging');
  });
  document.addEventListener('dragend', () => { if (!dragProj) return; dragProj = null; clear(); $$('.dragging').forEach(x => x.classList.remove('dragging')); });
  document.addEventListener('dragover', e => {
    if (!dragProj) return;
    const t = targetOf(e); clear(); if (!t || pidOf(t) === dragProj) return;
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    const before = side(t, e) === 'before', vertical = t.matches('.sb-item') || getComputedStyle($('#board')).flexDirection === 'column';
    t.classList.add(vertical ? (before ? 'drop-t' : 'drop-b') : (before ? 'drop-l' : 'drop-r'));
  });
  document.addEventListener('drop', e => {
    if (!dragProj) return;
    const t = targetOf(e), from = dragProj; clear(); dragProj = null;
    if (!t || pidOf(t) === from) return;
    e.preventDefault();
    const i = S.projects.findIndex(p => p.id === from); if (i < 0) return;
    const [p] = S.projects.splice(i, 1);
    let j = S.projects.findIndex(x => x.id === pidOf(t)); if (j < 0) { S.projects.splice(i, 0, p); return; }
    if (side(t, e) === 'after') j++;
    S.projects.splice(j, 0, p);
    if (S.projects.indexOf(p) !== i) { boardChanged(); renderProjSel(); } else renderBoard();
  });
}

/* ---------- Command palette (Ctrl+K) ---------- */
const pal = { items: [], i: 0 };
function commands() {
  return [
    { label: 'New Note', hint: ALT + 'N', run: () => newNote() },
    { label: 'New Project', run: addProject },
    { label: 'Upload Text Files…', run: pickFiles },
    { label: 'Change Password…', run: openPassword },
    { label: 'Go to Notes', hint: ALT + '1', run: () => setTab('notes') },
    { label: 'Go to Projects', hint: ALT + '2', run: () => setTab('projects') },
    { label: 'Find & Replace in Note', hint: MOD + 'F', run: openFind },
    { label: 'Toggle Line Wrap', hint: ALT + 'Z', run: toggleWrap },
    { label: 'Toggle Full-Width Markdown Preview', hint: ALT + 'W', run: () => { if (isMd()) toggleMdWide(); else toast('Open a Markdown note first'); } },
    { label: 'Toggle Comment', hint: MOD + '/', run: () => { setTab('notes'); editor.execCommand('togglecomment'); editor.focus(); } },
    { label: 'Toggle Problems Panel', run: () => togglePanel(!S.prefs.problems) },
    { label: 'Save Now', hint: MOD + 'S', run: saveNow },
    { label: 'Appearance: Auto', run: () => setTheme('auto') },
    { label: 'Appearance: Light', run: () => setTheme('light') },
    { label: 'Appearance: Dark', run: () => setTheme('dark') },
    { label: 'Download Current Note', run: () => downloadNote(S.current) },
    { label: 'Rename Current Note', hint: 'F2', run: () => startRename(S.current) },
    { label: 'Duplicate Current Note', run: () => duplicateNote(S.current) },
    { label: 'Delete Current Note', run: () => deleteNote(S.current) },
    { label: 'Lock (Sign Out)', run: lock },
    { label: 'Set Language: Auto', run: () => { setTab('notes'); setLang('auto'); } },
    ...(modelist ? modelist.modes : []).map(m => ({ label: 'Set Language: ' + m.caption, run: () => { setTab('notes'); setLang(m.name); } }))
  ];
}
function openPalette() { $('#settingsPop').hidden = true; $('#palette').hidden = false; $('#palIn').value = ''; pal.i = 0; drawPalette(); $('#palIn').focus(); }
function closePalette() { $('#palette').hidden = true; if (S.tab === 'notes' && editor) editor.focus(); }
function drawPalette() {
  const q = $('#palIn').value.toLowerCase().trim();
  const notes = S.notes.slice().sort((a, b) => b.updated - a.updated).map(n => ({ label: n.title || 'Untitled', sub: modeName(modeOf(n)), icon: I.doc, run: () => openLinkedNote(n.id) }));
  const projs = S.projects.map(p => ({ label: p.name, sub: 'Project', icon: I.folder, run: () => { selProject = p.id; setTab('projects'); scrollToProject(p.id); } }));
  const cmds = commands().map(c => Object.assign(c, { icon: I.cmd, sub: c.hint || '' }));
  const all = [...notes, ...projs, ...cmds];
  pal.items = (q ? all.filter(x => x.label.toLowerCase().includes(q)) : [...notes.slice(0, 5), ...cmds.slice(0, 7)]).slice(0, 12);
  pal.i = Math.min(pal.i, Math.max(0, pal.items.length - 1));
  $('#palList').innerHTML = pal.items.map((x, i) => `<button class="pal-row ${i === pal.i ? 'on' : ''}" data-pi="${i}" tabindex="-1"><span class="pal-ic">${x.icon}</span><span class="pal-l">${esc(x.label)}</span><span class="pal-s">${esc(x.sub || '')}</span></button>`).join('') || '<div class="pal-empty">No results</div>';
  const on = $('.pal-row.on'); if (on) on.scrollIntoView({ block: 'nearest' });
}
function runPal(i) { const it = pal.items[i]; $('#palette').hidden = true; if (it) it.run(); else if (S.tab === 'notes') editor.focus(); }

/* ---------- Mobile sidebar ---------- */
function closeMobileSidebar() { document.body.classList.remove('sb-open'); }

/* ---------- Wire up ---------- */
function wire() {
  $$('[data-icon]').forEach(el => el.insertAdjacentHTML('afterbegin', I[el.dataset.icon] || ''));
  $('#mdPreview').addEventListener('click', previewClick);
  initSplit();
  initUpload();
  initNoteMenu();
  initViewer();
  initImagePaste();
  $('#pwForm').addEventListener('submit', submitPassword);
  $('#pwWrap').addEventListener('mousedown', e => { if (e.target.id === 'pwWrap') closePassword(); });
  $('#pwWrap').addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePassword(); } });
  $('#mdSeg').addEventListener('click', e => { const b = e.target.closest('[data-mdview]'); if (!b) return; setMdView(b.dataset.mdview); if (b.dataset.mdview !== 'preview' && !phone.matches) editor.focus(); });
  phone.addEventListener('change', () => { if (editor) { renderPreview(); editor.resize(); } });
  $('#langSel').addEventListener('change', e => setLang(e.target.value));
  $('#projSel').addEventListener('change', e => { const n = curNote(); n.projectId = e.target.value || null; markNote(n); renderProjSel(); renderSidebar(); });
  $('#optTab').addEventListener('change', e => setPref('tabSize', +e.target.value));
  $('#optFont').addEventListener('change', e => setPref('fontSize', +e.target.value));
  $('#optWrap').addEventListener('change', e => setPref('wrap', e.target.checked));
  $('#optLint').addEventListener('change', e => setPref('lint', e.target.checked));
  document.addEventListener('click', e => {
    const c = e.target.closest('button, [data-note], [data-proj]');
    if (!e.target.closest('#settingsPop, #btnSettings')) $('#settingsPop').hidden = true;
    if (!c) return;
    if (c.dataset.tab) return setTab(c.dataset.tab);
    if (c.dataset.note) { setTab('notes'); return openNote(c.dataset.note); }
    if (c.dataset.proj) { selProject = c.dataset.proj; renderBoard(); renderSidebar(); scrollToProject(selProject); closeMobileSidebar(); return; }
    if (c.dataset.row != null) return gotoProblem(+c.dataset.row, +c.dataset.col);
    if (c.dataset.pi != null) return runPal(+c.dataset.pi);
    if (c.dataset.themeOpt) return setTheme(c.dataset.themeOpt);
    if (c.dataset.indent) return setPref('softTabs', c.dataset.indent === 'spaces');
    switch (c.id) {
      case 'btnTheme': return cycleTheme();
      case 'btnSidebar': if (innerWidth <= 820) document.body.classList.toggle('sb-open'); else { S.prefs.sidebar = !S.prefs.sidebar; applyEditorPrefs(); savePrefs(); if (editor) editor.resize(); } return;
      case 'sbScrim': return closeMobileSidebar();
      case 'btnNew': return S.tab === 'projects' ? addProject() : newNote();
      case 'sbNew': closeMobileSidebar(); return S.tab === 'notes' ? newNote() : addProject();
      case 'sbUpload': return pickFiles();
      case 'popPassword': return openPassword();
      case 'pwCancel': return closePassword();
      case 'btnProjLink': { const n = curNote(); if (n && n.projectId) { selProject = n.projectId; setTab('projects'); scrollToProject(selProject); } return; }
      case 'btnDelete': return deleteNote(S.current);
      case 'btnDownload': return downloadNote(S.current);
      case 'btnMdWide': return toggleMdWide();
      case 'btnWrap': return toggleWrap();
      case 'btnFind': return openFind();
      case 'btnComment': editor.execCommand('togglecomment'); editor.focus(); return;
      case 'btnPalette': return openPalette();
      case 'btnLock': case 'popLock': return lock();
      case 'btnSettings': { const p = $('#settingsPop'); p.hidden = !p.hidden; renderSettings(); const r = c.getBoundingClientRect(); p.style.top = (r.bottom + 6) + 'px'; p.style.right = Math.max(8, innerWidth - r.right) + 'px'; return; }
      case 'stProb': return togglePanel(!S.prefs.problems);
      case 'prClose': return togglePanel(false);
      case 'stIndent': return setPref('softTabs', !S.prefs.softTabs);
      case 'stLang': { const s = $('#langSel'); s.focus(); try { s.showPicker(); } catch (x) {} return; }
    }
  });
  $('#sbSearch').addEventListener('input', e => { sbFilter = e.target.value; renderSidebar(); if (S.tab === 'projects') renderBoard(); });
  $('#sbList').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.target.click(); } });
  const b = $('#board');
  b.addEventListener('change', e => { const s = e.target.closest('[data-pnote-link]'); if (!s || !s.value) return; const n = noteById(s.value); n.projectId = s.dataset.pnoteLink; markNote(n); renderBoard(); renderSidebar(); renderProjSel(); });
  b.addEventListener('input', e => { if (e.target.matches('.card-in')) return autosize(e.target); const m = e.target.closest('[data-memo]'); if (!m) return; const p = S.projects.find(x => x.id === m.dataset.memo); if (p) { p.memo = m.value; autosize(m); saveProjects(); } });
  b.addEventListener('click', boardClick); b.addEventListener('dblclick', boardDbl); b.addEventListener('keydown', boardKey); b.addEventListener('focusout', boardBlur);
  initDnD();
  // palette
  $('#palIn').addEventListener('input', () => { pal.i = 0; drawPalette(); });
  $('#palIn').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); pal.i = Math.min(pal.items.length - 1, pal.i + 1); drawPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); pal.i = Math.max(0, pal.i - 1); drawPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPal(pal.i); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePalette(); }
  });
  $('#palette').addEventListener('mousedown', e => { if (e.target.id === 'palette') closePalette(); });
  // global shortcuts (Windows: Ctrl / Alt). Ace handles its own when it has focus.
  document.addEventListener('keydown', e => {
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (ctrl && !e.altKey && !e.shiftKey && k === 'k') { e.preventDefault(); $('#palette').hidden ? openPalette() : closePalette(); return; }
    if (ctrl && !e.altKey && k === 's') { e.preventDefault(); saveNow(); return; }
    if (ctrl && !e.altKey && !e.shiftKey && k === 'f' && S.tab === 'notes') { e.preventDefault(); openFind(); return; }
    if (e.altKey && !ctrl && !e.shiftKey) {
      if (e.code === 'Digit1') { e.preventDefault(); setTab('notes'); return; }
      if (e.code === 'Digit2') { e.preventDefault(); setTab('projects'); return; }
      if (e.code === 'KeyN') { e.preventDefault(); newNote(); return; }
      if (e.code === 'KeyZ') { e.preventDefault(); toggleWrap(); return; }
      if (e.code === 'KeyW' && isMd()) { e.preventDefault(); toggleMdWide(); return; }
    }
    if (e.key === 'Escape') { if (!$('#palette').hidden) closePalette(); $('#settingsPop').hidden = true; closeMobileSidebar(); }
  });
  addEventListener('hashchange', openFromHash);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && hasPending()) flush(); });
  addEventListener('pagehide', () => { if (hasPending()) flush(); });
}
if (location.search) history.replaceState(null, '', location.pathname + location.hash); // drop ?signedin
function openFromHash() {
  const m = location.hash.match(/^#note-([\w-]+)$/); if (!m || !noteById(m[1])) return;
  history.replaceState(null, '', location.pathname);
  openLinkedNote(m[1]);
}

/* ---------- Boot ---------- */
async function boot() {
  wire();
  applyTheme();
  setSync(hasPending() ? 'saving' : 'saved');
  $('#status').innerHTML = '<span class="st-item">Loading…</span>';
  let st = null;
  for (let wait = 1000; !st; wait = Math.min(wait * 2, 30000)) {
    try { st = await api('GET', '/api/state'); }
    catch (e) {
      if (e.status === 401) return toLogin();
      $('#status').innerHTML = '<span class="st-item st-saved st-off">Offline — retrying</span>';
      await new Promise(r => setTimeout(r, wait));
    }
  }
  S.notes = st.notes || []; S.projects = st.projects || [];
  S.prefs = Object.assign({}, DEFAULT_PREFS, st.prefs || {});
  S.notes.forEach(n => { bases[n.id] = baseOf(n); });
  // re-apply anything the server hasn't confirmed yet (offline edits, closed tab, expired session)
  for (const id in P.notes) {
    if (P.notes[id]._base) bases[id] = P.notes[id]._base; // merge against what this edit started from
    const snap = Object.assign({}, P.notes[id]); delete snap._new; delete snap._base;
    const i = S.notes.findIndex(n => n.id === id);
    if (i >= 0) S.notes[i] = snap; else S.notes.push(snap);
  }
  S.notes = S.notes.filter(n => !P.del.includes(n.id));
  if (P.projects) S.projects = clone(P.projects);
  if (P.prefs) S.prefs = Object.assign({}, DEFAULT_PREFS, P.prefs);
  if (!S.notes.length) { const n = blankNote(); S.notes.push(n); markNote(n, true); }
  const ui = local.get('ui', {});
  S.tab = ui.tab === 'projects' ? 'projects' : 'notes';
  S.current = noteById(ui.current) ? ui.current : S.notes.slice().sort((a, b) => b.updated - a.updated)[0].id;

  setupAce();
  applyTheme(); applyEditorPrefs();
  openNote(S.current);
  setTab(S.tab);
  openFromHash();
  if (S.tab === 'notes') editor.focus();
  if (hasPending()) flush();
  connectEvents();
}
document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', boot) : boot();
})();
