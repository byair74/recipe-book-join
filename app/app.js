/* The recipe book UI. Once connected, recipes live in a GitHub repository as plain files (github.js); until then they live
 * on the phone itself (local.js). Both answer the same calls, so the screens do not know which one is in use. The pure
 * parts (search, text<->list conversion, cleaning) live in logic.js. No framework: each screen builds an HTML string and
 * clicks are handled by one delegated listener on data-act. */
(function () {
  'use strict';
  const L = window.RecipeLogic;
  const Web = window.RecipeWebImage;
  const Inv = window.RecipeInvite;
  const CFG = window.RECIPE_BOOK_CONFIG || {};
  const view = document.getElementById('view');
  const tabbar = document.getElementById('tabbar');

  // ---------- small helpers ----------

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KEYS = { conn: 'recipe-book.conn.v1', theme: 'recipe-book.theme.v1', sort: 'recipe-book.sort.v1', group: 'recipe-book.group.v1', swipehint: 'recipe-book.swipehint.v1', collapsed: 'recipe-book.collapsed.v1', sample: 'recipe-book.sample.v1', autoclip: 'recipe-book.autoclip.v1', complete: 'recipe-book.complete.v1', ai: 'recipe-book.ai.v1', clip: 'recipe-book.clip.v1', join: 'recipe-book.join-url.v1', haptics: 'recipe-book.haptics.v1', shareimgs: 'recipe-book.shareimgs.v1' };
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode or full: carry on without saving */ } },
  };
  const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

  // ---------- version and diagnostic log ----------
  // The build number comes from version.js (written by the build) and is shown in Settings and at the top of the log. The log keeps
  // what the app did and every error on this phone (RecipeLog, applog.js); Settings copies it with one tap to paste into a chat.
  const LOG = (() => { try { return window.RecipeLog.createLog({ storage: window.localStorage }); } catch (e) { return window.RecipeLog.createLog({}); } })();
  const APP = window.APP_VERSION || { build: 0, sha: 'dev', date: '' };
  const versionText = () => (APP.build ? `גרסה ${APP.build} · ${APP.sha}${APP.date ? ` · ${APP.date}` : ''}` : 'גרסת פיתוח');
  window.addEventListener('error', (e) => LOG.error('js', e.message || 'שגיאה', `${e.filename || ''}:${e.lineno || 0}:${e.colno || 0}`));
  window.addEventListener('unhandledrejection', (e) => LOG.error('js', `promise: ${(e.reason && e.reason.message) || e.reason || ''}`));
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  const ICON = {
    book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    back: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    mic: '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 8"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    people: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M22 20a7 7 0 0 0-4-6.3"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    print: '<path d="M6 9V3h12v6"/><path d="M6 18H4a1 1 0 0 1-1-1v-6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v6a1 1 0 0 1-1 1h-2"/><rect x="6" y="14" width="12" height="7"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    pot: '<path d="M4 11h16v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M2 11h20M9 7c-1.5-2 1.5-3 0-5M15 7c-1.5-2 1.5-3 0-5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    forward: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    up: '<path d="m6 15 6-6 6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
  };
  const icon = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;

  let toastTimer = null;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ---------- theme (auto / light / dark) ----------

  const THEMES = { auto: ['light', 'auto', 'אוטומטי'], light: ['dark', 'sun', 'בהיר'], dark: ['auto', 'moon', 'כהה'] };
  const theme = () => (store.get(KEYS.theme) === 'light' || store.get(KEYS.theme) === 'dark' ? store.get(KEYS.theme) : 'auto');
  function applyTheme() {
    const t = theme();
    if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', t);
    const bars = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.SystemBars; // status-bar icons stay readable
    if (bars && bars.setStyle) { try { bars.setStyle({ style: t === 'dark' ? 'DARK' : t === 'light' ? 'LIGHT' : 'DEFAULT' }); } catch (e) { /* older WebView */ } }
  }
  const themeBtn = () => `<button type="button" class="round" data-act="theme" aria-label="מצב תצוגה: ${THEMES[theme()][2]}">${icon(THEMES[theme()][1])}</button>`;

  // ---------- state and calls ----------

  /** The connection to the repository: { repo: 'owner/name', token, role: 'admin' | 'viewer', key, branch? }, or null (local mode).
   *  `key` says which book of the repository (invite.js): a connection saved before keys existed has none and is the first book, 'recipes'. */
  function loadConn() {
    try {
      const c = JSON.parse(store.get(KEYS.conn) || 'null');
      if (c && typeof c.repo === 'string' && typeof c.token === 'string' && c.token) {
        const key = c.key == null ? Inv.LEGACY_KEY : Inv.parseKey(c.key);
        if (!key) return null; // a key that is not one: damaged
        return { repo: c.repo, token: c.token, role: c.role === 'admin' ? 'admin' : 'viewer', key, ...(typeof c.branch === 'string' && Inv.validBranch(c.branch) ? { branch: c.branch } : {}) };
      }
    } catch (e) { /* damaged: treated as not connected */ }
    return null;
  }

  function readCollapsed() { try { const a = JSON.parse(store.get(KEYS.collapsed) || '[]'); return Array.isArray(a) ? a.filter(x => typeof x === 'string') : []; } catch (e) { return []; } }
  const S = {
    conn: loadConn(),
    role: null,
    recipes: [], loaded: false, offline: false, authError: false, fetchedAt: 0, volatile: false,
    manager: false, openCard: null, pendingInvite: '', // manager mode and the open Settings card live in memory only; a received invitation waits here for the button
    query: '', tag: '', sort: store.get(KEYS.sort) === 'title' ? 'title' : 'new', group: store.get(KEYS.group) === 'category' ? 'category' : 'none', collapsed: new Set(readCollapsed()),
  };
  const isLocal = () => !S.conn;
  const isAdmin = () => S.role === 'admin';

  // The phone's own AI: with a Gemini key (Google AI Studio, free tier) in Settings, the app does the transcribing and extracting itself
  // when it is not connected to a repository (connected, the workflow in GitHub does it). The key stays on this phone. Gemini allows
  // calls from a browser, so no server is involved. An earlier version also took OpenAI and Anthropic keys; they are dropped from the
  // stored object on the first read (no reason to keep a secret nothing uses).
  const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey'; // where a free key is made
  const getAiKeys = () => {
    try {
      const k = JSON.parse(store.get(KEYS.ai) || 'null') || {};
      if ('openai' in k || 'anthropic' in k) store.set(KEYS.ai, k.gemini ? JSON.stringify({ gemini: String(k.gemini) }) : null);
      return { gemini: String(k.gemini || '').trim() };
    } catch (e) { return { gemini: '' }; }
  };
  let aiClient = null, aiSig = '';
  function deviceAi() {
    const { gemini } = getAiKeys();
    if (!gemini) return null;
    if (gemini !== aiSig) { aiSig = gemini; aiClient = window.RecipeAi.createBrowserAi({ geminiKey: gemini }); }
    return aiClient;
  }
  /** Can a recording / a written text be turned into a recipe now (by the workflow in GitHub, or by the phone's own keys)? */
  const canAiAudio = () => !isLocal() || !!getAiKeys().gemini; // one key does both steps
  const canAiText = canAiAudio;

  class ApiError extends Error {
    constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
  }
  const asApiError = (e) => (e instanceof ApiError ? e : new ApiError(e.status || 0, e.code || 'error', e.message || 'משהו השתבש', e.extra));

  // Not connected: the app runs on the phone alone, and local.js answers from IndexedDB.
  let localReady = null;
  function localApi(path, opts) {
    localReady = localReady || (async () => {
      let db;
      try {
        db = await window.RecipeLocal.openIdb();
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // asks the OS not to clear it when space is low
      } catch (e) { db = window.RecipeLocal.memoryDb(); S.volatile = true; }
      if (!store.get(KEYS.sample)) { // the first time: a sample recipe with pictures, to show what a recipe looks like (deletable)
        try { await window.RecipeLocal.seedSample({ db }); store.set(KEYS.sample, '1'); } catch (e) { /* no sample files here (opened from disk): carry on */ }
      }
      return window.RecipeLocal.createLocalApi({ db, makeUrl: (b) => URL.createObjectURL(b), revokeUrl: (u) => URL.revokeObjectURL(u), getAi: deviceAi });
    })();
    return localReady.then(fn => fn(path, opts));
  }

  // Connected: github.js talks to the repository. What it fetched (records by sha, photos, the last list) is kept in
  // IndexedDB so the book opens at once and can be read without a network.
  function ghCache() {
    const mem = window.RecipeGithub.memoryCache();
    let opening = null;
    const open = () => (opening = opening || window.RecipeLocal.openIdb('recipe-book-gh', ['cache']).catch(() => null));
    return {
      async get(k) { const d = await open(); if (d) { try { return await d.get('cache', k); } catch (e) { /* fall through */ } } return mem.get(k); },
      async put(k, v) { const d = await open(); if (d) { try { await d.put('cache', k, v); return; } catch (e) { /* full: keep it in memory */ } } return mem.put(k, v); },
    };
  }
  let ghApi = null;
  function buildGithub(conn) {
    const fn = window.RecipeGithub.createGithubApi({
      repo: conn.repo, token: conn.token, role: conn.role, branch: conn.branch || CFG.branch || 'main', book: Inv.bookDir(conn.key), apiBase: CFG.apiBase || 'https://api.github.com',
      cache: ghCache(), makeUrl: (b) => URL.createObjectURL(b), revokeUrl: (u) => URL.revokeObjectURL(u),
    });
    fn.conn = conn;
    return fn;
  }
  const githubApi = () => (ghApi && ghApi.conn === S.conn ? ghApi : (ghApi = buildGithub(S.conn)));
  const api = (path, opts) => Promise.resolve().then(() => (isLocal() ? localApi(path, opts) : githubApi()(path, opts))).catch((e) => {
    const a = asApiError(e);
    LOG.add(!a.status || a.status >= 500 ? 'error' : 'warn', 'api', `${(opts && opts.method) || 'GET'} ${path} → ${a.status || '?'} ${a.code}`, a.message);
    throw a;
  });

  // Photos from the repository are fetched as blobs (the repo is private: an <img> cannot send the token), so an
  // <img> carries the blob's sha and a placeholder until the picture arrives; one observer fills them in wherever
  // a screen is drawn. Recordings are heavier and load on a tap.
  const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  const isGh = (u) => /^gh:/.test(u || '');
  const imgSrc = (m) => `src="${esc(isGh(m.url) ? PIXEL : m.url)}"${isGh(m.url) ? ` data-gh="${esc(m.url.slice(3))}" data-mime="${esc(m.mime || '')}"` : ''}`;
  const audioEl = (a) => (isGh(a.url)
    ? `<button class="wide" data-act="load-audio" data-gh="${esc(a.url.slice(3))}" data-mime="${esc(a.mime || '')}">${icon('mic')} טעינת ההקלטה${a.size ? ` (${fmtSize(a.size)})` : ''}</button>`
    : `<audio controls preload="none" src="${esc(a.url)}"></audio>`);

  async function hydrate() {
    if (isLocal()) return;
    const nodes = [...document.querySelectorAll('img[data-gh]:not([data-busy])')];
    let next = 0;
    const worker = async () => {
      while (next < nodes.length) {
        const el = nodes[next++];
        el.dataset.busy = '1';
        try { el.src = await githubApi().mediaUrl(el.dataset.gh, el.dataset.mime); }
        catch (e) { delete el.dataset.busy; } // tried again the next time the screen is drawn
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, nodes.length) }, worker));
  }
  const observer = new MutationObserver(() => { hydrate(); if (typeof syncBusy === 'function' && inflight.size) syncBusy(); });
  observer.observe(view, { childList: true, subtree: true });
  observer.observe(document.getElementById('lightbox'), { childList: true, subtree: true });

  function upsert(r) {
    const i = S.recipes.findIndex(x => x.id === r.id);
    if (i >= 0) S.recipes[i] = r; else S.recipes.push(r);
  }

  /** A draft the workflow is working on (or about to): it was uploaded with a recording or text and has no result yet. */
  const processing = (r) => !isLocal() && r.status === 'draft' && !r.error && ((r.stage === 'new' && L.audiosOf(r).length) || (r.stage === 'transcribed' && r.transcript));

  function settingsFormBusy() {
    const token = document.getElementById('gh-token');
    const code = document.getElementById('inv-code');
    return ['gh-form', 'ai-form', 'inv-box'].some((id) => { const f = document.getElementById(id); return !!f && f.contains(document.activeElement); }) || !!(token && token.value) || !!(code && code.value);
  }

  function redraw() {
    const r = parseRoute();
    if ((r.name === 'add' || r.name === 'edit') && isAdmin()) renderTabs(); // never redraw add/edit under someone typing
    else if (r.name === 'list' && document.activeElement && document.activeElement.id === 'q') { renderResults(); renderTabs(); } // keep the caret in the search box
    else if (r.name === 'recipe' && document.activeElement && document.activeElement.id === 'find') renderTabs(); // keep the caret in the find box
    else if (r.name === 'settings' && settingsFormBusy()) renderTabs(); // someone is typing a key: do not wipe it
    else route();
  }

  let refreshTimer = null;
  async function refresh() {
    clearTimeout(refreshTimer);
    try {
      const list = await api('/api/recipes');
      S.recipes = list.recipes; S.role = list.role; S.offline = !!list.offline; S.authError = false;
    } catch (e) {
      if (isLocal()) console.error('local storage failed', e);
      else if (e.status === 401) S.authError = true; else S.offline = true;
    }
    S.loaded = true; S.fetchedAt = Date.now();
    redraw();
    // drafts being processed by the workflow: look again soon, so the result shows up on its own
    if (S.recipes.some(processing)) refreshTimer = setTimeout(() => { if (document.visibilityState === 'visible') refresh(); }, 10000);
  }

  // ---------- routing ----------

  function parseRoute() {
    const h = location.hash.replace(/^#/, '') || '/';
    let m;
    if ((m = /^\/r\/([a-f0-9]+)$/.exec(h))) return { name: 'recipe', id: m[1] };
    if ((m = /^\/edit\/([a-f0-9]+)$/.exec(h))) return { name: 'edit', id: m[1] };
    if (h === '/add') return { name: 'add' };
    if (h === '/settings') return { name: 'settings' };
    return { name: 'list' };
  }
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

  function renderTabs() {
    const r = parseRoute();
    const tabs = [['#/', 'מתכונים', 'book', ['list', 'recipe']], ...(isAdmin() ? [['#/add', 'הוספה', 'plus', ['add', 'edit']]] : []), ['#/settings', 'הגדרות', 'sliders', ['settings']]];
    tabbar.innerHTML = tabs.map(([href, label, ic, names]) => `<a href="${href}"${names.includes(r.name) ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('');
  }

  let leaving = null; // cleanup for the screen being left (wake lock, recorder, waiting for the workflow)
  function route() {
    if (leaving) { leaving(); leaving = null; }
    closePhoto();
    const r = parseRoute();
    if ((r.name === 'add' || r.name === 'edit') && !isAdmin()) { if (S.loaded) { location.hash = '#/'; return; } }
    if (S.authError && r.name !== 'settings') { location.hash = '#/settings'; return; }
    window.scrollTo(0, 0);
    ({ list: viewList, recipe: viewRecipe, add: viewAdd, edit: viewEdit, settings: viewSettings }[r.name])(r);
    renderTabs();
  }

  // ---------- connecting to the repository ----------

  const dropGhCache = () => { try { indexedDB.deleteDatabase('recipe-book-gh'); } catch (e) { /* nothing cached */ } };

  /** Checks the repository, the token and the book (throws with the reason, in Hebrew), then keeps them.
   *  `key`: the key of a book that is in the repository (it must exist: a mistyped key never starts an empty book), or null to start a new
   *  book of one's own, which needs a key that can write. Returns { writable, created }. */
  async function connectBook({ repo: repoText, token: tokenText, key, branch }) {
    const repo = L.parseRepo(repoText);
    if (!repo) throw new ApiError(0, 'bad_repo', 'כתבו את שם הריפו כך: בעלים/שם (למשל byair74/recipe-book)');
    const token = String(tokenText || '').trim();
    if (!token) throw new ApiError(0, 'no_token', 'הדביקו את מפתח הגישה של GitHub');
    const fresh = !key;
    const conn = { repo, token, role: 'viewer', key: fresh ? Inv.newKey() : key, ...(branch ? { branch } : {}) };
    const call = buildGithub(conn);
    const ping = await call('/api/ping', { probeWrite: true }).catch((e) => { throw asApiError(e); });
    conn.role = ping.canWrite ? 'admin' : 'viewer'; // what the key can really do decides (a read-only key is the family's)
    let created = false;
    if (fresh) {
      if (!ping.canWrite) throw new ApiError(403, 'read_only', 'כדי להתחיל ספר חדש צריך מפתח עם הרשאת כתיבה. בקשו הזמנה לספר קיים');
      created = !!(await call('/api/book', { method: 'POST' }).catch((e) => { throw asApiError(e); })).created;
    } else if (!(await call('/api/book').catch((e) => { throw asApiError(e); })).exists) {
      throw new ApiError(404, 'no_book', 'לא נמצא בריפו ספר עם המפתח הזה. בדקו שהוא הועתק נכון');
    }
    if (S.conn && (S.conn.repo !== conn.repo || S.conn.key !== conn.key)) dropGhCache(); // another book: what was kept of the last one goes
    S.conn = conn; ghApi = null;
    store.set(KEYS.conn, JSON.stringify(conn));
    Object.assign(S, { recipes: [], loaded: false, authError: false, offline: false, role: conn.role, pendingInvite: '' });
    return { writable: !!ping.canWrite, created };
  }

  /** Forgets the connection and what was cached from the repository (it is private data) and goes back to the local book. */
  function disconnect() {
    store.set(KEYS.conn, null);
    S.conn = null; ghApi = null;
    dropGhCache();
    Object.assign(S, { recipes: [], loaded: false, authError: false, offline: false, role: 'admin' });
  }

  // ---------- list ----------

  // A photo placed on a step is shown with that step; the others (the dish itself) are the recipe's general photos.
  const isStepImage = (r, im) => im.step >= 1 && im.step <= (r.steps || []).length;
  const generalImages = (r) => (r.images || []).filter(im => !isStepImage(r, im));
  // the photos in the order the page shows them (the general ones, then those of the steps by step number): what the viewer pages through
  const viewerImages = (r) => [...generalImages(r), ...(r.images || []).filter(im => isStepImage(r, im)).sort((a, b) => a.step - b.step)];
  // The picture at the top of a recipe: the photo number `i` of viewerImages (swiping it moves to the others), with its place and, for a step's photo, the step.
  function heroInner(r, i, dir) {
    const list = viewerImages(r), im = list[i];
    return `<img alt="" ${imgSrc(im)} data-act="photo" data-i="${i}" draggable="false"${dir ? ` class="in-${dir}"` : ''}>${list.length > 1 ? `<span class="herocount">${i + 1}/${list.length}${isStepImage(r, im) ? ` · שלב ${im.step}` : ''}</span>` : ''}`;
  }

  const placeholder = `<div class="thumb">${icon('pot')}</div>`;
  function cardHtml(r, draft) {
    const img = generalImages(r)[0] || (r.images && r.images[0]);
    return `<a class="rcard" href="#/${draft ? 'edit' : 'r'}/${r.id}">
      ${img ? `<div class="thumb"><img loading="lazy" alt="" ${imgSrc(img)}></div>` : placeholder}
      <div class="rbody"><h3>${esc(r.title || 'ללא שם')}</h3>${r.storyteller ? `<p>${esc(r.storyteller)}</p>` : ''}${draft ? `<span class="badge">${r.error ? 'העיבוד נכשל' : processing(r) ? 'מעבד…' : !isLocal() && r.stage === 'extracted' ? 'מוכן לבדיקה' : 'טיוטה'}</span>` : ''}</div></a>`;
  }

  function viewList() {
    const published = S.recipes.filter(r => r.status === 'published');
    const drafts = isAdmin() ? S.recipes.filter(r => r.status === 'draft') : [];
    view.innerHTML = `
      <header class="appbar"><h1>ספר המתכונים</h1><p id="count">${published.length ? nRecipes(published.length) : ''}</p>${themeBtn()}</header>
      ${S.authError ? '<div class="banner err">המפתח של GitHub לא תקין או שפג תוקפו. אפשר להחליף אותו בהגדרות.</div>' : ''}
      ${S.offline ? '<div class="banner">אין חיבור לאינטרנט, מוצגים המתכונים האחרונים ששמרתי במכשיר</div>' : ''}
      ${S.volatile ? '<div class="banner err">הדפדפן לא מאפשר לשמור נתונים במכשיר, ולכן המתכונים יימחקו כשסוגרים את האפליקציה</div>' : ''}
      ${!S.loaded && !S.recipes.length ? '<div class="empty"><div class="spin" style="margin:0 auto"></div></div>' : ''}
      <div class="search">${icon('search')}<input id="q" type="search" placeholder="חיפוש לפי שם, מרכיב או מי סיפר" value="${esc(S.query)}" autocomplete="off" enterkeyhint="search" aria-label="חיפוש מתכונים" role="combobox" aria-expanded="false" aria-controls="sugg"><ul id="sugg" class="sugg" role="listbox" hidden></ul></div>
      <div id="chips" class="chips"></div>
      <div id="drafts"></div>
      <div id="results"></div>`;
    renderDrafts(drafts);
    renderResults();
  }

  // ---------- spelling hints (glued words, kitchen typos) ----------
  // Under the same text boxes: what Logic.spellHints finds in the text as chips ("שמיםמעט ← שמים מעט", "בשיר ← בסיר"); a tap fixes
  // that one place. Offered, never applied alone: dictated text is where these slips come from, and it is the person's text.

  const spellBox = (id) => `<div class="tagsugg spellhint" data-for="${id}"></div>`;
  function renderSpell(ta) {
    const box = ta && ta.id && document.querySelector(`.spellhint[data-for="${ta.id}"]`);
    if (!box) return;
    const hints = L.spellHints(ta.value, { join: ta.id === 'f-steps' }).slice(0, 4);
    box.innerHTML = hints.length ? `<span class="note">אולי לתקן:</span>${hints.map((h, i) => `<button type="button" data-act="spell-fix" data-for="${ta.id}" data-i="${i}">${h.kind === 'join' ? `לאחד עם השלב הקודם: ${esc(h.label)}` : `${esc(h.from)} ← ${esc(h.to)}`}</button>`).join('')}` : '';
  }
  let spellTimer = null;
  const scheduleSpell = (ta) => { clearTimeout(spellTimer); spellTimer = setTimeout(() => renderSpell(ta), 400); };
  const renderSpellAll = () => document.querySelectorAll('textarea[data-complete]').forEach(renderSpell);
  function fixSpell(id, i) {
    const ta = document.getElementById(id);
    if (!ta) return;
    const h = L.spellHints(ta.value, { join: id === 'f-steps' })[i];
    if (!h || ta.value.slice(h.index, h.index + h.from.length) !== h.from) { renderSpell(ta); return; } // the text changed meanwhile
    ta.value = ta.value.slice(0, h.index) + h.to + ta.value.slice(h.index + h.from.length);
    ta.dispatchEvent(new Event('input', { bubbles: true })); // the screens keep what is typed (A.text, E.values) from this event
    LOG.info('spell', h.kind === 'join' ? `איחוד: ${h.label}` : `${h.from} ← ${h.to}`);
    renderSpell(ta);
  }

  // ---------- word completion while writing ----------
  // In the text boxes where a recipe is written (the add screen's text, the edit form's ingredients, steps and notes) a bar of
  // up to five words sits above the keyboard: the word being typed completed from its second letter, or after a space the words
  // that usually follow the last one (complete.js has the rules). Tapping one puts it in with a space after it. The bar is outside
  // the screens (a body child), so redrawing a screen does not lose it; the tab bar steps aside while it is up (body.typing).

  const completeOn = () => store.get(KEYS.complete) !== 'off';
  const isCompleteField = (el) => !!el && el.tagName === 'TEXTAREA' && el.hasAttribute('data-complete');
  let cIdx = null, cSig = '', cState = null, cFrame = 0;

  /** The vocabulary, rebuilt when a recipe is added, changed or removed. */
  function completeIndex() {
    const sig = S.recipes.length + ':' + S.recipes.reduce((m, r) => ((r.updatedAt || '') > m ? r.updatedAt : m), '');
    if (!cIdx || sig !== cSig) { cSig = sig; cIdx = window.RecipeComplete.buildIndex(S.recipes); }
    return cIdx;
  }
  function completeStrip() {
    let el = document.getElementById('wsugg');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wsugg'; el.hidden = true;
      el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'השלמת מילים');
      document.body.appendChild(el);
    }
    return el;
  }
  /** Above the keyboard: when the page is not resized for it, the visual viewport ends higher than the window. */
  function placeComplete() {
    const el = document.getElementById('wsugg'), vv = window.visualViewport;
    if (el && !el.hidden) el.style.bottom = (vv ? Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height))) : 0) + 'px';
  }
  function hideComplete() {
    cState = null;
    const el = document.getElementById('wsugg');
    if (el) el.hidden = true;
    document.body.classList.remove('typing');
  }
  function renderComplete() {
    cFrame = 0;
    const el = document.activeElement;
    if (!completeOn() || !isCompleteField(el) || el.selectionStart !== el.selectionEnd) { hideComplete(); return; }
    const r = window.RecipeComplete.suggest(completeIndex(), el.value, el.selectionStart, { limit: 5 });
    if (!r.words.length) { hideComplete(); return; }
    cState = { el, start: r.start, caret: el.selectionStart, words: r.words };
    const bar = completeStrip();
    bar.innerHTML = r.words.map((w, i) => `<button type="button" data-act="complete" data-i="${i}">${esc(w)}</button>`).join('');
    bar.hidden = false;
    document.body.classList.add('typing');
    placeComplete();
  }
  const scheduleComplete = () => { if (!cFrame) cFrame = requestAnimationFrame(renderComplete); };

  function pickComplete(i) {
    if (!cState || !cState.words[i]) return;
    const { el, start, caret, words } = cState;
    const r = window.RecipeComplete.applyCompletion(el.value, caret, words[i], start);
    el.value = r.text;
    el.setSelectionRange(r.caret, r.caret);
    el.dispatchEvent(new Event('input', { bubbles: true })); // the screens keep what is typed (A.text, E.values) from this event
    el.focus();
    renderComplete();
  }

  document.addEventListener('input', (ev) => { if (isCompleteField(ev.target)) { scheduleComplete(); scheduleSpell(ev.target); } });
  document.addEventListener('selectionchange', () => { if (isCompleteField(document.activeElement)) scheduleComplete(); });
  document.addEventListener('focusin', (ev) => { if (isCompleteField(ev.target)) scheduleComplete(); });
  document.addEventListener('focusout', (ev) => { if (isCompleteField(ev.target)) hideComplete(); });
  window.addEventListener('hashchange', hideComplete);
  // a tap on a word must not take the focus (and with it the keyboard) from the text box
  document.addEventListener('mousedown', (ev) => { if (ev.target.closest && ev.target.closest('#wsugg')) ev.preventDefault(); });
  if (window.visualViewport) ['resize', 'scroll'].forEach((e) => window.visualViewport.addEventListener(e, placeComplete));

  // ---------- suggestions while typing in the search box ----------
  // Under the box: tags, recipe titles, ingredients and who told the recipes that complete the word being typed (logic.js
  // `suggestSearch`). A tag sets the tag filter, a title opens the recipe, the others complete the query.

  let SUGG = [];
  const SUGG_LABEL = { tag: 'תגית', title: 'מתכון', ingredient: 'מרכיב', teller: 'מי סיפר' };

  function hideSugg() {
    const ul = document.getElementById('sugg'), q = document.getElementById('q');
    SUGG = [];
    if (ul) { ul.hidden = true; ul.innerHTML = ''; }
    if (q) q.setAttribute('aria-expanded', 'false');
  }

  function renderSugg() {
    const ul = document.getElementById('sugg'), q = document.getElementById('q');
    if (!ul || !q) return;
    const published = S.recipes.filter(r => r.status === 'published');
    SUGG = q === document.activeElement ? L.suggestSearch(published, S.query) : [];
    if (!SUGG.length) { hideSugg(); return; }
    const typed = S.query.trim().split(/\s+/).pop();
    ul.innerHTML = SUGG.map((x, i) => `<li role="option"><button type="button" data-act="sugg" data-i="${i}"><span class="stype">${SUGG_LABEL[x.type]}</span><span class="stext">${markup(x.text, typed)}</span></button></li>`).join('');
    ul.hidden = false;
    q.setAttribute('aria-expanded', 'true');
  }

  function pickSuggestion(i) {
    const x = SUGG[i], q = document.getElementById('q');
    if (!x) return;
    hideSugg();
    if (x.type === 'title') { S.query = ''; if (q) q.value = ''; go('#/r/' + x.id); return; }
    if (x.type === 'tag') { S.tag = x.text; S.query = ''; } else S.query = x.text;
    if (q) { q.value = S.query; q.blur(); } // the results are what is wanted now: put the keyboard away
    renderResults();
  }

  function renderDrafts(drafts) {
    const el = document.getElementById('drafts');
    if (!el) return;
    el.innerHTML = drafts.length ? `<h2 class="sec">${isLocal() ? 'טיוטות' : 'טיוטות לבדיקה'} (${drafts.length})</h2><div class="grid">${drafts.map(r => cardHtml(r, true)).join('')}</div>` : '';
  }

  const NO_CAT = '\u0001none';
  function renderResults() {
    const published = S.recipes.filter(r => r.status === 'published');
    const tags = L.allTags(published).slice(0, 14);
    if (S.tag && !tags.some(t => t.tag === S.tag)) S.tag = '';
    document.getElementById('chips').innerHTML = tags.length
      ? `<button class="chip" data-act="tag" data-tag="" aria-pressed="${!S.tag}">הכול</button>` + tags.map(t => `<button class="chip" data-act="tag" data-tag="${esc(t.tag)}" aria-pressed="${S.tag === t.tag}">${esc(t.tag)}</button>`).join('')
      : '';
    const searching = L.tokens(S.query).length > 0;
    let list = L.searchRecipes(published, S.query, { tag: S.tag });
    if (!searching) list = L.sortRecipes(list, S.sort);
    const el = document.getElementById('results');
    if (!published.length) {
      el.innerHTML = S.loaded || S.recipes.length ? `<div class="empty">${icon('book')}<p>עוד אין מתכונים בספר.</p>${isAdmin() ? '<a class="btn primary" href="#/add">הוספת המתכון הראשון</a>' : ''}</div>` : '';
      return;
    }
    if (!list.length) { el.innerHTML = `<div class="empty">${icon('search')}<p>לא נמצאו מתכונים${searching ? ` ל־״${esc(S.query.trim())}״` : ''}.</p></div>`; return; }
    const grouped = !searching && !S.tag && S.group === 'category';
    const bar = searching ? `<div class="sortbar"><span>${nResults(list.length)}</span></div>`
      : `<div class="sortbar"><span>${nRecipes(list.length)}</span><span class="sortbtns">${S.tag ? '' : `<button class="link" data-act="group" aria-pressed="${grouped}">קיבוץ: ${grouped ? 'לפי קטגוריות' : 'ללא'}</button>`}<button class="link" data-act="sort">סדר: ${S.sort === 'new' ? 'חדשים קודם' : 'לפי א׳–ב׳'}</button></span></div>`;
    if (!grouped) { el.innerHTML = `${bar}<div class="grid">${list.map(r => cardHtml(r, false)).join('')}</div>`; return; }
    // one heading per category (tap to fold it); the recipes keep the chosen order inside it
    el.innerHTML = bar + L.groupByCategory(list).map(g => {
      const key = g.none ? NO_CAT : L.norm(g.name);
      const open = !S.collapsed.has(key);
      return `<section class="cat"><button type="button" class="cathead" data-act="cat-toggle" data-cat="${esc(key)}" aria-expanded="${open}"><span class="catname">${g.none ? 'ללא תגית' : esc(g.name)}</span><span class="catn">${g.recipes.length}</span>${icon('down')}</button>${open ? `<div class="grid">${g.recipes.map(r => cardHtml(r, false)).join('')}</div>` : ''}</section>`;
    }).join('');
  }


  // ---------- one recipe ----------

  let wake = null;
  async function setWake(on) {
    try {
      if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen');
      else if (wake) { await wake.release(); wake = null; }
    } catch (e) { wake = null; }
  }

  function viewRecipe({ id }) {
    const r = S.recipes.find(x => x.id === id);
    if (!r) {
      view.innerHTML = `<div class="topbtns"><button data-act="home" aria-label="חזרה">${icon('back')}</button></div>` +
        (S.loaded ? `<div class="empty">${icon('book')}<p>המתכון לא נמצא.</p></div>` : '<div class="empty"><div class="spin" style="margin:0 auto"></div></div>');
      return;
    }
    const meta = [
      r.storyteller && `<span>${icon('user')}${esc(r.storyteller)}</span>`,
      r.time && `<span>${icon('clock')}${esc(r.time)}</span>`,
      r.servings && `<span>${icon('people')}${esc(r.servings)}</span>`,
    ].filter(Boolean).join('');
    const imgs = viewerImages(r), general = generalImages(r);
    if (R.id !== id) R = { id, find: S.query || '', cur: 0, hero: 0 }; // opened from a list search: that search is applied inside the recipe
    view.innerHTML = `
      <div class="topbtns">
        <button data-act="home" aria-label="חזרה לרשימה">${icon('back')}</button>
        <span class="row">
          <button data-act="copy-menu" aria-label="העתקת המתכון">${icon('copy')}</button>
          <button data-act="print" aria-label="הדפסת המתכון">${icon('print')}</button>
          <button data-act="share" aria-label="שיתוף המתכון">${icon('share')}</button>
          ${isAdmin() ? `<a class="btn" href="#/edit/${r.id}" aria-label="עריכה">${icon('edit')}</a>` : ''}
        </span>
      </div>
      ${general[0] ? `<div class="hero">${heroInner(r, Math.min(R.hero || 0, imgs.length - 1))}</div>` : ''}
      <h1 class="rtitle" data-hl>${esc(r.title)}</h1>
      ${meta ? `<div class="meta">${meta}</div>` : ''}
      ${(r.tags || []).length ? `<div class="tags">${r.tags.map(t => `<a href="#/" data-act="tag-go" data-tag="${esc(t)}">${esc(t)}</a>`).join('')}</div>` : ''}
      <div class="findbar" role="search">
        <div class="search">${icon('search')}<input id="find" type="search" placeholder="חיפוש בתוך המתכון" value="${esc(R.find)}" autocomplete="off" enterkeyhint="next" aria-label="חיפוש בתוך המתכון"></div>
        <span id="find-count" class="found" aria-live="polite"></span>
        <button type="button" data-act="find-prev" aria-label="ההתאמה הקודמת">${icon('up')}</button>
        <button type="button" data-act="find-next" aria-label="ההתאמה הבאה">${icon('down')}</button>
      </div>
      ${L.audiosOf(r).length ? `<div class="card"><h2>${L.audiosOf(r).length > 1 ? 'ההקלטות המקוריות' : 'ההקלטה המקורית'}</h2>${L.audiosOf(r).map((a, i, all) => `${all.length > 1 ? `<p class="note">הקלטה ${i + 1}</p>` : ''}${audioEl(a)}`).join('')}</div>` : ''}
      ${(r.ingredients || []).length ? `<div class="card ing"><div class="cardhead"><h2>מרכיבים</h2><button type="button" class="link copybtn" data-act="copy-part" data-part="ingredients" aria-label="העתקת המרכיבים">${icon('copy')} העתקה</button></div>${r.ingredients.map(g => `${g.title ? `<h3 data-hl>${esc(g.title)}</h3>` : ''}<ul>${g.items.map(i => `<li data-act="tick"><span data-hl>${esc(i)}</span></li>`).join('')}</ul>`).join('')}</div>` : ''}
      ${(r.steps || []).length ? `<div class="card"><div class="cardhead"><h2>אופן ההכנה</h2><button type="button" class="link copybtn" data-act="copy-part" data-part="steps" aria-label="העתקת אופן ההכנה">${icon('copy')} העתקה</button></div><ol class="steps">${r.steps.map((s, i) => { const mine = imgs.filter(im => im.step === i + 1); return `<li><div class="stepbody"><span data-hl>${esc(s)}</span></div>${mine.length ? `<div class="stepimgs">${mine.map(im => `<button type="button" class="sph" data-act="photo" data-i="${imgs.indexOf(im)}" aria-label="תמונה של שלב ${i + 1}"><img loading="lazy" alt="" ${imgSrc(im)}></button>`).join('')}</div>` : ''}</li>`; }).join('')}</ol>${'wakeLock' in navigator ? '<label class="check"><input type="checkbox" data-act="wake"> השאר את המסך דלוק בזמן הבישול</label>' : ''}</div>` : ''}
      ${(r.notes || []).length ? `<div class="card notes"><div class="cardhead"><h2>הערות וסודות</h2><button type="button" class="link copybtn" data-act="copy-part" data-part="notes" aria-label="העתקת ההערות">${icon('copy')} העתקה</button></div>${r.notes.map(n => `<p data-hl>${esc(n)}</p>`).join('')}</div>` : ''}
      ${general.length > 1 ? `<div class="card"><h2>תמונות</h2><div class="gallery">${general.map((im, i) => `<button class="ph" data-act="photo" data-i="${imgs.indexOf(im)}" aria-label="תמונה ${i + 1}"><img loading="lazy" alt="" ${imgSrc(im)}></button>`).join('')}</div></div>` : ''}`;
    leaving = () => setWake(false);
    applyFind(false);
  }

  // ---------- finding inside a recipe ----------
  // The search box under the title highlights every word of the recipe that matches (same Hebrew-aware matching as the list
  // search: "בצל" also finds "הבצלים"), counts them and steps through them. Coming from the list with a search typed there
  // opens the recipe with that search already applied. The text is highlighted in place (an element's own text is kept in
  // data-t), so ticked ingredients stay ticked while typing.

  let R = { id: null, find: '', cur: 0, hero: 0 }; // hero: which photo the picture at the top shows (swipe it to see the others)

  function markup(text, query) {
    const ranges = L.matchRanges(text, query);
    let out = '', pos = 0;
    for (const [a, b] of ranges) { out += esc(text.slice(pos, a)) + '<mark>' + esc(text.slice(a, b)) + '</mark>'; pos = b; }
    return out + esc(text.slice(pos));
  }

  function applyFind(jump) {
    const q = R.find.trim();
    document.querySelectorAll('#view [data-hl]').forEach((el) => {
      if (el.dataset.t === undefined) el.dataset.t = el.textContent;
      el.innerHTML = q ? markup(el.dataset.t, q) : esc(el.dataset.t);
    });
    const marks = Array.from(document.querySelectorAll('#view mark'));
    R.cur = marks.length ? Math.min(jump ? 0 : R.cur, marks.length - 1) : 0;
    stepFind(0, jump, marks);
  }

  /** Moves to the next (+1) or previous (-1) match; 0 only refreshes the count and the current mark. */
  function stepFind(by, scroll, marks) {
    marks = marks || Array.from(document.querySelectorAll('#view mark'));
    const out = document.getElementById('find-count');
    if (!marks.length) { if (out) out.textContent = R.find.trim() ? 'אין התאמות' : ''; return; }
    R.cur = (R.cur + by + marks.length) % marks.length;
    marks.forEach((m, i) => m.classList.toggle('cur', i === R.cur));
    if (out) out.textContent = `${R.cur + 1} מתוך ${marks.length}`;
    if (scroll || by) marks[R.cur].scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ---------- lightbox ----------

  // The photo viewer. A swipe along the screen moves between the photos: the picture follows the finger, and past a short distance the
  // next or the previous one slides in. The page is right to left, so the NEXT photo is to the left (like the arrow buttons): the finger
  // moving to the right brings the next one, to the left the previous one. The buttons and the arrow keys do the same.
  let box = { images: [], i: 0, labels: [] };
  // a short line that says the pictures can be swiped, for the first few times the viewer is opened (until one swipe is made)
  const hintLeft = () => (Number(store.get(KEYS.swipehint)) || 0) < 3;
  const hintOpened = () => { const n = Number(store.get(KEYS.swipehint)) || 0; if (n < 3) store.set(KEYS.swipehint, String(n + 1)); };
  let lbSwiped = 0; // when the last swipe ended: the click that can follow it must not close the viewer
  function showPhoto(images, i, dir, labels) {
    box = { images, i: (i + images.length) % images.length, labels: labels || box.labels || [] };
    const lb = document.getElementById('lightbox');
    lb.hidden = false;
    lb.innerHTML = `<img alt="" ${imgSrc(box.images[box.i])} data-act="lb-close" draggable="false"${dir ? ` class="in-${dir}"` : ''}>
      <button class="close" data-act="lb-close" aria-label="סגירה">${icon('x')}</button>
      ${images.length > 1 && hintLeft() ? '<span class="hint">אפשר להחליק ימינה ושמאלה כדי לעבור בין התמונות</span>' : ''}
      ${images.length > 1 ? `<button class="prev" data-act="lb-prev" aria-label="הקודמת">${icon('back')}</button><button class="next" data-act="lb-next" aria-label="הבאה">${icon('forward')}</button><span class="count" aria-live="polite">${box.i + 1}/${images.length}${box.labels[box.i] ? ` · שלב ${box.labels[box.i]}` : ''}</span>` : ''}`;
  }
  (function swipeInLightbox() {
    const lb = document.getElementById('lightbox');
    let sw = null;
    lb.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1 || box.images.length < 2) { sw = null; if (e.touches.length === 1) LOG.info('swipe', 'אין עם מה להחליף', { photos: box.images.length }); return; }
      sw = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, dy: 0, moves: 0, locked: false };
    }, { passive: true });
    lb.addEventListener('touchmove', (e) => {
      if (!sw || e.touches.length !== 1) return;
      sw.dx = e.touches[0].clientX - sw.x;
      const dy = sw.dy = e.touches[0].clientY - sw.y;
      sw.moves++;
      if (!sw.locked && Math.abs(sw.dx) > 10 && Math.abs(sw.dx) > Math.abs(dy)) sw.locked = true; // along the screen: it is a swipe, not a scroll or a tap
      if (!sw.locked) return;
      e.preventDefault();
      const img = lb.querySelector('img');
      if (img) { img.style.transition = 'none'; img.style.transform = `translateX(${sw.dx}px)`; }
    }, { passive: false });
    const end = (ev) => {
      if (!sw) return;
      const s = sw; sw = null;
      if (s.locked) lbSwiped = Date.now();
      // far enough, or a quick flick (a finger that moves little but fast): both turn the page
      const quick = Date.now() - s.t < 350 && Math.abs(s.dx) > 24 && Math.abs(s.dx) > 1.5 * Math.abs(s.dy);
      const go = s.locked && (Math.abs(s.dx) > Math.max(50, window.innerWidth * 0.15) || quick);
      if (s.moves) LOG.info('swipe', go ? 'עברה לתמונה אחרת' : 'לא עברה', { dx: Math.round(s.dx), dy: Math.round(s.dy), moves: s.moves, locked: s.locked, event: ev && ev.type }); // the touchcancel case is the one to look for
      if (go) { store.set(KEYS.swipehint, '3'); showPhoto(box.images, box.i + (s.dx > 0 ? 1 : -1), s.dx > 0 ? 'next' : 'prev'); }
      else { const img = lb.querySelector('img'); if (img) { img.style.transition = 'transform .18s'; img.style.transform = ''; } } // not far enough: back to the middle
    };
    lb.addEventListener('touchend', end);
    lb.addEventListener('touchcancel', end);
  })();
  // Swiping the picture at the top of a recipe: the same gesture as in the viewer (the page is right to left: the finger moving right brings
  // the next photo), over every photo of the recipe in page order. Vertical movement is left to the page (`touch-action: pan-y` on .hero).
  let heroSwiped = 0; // when the last swipe ended: the click that can follow it must not open the viewer
  (function swipeHero() {
    let sw = null;
    const recipe = () => S.recipes.find(x => x.id === parseRoute().id);
    view.addEventListener('touchstart', (e) => {
      sw = null;
      const hero = e.target.closest && e.target.closest('.hero');
      const r = hero && recipe();
      if (!r || e.touches.length !== 1 || viewerImages(r).length < 2) return;
      sw = { hero, r, x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dx: 0, dy: 0, moves: 0, locked: false };
    }, { passive: true });
    view.addEventListener('touchmove', (e) => {
      if (!sw || e.touches.length !== 1) return;
      sw.dx = e.touches[0].clientX - sw.x;
      const dy = sw.dy = e.touches[0].clientY - sw.y;
      sw.moves++;
      if (!sw.locked && Math.abs(sw.dx) > 10 && Math.abs(sw.dx) > Math.abs(dy)) sw.locked = true; // along the screen: a swipe; otherwise the page scrolls
      if (!sw.locked) return;
      if (e.cancelable) e.preventDefault();
      const img = sw.hero.querySelector('img');
      if (img) { img.style.transition = 'none'; img.style.transform = `translateX(${sw.dx}px)`; }
    }, { passive: false });
    const end = (ev) => {
      if (!sw) return;
      const s = sw; sw = null;
      if (s.locked) heroSwiped = Date.now();
      const quick = Date.now() - s.t < 350 && Math.abs(s.dx) > 24 && Math.abs(s.dx) > 1.5 * Math.abs(s.dy);
      const go = s.locked && (Math.abs(s.dx) > Math.max(50, window.innerWidth * 0.15) || quick);
      if (s.locked) LOG.info('swipe', go ? 'התמונה בראש המתכון עברה' : 'התמונה בראש המתכון לא עברה', { dx: Math.round(s.dx), dy: Math.round(s.dy), moves: s.moves, event: ev && ev.type });
      if (go) {
        const n = viewerImages(s.r).length;
        R.hero = (Math.min(R.hero || 0, n - 1) + (s.dx > 0 ? 1 : -1) + n) % n;
        s.hero.innerHTML = heroInner(s.r, R.hero, s.dx > 0 ? 'next' : 'prev');
      } else { const img = s.hero.querySelector('img'); if (img) { img.style.transition = 'transform .18s'; img.style.transform = ''; } } // not far enough: back to the middle
    };
    view.addEventListener('touchend', end);
    view.addEventListener('touchcancel', end);
  })();
  document.addEventListener('keydown', (ev) => {
    const lb = document.getElementById('lightbox');
    if (lb.hidden) return;
    if (ev.key === 'Escape') closePhoto();
    else if (ev.key === 'ArrowLeft' && box.images.length > 1) showPhoto(box.images, box.i + 1, 'next');   // right to left: the next one is on the left
    else if (ev.key === 'ArrowRight' && box.images.length > 1) showPhoto(box.images, box.i - 1, 'prev');
  });
  // closing the viewer: the picture at the top of the recipe shows the photo that was last looked at in it
  function closePhoto() {
    document.getElementById('lightbox').hidden = true;
    const h = document.querySelector('.hero'), r = h && S.recipes.find(x => x.id === parseRoute().id);
    if (r && R.id === r.id && box.images.length === viewerImages(r).length && box.i !== R.hero) { R.hero = box.i; h.innerHTML = heroInner(r, box.i); }
  }

  // ---------- adding a recipe: recording + photos ----------

  const A = { mode: 'audio', audios: [], photos: [], text: '', title: '', storyteller: '', recording: false, secs: 0, busy: false, steps: [], leave: false, claudeAnswer: '', claude: null };
  let rec = null; // { recorder, stream, chunks, timer }

  function resetAdd() {
    A.audios.forEach(a => URL.revokeObjectURL(a.url));
    A.photos.forEach(p => URL.revokeObjectURL(p.url));
    Object.assign(A, { mode: 'audio', audios: [], photos: [], text: '', title: '', storyteller: '', recording: false, secs: 0, busy: false, steps: [], leave: false, claudeAnswer: '', claude: null });
  }

  const nRecipes = (n) => (n === 1 ? 'מתכון אחד' : `${n} מתכונים`);
  const nResults = (n) => (n === 1 ? 'תוצאה אחת' : `${n} תוצאות`);
  const fmtSize = (b) => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1048576).toFixed(1)}MB`);
  const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  // ---------- sorting a text out with Claude by hand (no key) ----------
  // Not connected: the text is copied with the instructions, the person pastes it into their own chat with Claude and pastes
  // the answer back; the recipe is then made from the answer (RecipeAi.parseChatAnswer) instead of the rule-based split.

  const claudeCard = () => `<div class="card"><h2>סידור עם Claude (בלי מפתח)</h2>
        <p class="note">אם יש לכם חשבון Claude, אפשר לסדר בו את הטקסט, בלי מפתח ובלי תשלום נוסף:</p>
        <ol class="note keysteps"><li>כתבו או הדביקו את המתכון בתיבה שלמעלה, ולחצו ״העתקה ל-Claude״.</li><li>הדביקו בשיחה ב-Claude ושלחו.</li><li>העתיקו את התשובה (כפתור ההעתקה שליד בלוק הקוד), חזרו לכאן והדביקו אותה.</li></ol>
        <button type="button" class="wide" data-act="claude-copy">העתקה ל-Claude</button>
        <label for="a-claude">התשובה של Claude</label>
        <textarea id="a-claude" data-a="claudeAnswer" rows="4" dir="auto" placeholder="מדביקים כאן את התשובה">${esc(A.claudeAnswer)}</textarea>
        <p id="claude-msg" class="msg err" role="alert"></p>
        <div class="row grow"><button type="button" data-act="claude-paste">הדבקה מהלוח</button><button type="button" class="primary" data-act="claude-apply">יצירת המתכון מהתשובה</button></div></div>`;
  const claudeMsg = (t) => { const el = document.getElementById('claude-msg'); if (el) el.textContent = t || ''; };

  async function copyForClaude() {
    const text = A.text.trim();
    if (!text) { claudeMsg('כתבו או הדביקו קודם את המתכון בתיבה שלמעלה'); return; }
    claudeMsg('');
    const ok = await copyText(window.RecipeAi.buildChatPrompt(text, { title: A.title.trim(), storyteller: A.storyteller.trim() }));
    LOG.add(ok ? 'info' : 'warn', 'claude', ok ? 'הועתקה בקשה ל-Claude' : 'ההעתקה ל-Claude נכשלה', { chars: text.length });
    toast(ok ? 'הועתק. הדביקו בשיחה עם Claude, ואז העתיקו את התשובה' : 'לא הצלחתי להעתיק את הבקשה');
  }
  async function pasteClaudeAnswer() {
    const item = await readClipboard({ silent: false });
    if (!item || !item.text) { claudeMsg(item && item.problem ? item.problem : 'אין טקסט בלוח. העתיקו קודם את התשובה של Claude'); return; }
    A.claudeAnswer = item.text;
    const ta = document.getElementById('a-claude');
    if (ta) ta.value = item.text;
    claudeMsg('');
  }
  function applyClaudeAnswer() {
    const r = window.RecipeAi.parseChatAnswer(A.claudeAnswer);
    const n = r.recipe ? (r.recipe.ingredients || []).reduce((k, g) => k + g.items.length, 0) : 0;
    LOG.add(r.error ? 'warn' : 'info', 'claude', r.error ? 'התשובה של Claude לא נקראה' : `התשובה של Claude נקראה (${r.via})`, r.recipe ? { title: r.recipe.title, ingredients: n, steps: r.recipe.steps.length } : { chars: A.claudeAnswer.length, answer: A.claudeAnswer.slice(0, 1500) });
    if (r.error) { claudeMsg(r.error); return; }
    claudeMsg('');
    A.claude = r.recipe;
    sendRecipe();
  }

  function viewAdd() {
    leaving = () => { if (rec) rec.recorder.stop(); }; // the take is kept in A and shows when coming back
    if (A.busy) { renderProgress(); return; }
    const text = A.mode === 'text';
    const needKey = isLocal() && !(text ? canAiText() : canAiAudio());
    const keyLinks = needKey ? `<br><a href="#/settings">להגדרות</a> · <a href="${GEMINI_KEY_URL}" target="_blank" rel="noopener">יצירת מפתח חינמי</a>` : '';
    const aiNote = isLocal()
      ? `<div class="banner">המתכונים נשמרים בטלפון הזה. ${text
          ? (canAiText() ? 'האפליקציה תסדר את הטקסט למתכון עם ה-AI (עם מפתח ה-Gemini שבהגדרות), ואם זה לא יצליח תקבלו חלוקה לפי כותרות ומבנה השורות.' : 'האפליקציה תחלק את הטקסט למרכיבים ושלבים לפי הכותרות ומבנה השורות, ואפשר לתקן אחר כך. לסידור חכם יותר עם AI אפשר להוסיף מפתח בהגדרות.')
          : (canAiAudio() ? 'האפליקציה תתמלל את ההקלטות ותחלץ מהן מתכון (עם מפתח ה-Gemini שבהגדרות). אפשר להוסיף כמה הקלטות לאותו מתכון.' : 'כדי שההקלטות יתומללו ויהפכו למתכון, צריך להוסיף מפתח Gemini חינמי בהגדרות (או לחבר ריפו). בלעדיו אפשר לשמור את ההקלטות ולמלא את המתכון בעצמכם.')}${keyLinks}</div>`
      : `<div class="banner">${text ? 'הטקסט נשמר בריפו כקובץ, ו-GitHub מסדר אותו למתכון (שם, מרכיבים, שלבים, הערות ותגיות), בדרך כלל תוך דקה.' : 'ההקלטה והתמונות נשמרות בריפו כקבצים, ו-GitHub מתמלל ומחלץ את המתכון (בדרך כלל דקה-שתיים).'} אחר כך תקבלו טיוטה לבדיקה.</div>`;
    view.innerHTML = `
      <header class="appbar"><h1>הוספת מתכון</h1><p>${text ? 'כותבים או מדביקים את המתכון, ומוסיפים תמונות' : isLocal() ? 'הקלטה, תמונות ושם, ואז ממלאים את המתכון' : 'מקליטים או מעלים הקלטה, ומוסיפים תמונות'}</p>${themeBtn()}</header>
      <div class="mode" role="tablist" aria-label="איך מוסיפים את המתכון">
        <button type="button" role="tab" aria-selected="${!text}" data-act="mode" data-mode="audio">${icon('mic')} הקלטה</button>
        <button type="button" role="tab" aria-selected="${text}" data-act="mode" data-mode="text">${icon('text')} טקסט</button>
      </div>
      ${aiNote}
      ${text ? `<div class="card">
        <h2>המתכון</h2>
        <textarea id="a-text" data-a="text" data-complete rows="12" aria-label="טקסט המתכון" placeholder="אפשר להקליד בחופשיות או להדביק מתכון שכבר כתוב (מוואטסאפ, מאתר או ממסמך). למשל:&#10;&#10;עוגת גבינה&#10;מצרכים:&#10;250 גרם גבינה&#10;3 ביצים&#10;אופן ההכנה:&#10;מערבבים ואופים">${esc(A.text)}</textarea>${spellBox('a-text')}
      </div>${isLocal() ? claudeCard() : ''}` : `<div class="card">
        <h2>${A.audios.length > 1 ? 'ההקלטות' : 'ההקלטה'}</h2>
        ${A.audios.map((a, i) => `<div class="recitem"><audio controls src="${esc(a.url)}"></audio><div class="row"><span class="note">${A.audios.length > 1 ? `${i + 1}. ` : ''}${esc(a.file.name)} · ${fmtSize(a.file.size)}</span><button class="link" data-act="audio-drop" data-i="${i}">הסרה</button></div></div>`).join('')}
        ${A.recording
          ? `<div class="rec-state"><span class="dot"></span><span>מקליטים… <b id="rec-time">${fmtSecs(A.secs)}</b></span></div><button class="primary wide" data-act="rec-stop">סיום ההקלטה</button>`
          : `<div class="row grow"><button class="${A.audios.length ? '' : 'primary'}" data-act="rec-start">${icon('mic')} ${A.audios.length ? 'הקלטה נוספת' : 'הקלטה עכשיו'}</button><button data-act="pick-audio">${A.audios.length ? 'הוספת קבצים' : 'בחירת קבצים'}</button></div>
             <p class="note">אפשר לצרף כמה הקלטות (למשל כמה הודעות קוליות של וואטסאפ): הן יתומללו לפי הסדר ויחוברו למתכון אחד.</p>`}
        <input id="audio-file" type="file" accept="audio/*,video/mp4,.m4a,.mp3,.ogg,.opus,.wav,.aac,.amr,.webm" multiple hidden>
      </div>`}
      <div class="card" id="add-photos">${addPhotosInner()}</div>
      <div class="card">
        <h2>פרטים (לא חובה)</h2>
        <label for="a-title">שם המתכון</label><input id="a-title" data-a="title" type="text" value="${esc(A.title)}" placeholder="${text ? 'אם ריק, יילקח מהטקסט' : 'אם ריק, המערכת תנסה להבין מההקלטה'}">
        <label for="a-story">מי מספרת</label><input id="a-story" data-a="storyteller" type="text" value="${esc(A.storyteller)}" placeholder="לדוגמה: סבתא רחל">
      </div>
      <p id="add-msg" class="msg err" role="alert"></p>
      <button class="primary wide" data-act="send">${isLocal() ? (text ? 'חלוקה למתכון והמשך לבדיקה' : 'שמירה והמשך למילוי המתכון') : 'העלאה ויצירת מתכון'}</button>`;
    renderSpellAll();
  }

  /** A line with a spinner that says what is going on ("preparing photo 2 of 7"): picking photos used to show nothing until the last one was ready. */
  const noteLine = (t) => (t ? `<p class="prepline" role="status"><span class="spin sm" aria-hidden="true"></span><span>${esc(t)}</span></p>` : '');

  // the photos being prepared for the recipe being added: a count over all the batches, zero when nothing is waiting
  let prepTotal = 0, prepDone = 0;
  const addPhotosInner = () => `<h2>תמונות</h2>
        ${A.photos.length ? `<div class="gallery">${A.photos.map((p, i) => `<div class="ph"><img alt="" src="${esc(p.url)}"><button type="button" class="x" data-act="photo-drop" data-i="${i}" aria-label="הסרת התמונה">${icon('x')}</button></div>`).join('')}</div>` : ''}
        ${noteLine(prepTotal ? `מכין תמונות… ${Math.min(prepDone + 1, prepTotal)} מתוך ${prepTotal}` : '')}
        <button class="${A.photos.length ? 'link' : 'wide'}" data-act="pick-photos">${icon('image')} ${A.photos.length ? 'הוספת תמונות' : 'בחירת תמונות'}</button>
        <input id="photo-files" type="file" accept="image/*" multiple hidden>
        <p class="note">התמונות ייכנסו אוטומטית למתכון הזה. המערכת מקטינה אותן לפני ההעלאה.</p>`;
  /** Redraws only the photos card of the add screen (what is typed elsewhere is untouched). */
  function renderAddPhotos() {
    const card = document.getElementById('add-photos');
    if (card && parseRoute().name === 'add' && !A.busy) card.innerHTML = addPhotosInner();
  }

  async function startRec() {
    if (!navigator.mediaDevices || !window.MediaRecorder) { toast('הדפדפן הזה לא מאפשר הקלטה. אפשר לבחור קובץ'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { toast('אין הרשאה להקליט. אפשר לאשר מיקרופון בהגדרות או לבחור קובץ'); return; }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    rec = { recorder, stream, chunks: [], timer: null };
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) rec.chunks.push(e.data); };
    recorder.onstop = () => {
      clearInterval(rec.timer);
      stream.getTracks().forEach(t => t.stop());
      const type = (recorder.mimeType || mime || 'audio/webm').split(';')[0];
      const ext = /mp4/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : 'webm';
      addAudioFile(new File(rec.chunks, `הקלטה ${A.audios.length + 1}.${ext}`, { type: recorder.mimeType || type }));
      A.recording = false; rec = null;
      if (parseRoute().name === 'add') viewAdd();
    };
    A.recording = true; A.secs = 0;
    recorder.start(1000);
    rec.timer = setInterval(() => {
      A.secs++;
      const el = document.getElementById('rec-time');
      if (el) el.textContent = fmtSecs(A.secs);
      if (A.secs >= 20 * 60) recorder.stop(); // a recording this long would not fit the 25MB limit anyway
    }, 1000);
    viewAdd();
  }

  const MAX_RECORDINGS = 10;
  /** Another recording for the recipe being added (a take just made, or a chosen file). */
  function addAudioFile(file) {
    if (A.audios.length >= MAX_RECORDINGS) { toast(`אפשר עד ${MAX_RECORDINGS} הקלטות למתכון`); return; }
    A.audios.push({ file, url: URL.createObjectURL(file) });
  }

  /** Photos are shrunk in the browser (phone photos are several MB) and rotated upright; a failure keeps the original. */
  async function shrink(file, max = 1800, quality = 0.85) {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
      if (blob && blob.size < file.size) return new File([blob], (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
    } catch (e) { /* e.g. a format the browser cannot decode: upload as is */ }
    return file;
  }

  // Shrinking a phone photo takes a moment, so picking several leaves some still being prepared. They are prepared one batch after the other and
  // `sendRecipe` waits for them: sending at once used to leave the last photos out, without a word.
  let photosWork = Promise.resolve(), photosBusy = 0;
  function addPhotos(fileList) {
    const files = Array.from(fileList).filter(f => /^image\//i.test(f.type));
    if (!files.length) return photosWork;
    photosBusy++; prepTotal += files.length;
    buzz('tap'); renderAddPhotos(); // at once: "preparing 1 of 7"
    photosWork = photosWork.then(async () => {
      try {
        for (const f of files) {
          const small = await shrink(f);
          A.photos.push({ file: small, url: URL.createObjectURL(small) });
          prepDone++; renderAddPhotos(); // each one appears as it is ready
        }
      } finally {
        photosBusy--;
        if (!photosBusy) { prepTotal = prepDone = 0; buzz('ok'); }
      }
      renderAddPhotos();
    });
    return photosWork;
  }

  // What happens after "upload", shown as a list. Saved locally there is nothing more; with the repository, a GitHub Actions
  // workflow transcribes and extracts the draft once it is pushed (scripts/process-recipes.mjs), and the app checks for the result.
  const STEP_LABELS = { upload: 'מעלה את ההקלטה והתמונות לריפו', process: 'GitHub מתמלל ומחלץ את המתכון' };
  const stepLabel = (id) => (isLocal() ? { upload: 'שומר את ההקלטות והתמונות', process: 'מתמלל ומחלץ את המתכון' }[id] : STEP_LABELS[id]);
  function renderProgress() {
    const waiting = !isLocal() && A.steps.some(s => s.id === 'process' && s.state === 'run');
    view.innerHTML = `<header class="appbar"><h1>${isLocal() ? 'שומרים' : 'יוצרים את המתכון'}</h1><p>${isLocal() ? (A.steps.some(s => s.id === 'process') ? 'התמלול והחילוץ יכולים לקחת דקה-שתיים.' : 'עוד רגע.') : 'בדרך כלל לוקח דקה-שתיים.'}</p></header>
      <div class="card"><ul class="steps-list">${A.steps.map(s => `<li>${s.state === 'run' ? '<span class="spin"></span>' : s.state === 'ok' ? `<span class="ok">${icon('check')}</span>` : s.state === 'bad' ? `<span class="bad">${icon('x')}</span>` : `<span class="wait">${icon('clock')}</span>`}<span>${stepLabel(s.id)}${s.error ? `<br><small class="msg err">${esc(s.error)}</small>` : ''}</span></li>`).join('')}</ul></div>
      ${waiting ? '<p class="note">העיבוד רץ אצל GitHub, אז אפשר גם לצאת מהמסך: הטיוטה תופיע ברשימה כשתהיה מוכנה.</p><button class="wide" data-act="send-bg">המשך ברקע</button>' : ''}`;
  }

  /** Waits for the workflow to finish a draft (a result or an error), looking in the repository every few seconds.
   *  Returns the recipe, or null when it gave up or stop() says so. */
  async function waitForProcessing(id, stop, { every = CFG.pollMs || 6000, limit = 8 * 60 * 1000 } = {}) {
    const started = Date.now();
    while (Date.now() - started < limit) {
      await sleep(every);
      if (stop()) return null;
      let r;
      try { r = await api(`/api/recipes/${id}`); }
      catch (e) { if (e.code === 'network' || e.code === 'rate_limit') continue; throw e; }
      upsert(r);
      if (r.error || r.stage === 'extracted') return r;
    }
    return null;
  }

  /** One log entry for a recipe that was just added: what came out of the text or the recording, so a wrong split can be looked at. */
  function logAdded(r, { useAudio, useText, useClaude, text, audios, willProcess, ms }) {
    const items = (r.ingredients || []).flatMap((g) => (g.title ? [`[${g.title}]`] : []).concat(g.items || []));
    const what = useClaude ? 'מתכון מתשובה של Claude' : useText ? 'מתכון מטקסט' : useAudio ? `מתכון מ-${audios} הקלטות` : 'מתכון חדש';
    LOG.add(r.error ? 'warn' : 'info', useText ? 'text' : 'add', `${what}${willProcess ? ' (עם AI)' : ''} · ${r.stage}${r.error ? ` · שגיאה: ${r.error}` : ''} · ${ms}ms`, {
      title: r.title, ingredients: items.slice(0, 40), steps: (r.steps || []).length, stepsStart: (r.steps || []).slice(0, 12).map((x) => x.slice(0, 70)),
      notes: (r.notes || []).length, tags: r.tags, warnings: r.warnings, ...(useText ? { chars: text.length, text: text.slice(0, 1800) } : {}),
    });
  }

  async function sendRecipe() {
    const msg = document.getElementById('add-msg');
    const useAudio = A.mode === 'audio' && A.audios.length > 0, useText = A.mode === 'text' && !!A.text.trim();
    const useClaude = A.mode === 'text' && isLocal() && !!A.claude;
    if (!useAudio && !useText && !useClaude && !A.title.trim()) { msg.textContent = A.mode === 'text' ? 'כתבו או הדביקו את המתכון, או לפחות שם' : 'צריך הקלטה, או לפחות שם למתכון'; return false; }
    if (photosBusy) { msg.textContent = 'מסיים להכין את התמונות…'; await photosWork; }
    const fd = new FormData();
    if (useAudio) A.audios.forEach(a => fd.append('audio', a.file, a.file.name));
    A.photos.forEach(p => fd.append('photos', p.file, p.file.name));
    if (useText) fd.append('text', A.text.trim());
    const titleField = A.title.trim() || (useClaude ? A.claude.title : '');
    if (titleField) fd.append('title', titleField);
    if (A.storyteller.trim()) fd.append('storyteller', A.storyteller.trim());
    A.busy = true; A.leave = false;
    const sentText = useText ? A.text.trim() : '', sentAudios = A.audios.length, t0 = Date.now();
    // connected: the workflow in GitHub does it and the app waits; not connected: the phone does it itself when it has the keys
    const willProcess = !useClaude && ((useAudio && canAiAudio()) || (useText && canAiText()));
    A.steps = [{ id: 'upload', state: 'run' }, ...(willProcess ? [{ id: 'process', state: 'wait' }] : [])];
    renderProgress();
    const step = (id) => A.steps.find(s => s.id === id);
    let recipe;
    try {
      recipe = await api('/api/recipes', { method: 'POST', body: fd });
      step('upload').state = 'ok'; upsert(recipe);
    } catch (e) {
      A.busy = false; viewAdd();
      document.getElementById('add-msg').textContent = e.message;
      return false;
    }
    let flash = '';
    if (useClaude) { // the answer from Claude replaces the rule-based split that creating the draft did
      const c = A.claude;
      try {
        recipe = await api(`/api/recipes/${recipe.id}`, { method: 'PUT', json: {
          title: A.title.trim() || c.title || recipe.title, storyteller: A.storyteller.trim() || c.storyteller, servings: c.servings, time: c.time,
          ingredients: c.ingredients, steps: c.steps, notes: c.notes, tags: c.tags, warnings: [...c.warnings, 'המתכון סודר ב-Claude, בהעתקה ידנית. כדאי לבדוק שהכול במקומו.'],
        } });
        upsert(recipe);
      } catch (e) { flash = `המתכון נשמר, אבל לא הצלחתי להחיל את התשובה של Claude: ${e.message}`; }
    }
    if (willProcess) {
      step('process').state = 'run'; renderProgress();
      try {
        const done = isLocal()
          ? await api(`/api/recipes/${recipe.id}/${useAudio ? 'transcribe' : 'extract'}`, { method: 'POST', json: {} }) // the phone's own AI: the answer is the final recipe
          : await waitForProcessing(recipe.id, () => A.leave);
        if (done) {
          recipe = done; upsert(done);
          if (done.error) { step('process').state = 'bad'; step('process').error = done.error; flash = ' '; } // the edit screen explains it
          else step('process').state = 'ok';
        } else if (!A.leave) flash = 'העיבוד עדיין לא הסתיים. הטיוטה תתעדכן ברשימה כשתהיה מוכנה.';
      } catch (e) { step('process').state = 'bad'; step('process').error = e.message; flash = e.message; }
    }
    logAdded(recipe, { useAudio, useText, useClaude, text: sentText, audios: sentAudios, willProcess, ms: Date.now() - t0 });
    const left = A.leave, id = recipe.id;
    resetAdd();
    if (left) return; // "continue in the background": the list is already showing
    renderProgress();
    editFlash = flash.trim();
    setTimeout(() => go('#/edit/' + id), flash ? 1400 : 500);
  }

  // ---------- review and edit ----------

  let E = null; // { id, values, snapshot, busy }
  let editFlash = '';
  const fromRecipe = (r) => ({
    title: r.title || '', storyteller: r.storyteller || '', servings: r.servings || '', time: r.time || '',
    tags: (r.tags || []).join(', '), ingredients: L.ingredientsToText(r.ingredients), steps: L.linesToText(r.steps), notes: L.linesToText(r.notes),
    transcript: r.transcript || '',
    imageSteps: {}, // photo id -> step number, only what was changed in this form; the other photos follow their step's text
  });
  const toPayload = (v) => ({
    title: v.title, storyteller: v.storyteller, servings: v.servings, time: v.time,
    tags: L.parseTags(v.tags), ingredients: L.textToIngredients(v.ingredients), steps: L.textToLines(v.steps), notes: L.textToLines(v.notes),
    transcript: v.transcript, imageSteps: v.imageSteps,
  });
  // the label of a text box of the edit form with a button that copies what is written in it (what is typed now, saved or not)
  const fieldHead = (id, label, what, hint) => `<div class="cardhead lbl"><label for="${id}">${label}</label><button type="button" class="link copybtn" data-act="copy-field" data-for="${id}" data-what="${what}" aria-label="העתקת ${what}">${icon('copy')} העתקה</button></div>${hint ? `<p class="note fieldhint">${hint}</p>` : ''}`;
  const dirty = () => E && JSON.stringify(E.values) !== E.snapshot;

  function viewEdit({ id }) {
    const r = S.recipes.find(x => x.id === id);
    if (!r) { view.innerHTML = `<div class="topbtns"><button data-act="home">${icon('back')}</button></div><div class="empty"><p>המתכון לא נמצא.</p></div>`; return; }
    if (!E || E.id !== id) { E = { id, values: fromRecipe(r), snapshot: '', busy: false }; E.snapshot = JSON.stringify(E.values); }
    const v = E.values, draft = r.status === 'draft';
    const flash = editFlash; editFlash = '';
    view.innerHTML = `
      <div class="topbtns"><button data-act="edit-back" aria-label="חזרה">${icon('back')}</button>${draft ? '<span class="badge">טיוטה</span>' : ''}</div>
      <header class="appbar" style="padding-top:0"><h1>${draft ? (isLocal() ? 'מילוי המתכון' : 'בדיקת המתכון') : 'עריכת מתכון'}</h1><p>${draft
        ? (isLocal() ? (L.audiosOf(r).length && !r.ingredients.length ? 'אפשר להאזין להקלטות ולרשום את המרכיבים והשלבים.' : 'בדקו שהמתכון חולק נכון ותקנו מה שצריך.') : 'בדקו שהמערכת הבינה נכון, תקנו מה שצריך, ואז פרסמו.')
        : (isLocal() ? 'השינויים נשמרים בטלפון.' : 'השינויים יופיעו אצל כולם אחרי השמירה.')}</p></header>
      ${flash ? `<div class="banner err">${esc(flash)}</div>` : ''}
      ${r.error ? `<div class="banner err"><b>העיבוד האוטומטי לא הצליח:</b> ${esc(r.error)}<br>אפשר למלא את המתכון ידנית, או ללחוץ על ״חילוץ מחדש״ / ״תמלול מחדש״ אחרי שהבעיה נפתרה.${isLocal() ? '<br><button type="button" class="link" data-act="dismiss-error">הסתרת ההודעה</button>' : ''}</div>` : ''}
      ${processing(r) ? '<div class="banner">GitHub עדיין מעבד את ההקלטה. אפשר לחכות או לחזור בעוד כמה דקות. אם תערכו בינתיים, העיבוד האוטומטי לא ידרוס את מה שכתבתם.</div>' : ''}
      ${(r.warnings || []).length ? `<div class="banner"><b>כדאי לבדוק:</b><ul class="warnlist">${r.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <div class="copyall"><button type="button" class="copybtn" data-act="copy-all-form">${icon('copy')} העתקת כל המתכון</button></div>
      <div class="card">
        <label for="f-title">שם המתכון</label><input id="f-title" data-f="title" type="text" value="${esc(v.title)}">
        <label for="f-storyteller">מי מספרת</label><input id="f-storyteller" data-f="storyteller" type="text" value="${esc(v.storyteller)}">
        <div class="row grow"><div><label for="f-time">זמן</label><input id="f-time" data-f="time" type="text" value="${esc(v.time)}"></div><div><label for="f-servings">מנות</label><input id="f-servings" data-f="servings" type="text" value="${esc(v.servings)}"></div></div>
        <label for="f-tags">תגיות (מופרדות בפסיק)</label><input id="f-tags" data-f="tags" type="text" value="${esc(v.tags)}" placeholder="קינוח, שבת, שוקולד">
        <div id="tag-sugg" class="tagsugg"></div>
      </div>
      <div class="card">
        ${fieldHead('f-ingredients', 'מרכיבים', 'המרכיבים', 'שורה לכל מרכיב; שורה שמסתיימת ב־: פותחת קבוצה, כמו ״לבצק:״')}
        <textarea id="f-ingredients" data-f="ingredients" data-complete rows="9">${esc(v.ingredients)}</textarea>${spellBox('f-ingredients')}
        ${fieldHead('f-steps', 'אופן ההכנה', 'אופן ההכנה', 'שורה לכל שלב')}
        <textarea id="f-steps" data-f="steps" data-complete rows="9">${esc(v.steps)}</textarea>${spellBox('f-steps')}
        ${fieldHead('f-notes', 'הערות וסודות', 'ההערות', 'שורה לכל הערה')}
        <textarea id="f-notes" data-f="notes" data-complete rows="4">${esc(v.notes)}</textarea>${spellBox('f-notes')}
      </div>
      <div class="card" id="photos-card">${photosInner(r)}</div>
      <div class="card" id="audio-card">${audioInner(r, draft)}</div>
      <p id="edit-msg" class="msg err" role="alert"></p>
      <div class="row grow">
        ${draft ? `<button class="primary" data-act="publish">${isLocal() ? 'שמירה בספר' : 'פרסום לכולם'}</button><button data-act="save-draft">שמירה כטיוטה</button>`
              : `<button class="primary" data-act="save">שמירה</button>${isLocal() ? '' : '<button data-act="unpublish">החזרה לטיוטה</button>'}`}
      </div>
      <p style="margin-top:18px"><button class="danger wide" data-act="delete">${icon('trash')} מחיקת המתכון</button></p>`;
    renderTagSugg();
    renderSpellAll();
  }

  // ---------- suggestions for tags ----------
  // Under the tags field: tags that fit what is written in the form (and the tags the book already uses), one tap to add.

  function renderTagSugg() {
    const el = document.getElementById('tag-sugg');
    if (!el || !E) return;
    const v = E.values;
    const sugg = L.suggestTags({ title: v.title, storyteller: v.storyteller, time: v.time, tags: L.parseTags(v.tags), ingredients: L.textToIngredients(v.ingredients), steps: L.textToLines(v.steps) }, L.allTags(S.recipes));
    el.innerHTML = sugg.length ? `<span class="note">הצעות לתגיות:</span>${sugg.map(t => `<button type="button" data-act="tag-add" data-tag="${esc(t)}">+ ${esc(t)}</button>`).join('')}` : '';
  }
  let tagSuggTimer = null;
  const scheduleTagSugg = () => { clearTimeout(tagSuggTimer); tagSuggTimer = setTimeout(renderTagSugg, 300); };

  function addTag(tag) {
    if (!E) return;
    const tags = L.parseTags(E.values.tags);
    if (!tags.some(t => L.norm(t) === L.norm(tag))) tags.push(tag);
    E.values.tags = tags.join(', ');
    const input = document.getElementById('f-tags');
    if (input) input.value = E.values.tags;
    renderTagSugg();
  }

  /** The recordings of the recipe (players, remove, add more) and the transcript with its "do it again" buttons. Drawn from E, so typed text is kept. */
  function audioInner(r, draft) {
    const v = E.values, audios = L.audiosOf(r), busyAi = processing(r);
    const showTranscript = v.transcript || !isLocal();
    return `<h2>${audios.length > 1 ? 'ההקלטות' : audios.length ? 'ההקלטה' : isLocal() && v.transcript ? 'הטקסט המקורי' : 'הקלטות'}</h2>
        ${noteLine(audioNote)}
        ${audios.map((a, i) => `<div class="recitem">${audios.length > 1 ? `<p class="note">הקלטה ${i + 1}${a.name ? ` · ${esc(a.name)}` : ''}</p>` : ''}${audioEl(a)}<button type="button" class="link" data-act="audio-del" data-id="${a.id}">הסרת ההקלטה</button></div>`).join('')}
        ${audios.length ? '' : '<p class="note">אין הקלטות במתכון הזה.</p>'}
        <button class="link" data-act="pick-rec">${icon('mic')} הוספת הקלטות למתכון</button>
        <input id="more-audio" type="file" accept="audio/*,video/mp4,.m4a,.mp3,.ogg,.opus,.wav,.aac,.amr,.webm" multiple hidden>
        ${draft && ((audios.length && canAiAudio()) || (v.transcript && canAiText())) && !busyAi ? `<div class="row" style="margin-top:8px">
            ${audios.length && canAiAudio() ? '<button data-act="redo-transcribe">תמלול וחילוץ מחדש מכל ההקלטות</button>' : ''}
            ${v.transcript && canAiText() ? '<button data-act="redo-extract">חילוץ מחדש מהתמלול</button>' : ''}
          </div>` : ''}
        ${showTranscript ? `<details ${r.stage === 'transcribed' || (!draft && !v.ingredients) ? 'open' : ''}><summary>${isLocal() && !audios.length ? 'הטקסט שהודבק (להשוואה, אפשר לעדכן)' : 'התמלול (אפשר לתקן מילים שהוצאו לא נכון)'}</summary>
          <textarea id="f-transcript" data-f="transcript" rows="8">${esc(v.transcript)}</textarea>
          ${isLocal() && v.transcript ? '<div class="row" style="margin-top:8px"><button type="button" data-act="resplit">חלוקה מחדש מהטקסט המקורי (בלי AI)</button></div>' : ''}</details>` : ''}`;
  }
  /** The recipe text split again by the app's own rules (no AI): after the rules improved, an older recipe can be redone from the
   *  original text it kept. The form is filled, to be checked and saved; the warnings are the new split's. */
  async function resplit() {
    if (!E) return;
    const text = E.values.transcript || '';
    if (!text.trim()) { toast('אין טקסט מקורי לחלק'); return; }
    if ((E.values.ingredients.trim() || E.values.steps.trim()) && !confirm('החלוקה מחדש תחליף את המרכיבים, השלבים וההערות שבטופס. להמשיך?')) return;
    const rec = L.structureText({ title: E.values.title }, text);
    E.values.ingredients = L.ingredientsToText(rec.ingredients);
    E.values.steps = L.linesToText(rec.steps);
    E.values.notes = L.linesToText(rec.notes);
    if (!E.values.time && rec.time) E.values.time = rec.time;
    if (!E.values.servings && rec.servings) E.values.servings = rec.servings;
    const id = E.id;
    try { upsert(await api(`/api/recipes/${id}`, { method: 'PUT', json: { warnings: rec.warnings } })); } catch (e) { /* the form still has the new split */ }
    LOG.info('resplit', 'חלוקה מחדש מהטקסט המקורי', { ingredients: rec.ingredients.reduce((k, g) => k + g.items.length, 0), steps: rec.steps.length, notes: rec.notes.length });
    if (E && E.id === id) { viewEdit({ id }); toast('חולק מחדש מהטקסט המקורי. בדקו ושמרו'); }
  }

  const renderAudio = () => {
    const card = document.getElementById('audio-card');
    const r = E && S.recipes.find((x) => x.id === E.id);
    if (card && r && parseRoute().name === 'edit') card.innerHTML = audioInner(r, r.status === 'draft');
  };

  const editMsg = (t) => { const el = document.getElementById('edit-msg'); if (el) el.textContent = t || ''; };

  // Pictures are no longer searched for on the web (Wikimedia, Openverse, Pixabay): only a picture the person copies is added (below).
  // What an earlier version kept on this device for that search is removed, the Pixabay key included.
  for (const k of ['recipe-book.google.v1', 'recipe-book.pixabay.v1', 'recipe-book.autopic.v1', 'recipe-book.webpics.v1']) store.set(k, null);

  /** The "which step is this photo of" list under a photo in the edit form: the steps as typed now, with each photo's step as it
   *  would be after saving (a photo follows its step's text; what the person picked in this form wins). */
  // The step is shown cut after a few words with a "…" button: the button shows the rest (the whole step) in a small box under it, in the
  // closed picker and in each row of the list. The list is our own (a phone's native list cannot expand a row).
  const STEP_CUT = 26;
  const stepShort = (t) => {
    if (t.length <= STEP_CUT) return t;
    let c = t.slice(0, STEP_CUT);
    const sp = c.lastIndexOf(' ');
    if (sp >= 16) c = c.slice(0, sp);
    return c.replace(/[\s,.;:\-–]+$/, '');
  };
  const ellBtn = (t) => (stepShort(t).length < t.length ? `<button type="button" class="ell" data-act="step-more" aria-expanded="false" aria-label="הצגת השלב במלואו">…</button>` : '');
  function stepPicker(r, im) {
    if (!E) return '';
    const lines = L.textToLines(E.values.steps);
    if (!lines.length) return '';
    const placed = L.assignImageSteps(r.images || [], lines, E.values.imageSteps).find(x => x.id === im.id);
    const cur = (placed && placed.step) || 0;
    const curText = cur ? lines[cur - 1] : '';
    const opt = (n, text) => `<div class="stepopt${cur === n ? ' sel' : ''}"><button type="button" class="optsel" role="option" aria-selected="${cur === n}" data-act="step-pick" data-id="${im.id}" data-n="${n}"><span>${n ? `<b>שלב ${n}:</b> ${esc(stepShort(text))}` : 'תמונה כללית'}</span></button>${n ? ellBtn(text) : ''}${n && stepShort(text).length < text.length ? `<p class="fulltext" hidden>${esc(text)}</p>` : ''}</div>`;
    return `<div class="stepcol"><span class="note">מוצגת ב:</span>
      <div class="stepcur"><button type="button" class="stepbtn" data-act="step-toggle" aria-expanded="false" aria-haspopup="listbox" aria-label="שיוך התמונה לשלב">${cur ? `<span><b>שלב ${cur}:</b> ${esc(stepShort(curText))}</span>` : '<span>תמונה כללית</span>'}${icon('down')}</button>${cur ? ellBtn(curText) : ''}</div>
      ${cur && stepShort(curText).length < curText.length ? `<p class="fulltext" hidden>${esc(curText)}</p>` : ''}</div>
    <div class="steplist" role="listbox" aria-label="שלבי המתכון" hidden>${opt(0, '')}${lines.map((t, i) => opt(i + 1, t)).join('')}</div>`;
  }

  let photoNote = '', audioNote = ''; // what an upload in the edit form is doing, shown in its card
  const setPhotoNote = (t) => { photoNote = t; renderPhotos(); };
  const setAudioNote = (t) => { audioNote = t; renderAudio(); };
  function photosInner(r) {
    const imgs = r.images || [];
    return `<h2>תמונות</h2>
        ${noteLine(photoNote)}
        ${imgs.length ? `<div class="gallery${E && L.textToLines(E.values.steps).length ? ' rows' : ''}">${imgs.map(im => `<div class="phw"><div class="ph"><img alt="" ${imgSrc(im)}><button type="button" class="x" data-act="photo-del" data-id="${im.id}" aria-label="מחיקת התמונה">${icon('x')}</button></div>${stepPicker(r, im)}</div>`).join('')}</div>`
          : '<p class="note">אין תמונות. אפשר להוסיף מהמכשיר, או להדביק תמונה מהלוח.</p>'}
        <div class="row">
          <button class="link" data-act="pick-more">${icon('image')} הוספת תמונות</button>
          <button class="link" data-act="clip-paste">${icon('image')} הדבקה מהלוח</button>
        </div>
        <input id="more-photos" type="file" accept="image/*" multiple hidden>`;
  }

  /** Redraws only the photos card (typed text elsewhere in the form is untouched). */
  function renderPhotos() {
    const card = document.getElementById('photos-card');
    const r = E && S.recipes.find((x) => x.id === E.id);
    if (card && r && parseRoute().name === 'edit') card.innerHTML = photosInner(r);
  }

  // ---------- a picture from the clipboard ----------
  // Copy a picture (its address, or the picture itself where the browser allows) somewhere else, come back to the edit form
  // and it is added to the recipe: automatically when the app comes to the front (Settings can turn that off), with
  // "הדבקה מהלוח", or with an ordinary paste. Nothing happens outside the edit form of a recipe.
  // What can be read: on the phone, the native Clipboard plugin gives text (an image address, or the address of the copied
  // image file); in a browser, the async clipboard API gives the picture or the text, but asks permission, so on its own the
  // app only looks when that permission was already given. On its own only an address that looks like a picture is used
  // (webimage.js: a clipboard can hold a one-time link, and fetching an address can act on it); the button takes any address.
  // The same clipboard content is not added twice by itself (the last one handled is remembered).

  const autoClipOn = () => store.get(KEYS.autoclip) !== 'off';
  let clipBusy = false;

  /** The native Clipboard plugin of the phone. Without a bundler nothing registers it on the page, so it is registered here
   *  (`Capacitor.Plugins.Clipboard` only exists once someone has called registerPlugin): this was why the first version
   *  found "nothing on the clipboard" on the phone. Null in a browser. */
  let nativeClip;
  function nativeClipboard() {
    if (nativeClip !== undefined) return nativeClip;
    const C = window.Capacitor;
    nativeClip = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.Clipboard) nativeClip = C.Plugins.Clipboard;
      else if (C.registerPlugin) { try { nativeClip = C.registerPlugin('Clipboard'); } catch (e) { nativeClip = null; } }
    }
    return nativeClip;
  }

  /** What is on the clipboard: { blob } (a picture), { text }, { problem } (something is there but could not be used: the
   *  message says why, in Hebrew) or null (nothing, or no access). */
  async function readClipboard({ silent }) {
    const native = nativeClipboard();
    if (native && native.read) {
      let r;
      try { r = await native.read(); } catch (e) { return { problem: `האפליקציה לא הצליחה לקרוא את הלוח (${e.message || e})` }; }
      const v = String((r && r.value) || '').trim();
      if (!v) return null;
      if (/^data:image\//i.test(v)) return { blob: await (await fetch(v)).blob() };
      if (/^content:\/\//i.test(v)) { // a copied picture file: the phone gives its address, and the app's own server serves it to the page
        if (!window.Capacitor.convertFileSrc) return { problem: 'הועתק קובץ, אבל האפליקציה לא יכולה לקרוא אותו' };
        try {
          const res = await fetch(window.Capacitor.convertFileSrc(v));
          if (!res.ok) return { problem: `הועתקה תמונה, אבל הטלפון לא נתן לאפליקציה לקרוא אותה (${res.status})` };
          const b = await res.blob();
          const type = Web.sniffImageType(new Uint8Array(await b.slice(0, 12).arrayBuffer())); // the server may send no type
          return type ? { blob: new Blob([b], { type }) } : { problem: 'הועתק קובץ שאינו תמונה מוכרת (jpg, png, webp)' };
        } catch (e) { return { problem: `הועתקה תמונה, אבל לא הצלחתי לקרוא אותה (${e.message || e}). אפשר להעתיק את כתובת התמונה במקום` }; }
      }
      return { text: v };
    }
    const cb = navigator.clipboard;
    if (!cb) return null;
    if (silent) { // never raise a permission prompt by itself
      try { const st = await navigator.permissions.query({ name: 'clipboard-read' }); if (st.state !== 'granted') return null; } catch (e) { return null; }
    }
    try {
      if (cb.read) {
        const items = await cb.read();
        for (const it of items) { const t = it.types.find((x) => /^image\//.test(x)); if (t) return { blob: await it.getType(t) }; }
        for (const it of items) if (it.types.includes('text/plain')) { const text = await (await it.getType('text/plain')).text(); return text.trim() ? { text } : null; }
      } else if (cb.readText) { const text = await cb.readText(); return text.trim() ? { text } : null; }
    } catch (e) { return silent ? null : { problem: 'הדפדפן לא אישר לאפליקציה לקרוא את הלוח' }; }
    return null;
  }

  /** Adds picture files to a recipe (like "הוספת תמונות") and refreshes the photos card. */
  async function addPhotoFiles(id, files) {
    const fd = new FormData();
    for (const f of files) { const small = await shrink(f); fd.append('photos', small, small.name); }
    upsert(await api(`/api/recipes/${id}/photos`, { method: 'POST', body: fd }));
    renderPhotos();
  }

  async function blobKey(blob) {
    try { const d = await crypto.subtle.digest('SHA-1', await blob.arrayBuffer()); return 'b:' + Array.from(new Uint8Array(d).slice(0, 8)).map((x) => x.toString(16).padStart(2, '0')).join(''); }
    catch (e) { return `b:${blob.size}:${blob.type}`; }
  }

  /** Adds what the clipboard holds to the recipe being edited. `auto`: nothing asked for it, so be strict about what counts.
   *  Returns 'empty' when there was nothing to read (the phone may not have given the clipboard over yet), else 'done'. */
  async function addFromClipboard({ auto, item }) {
    if (clipBusy || !E || E.busy || parseRoute().name !== 'edit' || !isAdmin()) return 'done';
    clipBusy = true;
    const id = E.id;
    try {
      item = item || await readClipboard({ silent: auto });
      if (!item) { if (!auto) toast('הלוח ריק, או שהטלפון לא נתן לאפליקציה לקרוא אותו. העתיקו תמונה או כתובת של תמונה ונסו שוב'); return 'empty'; }
      if (item.problem) { LOG.warn('clipboard', item.problem); if (!auto || store.get(KEYS.clip) !== 'p:' + item.problem) toast(item.problem); if (auto) store.set(KEYS.clip, 'p:' + item.problem); return 'done'; }
      let blob = item.blob;
      const url = item.text ? Web.imageUrlFromText(item.text, { strict: auto }) : null;
      if (item.text && !url) { if (!auto) toast('בלוח יש טקסט שאינו כתובת של תמונה'); return 'done'; }
      const key = url ? 'u:' + url : await blobKey(blob);
      if (auto && store.get(KEYS.clip) === key) return 'done'; // this one was already handled
      store.set(KEYS.clip, key);
      if (url) {
        try { blob = await Web.download({ source: 'pasted', src: url }); }
        catch (e) { toast('לא הצלחתי להוריד את התמונה שהועתקה'); return 'done'; }
      }
      if (!/^image\//.test(blob.type)) { if (!auto) toast('מה שבלוח אינו תמונה'); return 'done'; }
      await addPhotoFiles(id, [new File([blob], `clipboard.${/png/.test(blob.type) ? 'png' : 'jpg'}`, { type: blob.type })]);
      toast('התמונה מהלוח נוספה');
    } catch (e) { toast(`לא הצלחתי להוסיף את התמונה: ${e.message}`); } finally { clipBusy = false; }
    return 'done';
  }

  /** The app came to the front in the edit form: look at the clipboard a moment later (the phone gives it to the app only once
   *  it has focus), and once more if it was not there yet. Focus and visibility both fire on a return: one check. */
  let clipTimer = null;
  function clipboardCheck() {
    if (!autoClipOn() || !E || parseRoute().name !== 'edit' || !isAdmin()) return;
    clearTimeout(clipTimer);
    clipTimer = setTimeout(async () => {
      if (await addFromClipboard({ auto: true }) === 'empty') clipTimer = setTimeout(() => addFromClipboard({ auto: true }), 1200);
    }, 500);
  }

  async function saveEdit(status) {
    if (!E || E.busy) return false;
    E.busy = true; editMsg('');
    let fixedN = 0;
    try {
      // the clean-up the person asked for on every save: ingredient lines taken for steps, split sentences, glued words, kitchen slips
      const fx = L.autoFix({ ingredients: L.textToIngredients(E.values.ingredients), steps: L.textToLines(E.values.steps), notes: L.textToLines(E.values.notes) });
      if (fx.changes.length) {
        E.values.ingredients = L.ingredientsToText(fx.ingredients); E.values.steps = L.linesToText(fx.steps); E.values.notes = L.linesToText(fx.notes);
        fixedN = fx.changes.length;
        LOG.info('autofix', `${fixedN} תיקונים בשמירה`, fx.changes.map((c) => `${c.kind}: ${String(c.from).slice(0, 40)} → ${String(c.to).slice(0, 60)}`));
      }
      const body = { ...toPayload(E.values) };
      const cur = S.recipes.find((x) => x.id === E.id);
      if (fx.changes.some((c) => c.kind === 'ingredients') && cur) body.warnings = (cur.warnings || []).filter((w) => !/זוהו אוטומטית/.test(w)); // the guess is replaced by the real lines
      if (isLocal() && (body.ingredients.length || body.steps.length)) body.clearError = true; // filled in by hand: what the automatic step reported is out of date
      if (status) body.status = status;
      const next = await api(`/api/recipes/${E.id}`, { method: 'PUT', json: body });
      upsert(next);
      const id = E.id;
      E = null;
      toast((status === 'published' && !isLocal() ? 'המתכון פורסם' : 'נשמר') + (fixedN ? ` · תוקנו אוטומטית ${fixedN} דברים` : ''));
      go(next.status === 'published' ? '#/r/' + id : '#/');
      return true;
    } catch (e) {
      editMsg(e.code === 'incomplete' ? `עוד לא אפשר לפרסם: ${e.message}` : e.message);
      if (E) { E.busy = false; if (fixedN) { const id = E.id; viewEdit({ id }); editMsg(e.code === 'incomplete' ? `עוד לא אפשר לפרסם: ${e.message}` : e.message); } } // the form shows what was fixed
      return false;
    }
  }

  async function rerunStep(kind) {
    if (!E || E.busy) return false;
    const hasContent = E.values.ingredients.trim() || E.values.steps.trim();
    if (kind === 'extract' && hasContent && !confirm('החילוץ יחליף את המרכיבים, השלבים וההערות שבטופס. להמשיך?')) return null; // null: nothing was done, no pulse
    if (kind === 'transcribe' && !confirm('ההקלטה תתומלל ותחולץ מחדש, והתוצאה תחליף את התמלול ואת הטופס. להמשיך?')) return null;
    const id = E.id;
    E.busy = true; editMsg(isLocal() ? 'מעבד… זה יכול לקחת דקה-שתיים' : 'שולח ל-GitHub…');
    try {
      const first = await api(`/api/recipes/${id}/${kind}`, { method: 'POST', json: kind === 'extract' ? { transcript: E.values.transcript } : {} });
      upsert(first);
      if (!isLocal()) editMsg('GitHub מעבד. אפשר לחכות כאן (בדרך כלל דקה-שתיים) או לצאת: התוצאה תחכה בטיוטה.');
      const r = isLocal() ? first : await waitForProcessing(id, () => !E || E.id !== id); // the phone's own processing is done when the call returns
      LOG.add(r && r.error ? 'warn' : 'info', 'ai', `${kind === 'extract' ? 'חילוץ' : 'תמלול וחילוץ'} מחדש · ${r ? r.stage : 'לא הסתיים'}${r && r.error ? ` · שגיאה: ${r.error}` : ''}`);
      if (!E || E.id !== id) return null; // left the screen meanwhile
      E.busy = false;
      if (!r) { editMsg('העיבוד עדיין לא הסתיים. אפשר לחזור לכאן בעוד כמה דקות.'); return null; }
      const keep = { title: E.values.title, storyteller: E.values.storyteller };
      E.values = { ...fromRecipe(r), ...(keep.title ? { title: keep.title } : {}), ...(keep.storyteller ? { storyteller: keep.storyteller } : {}) };
      E.snapshot = JSON.stringify(E.values);
      viewEdit({ id });
      if (!r.error) toast('המתכון עובד מחדש');
      return !r.error;
    } catch (e) { if (E) E.busy = false; editMsg(e.message); return false; }
  }

  // ---------- settings ----------

  // The page where a fine-grained token is made, opened with what can be filled in beforehand (the name, the owner of the repository, no
  // expiry, and Contents: read and write / read-only). The repository itself is chosen by hand there: GitHub has no parameter for it.
  // The parameters are from memory and unverified (docs.github.com is not reachable from the sandbox); one GitHub does not know is ignored.
  function tokenUrl(write) {
    const q = new URLSearchParams({ name: write ? 'recipe-book (write)' : 'recipe-book (read)', description: 'The family recipe book app', target_name: String(CFG.repo || '').split('/')[0], expires_in: 'none', contents: write ? 'write' : 'read' });
    return `https://github.com/settings/personal-access-tokens/new?${q}`;
  }
  const tokenButtons = () => `<a class="btn primary wide" href="${tokenUrl(true)}" target="_blank" rel="noopener">יצירת מפתח ב-GitHub</a>`;

  // A Settings card: folded, one open at a time (see the toggle listener); `extra` is a class, 'manager-only' for what only whoever runs the
  // book needs (it is hidden until the version line is tapped seven times).
  const foldCard = (id, title, body, extra = '') => `<div class="card fold${extra ? ' ' + extra : ''}" id="card-${id}"><details class="foldd" data-card="${id}"${S.openCard === id ? ' open' : ''}><summary><h2>${title}</h2></summary><div class="foldbody">${body}</div></details></div>`;
  function openCard(id) {
    S.openCard = id;
    const d = document.querySelector(`details.foldd[data-card="${id}"]`);
    if (d && !d.open) d.open = true; // its toggle event closes the others
  }

  /** The book's key as the person reads it: groups of four, or the word of the first book. */
  const keyText = (c) => (c && c.key && c.key !== Inv.LEGACY_KEY ? Inv.formatKey(c.key) : 'recipes');

  function ghForm() {
    const c = S.conn;
    return `<form id="gh-form" novalidate>
        <label for="inv-code">הזמנה</label>
        <input id="inv-code" type="text" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="recipe-book:…" value="${esc(S.pendingInvite)}">
        <div class="manager-only">
          <label for="gh-repo">הריפו</label>
          <input id="gh-repo" type="text" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(c ? c.repo : CFG.repo || '')}" placeholder="owner/repo">
          <label for="gh-token">המפתח</label>
          <input id="gh-token" type="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…">
          <div class="gap">${tokenButtons()}</div>
          <label for="gh-key">מפתח הספר (ריק: ספר חדש)</label>
          <input id="gh-key" type="text" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(c ? keyText(c) : '')}" placeholder="recipes או k7m2-9qxp-…">
          <details><summary>הגדרות מתקדמות</summary>
            <label for="gh-branch">ענף (branch)</label>
            <input id="gh-branch" type="text" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc((c && c.branch) || '')}" placeholder="${esc(CFG.branch || 'main')}">
          </details>
        </div>
        <p id="connect-msg" class="msg err" role="alert"></p>
        <div class="row grow"><button class="primary" type="submit">חיבור</button><button type="button" data-act="qr-scan">סריקת QR</button></div>
        <input id="qr-file" type="file" accept="image/*" hidden>
      </form>`;
  }

  const typingCard = () => foldCard('typing', 'כתיבת מתכון', `<label class="check"><input type="checkbox" data-act="auto-complete"${completeOn() ? ' checked' : ''}> השלמת מילים בזמן הקלדה</label>`);
  const clipCard = () => foldCard('clip', 'תמונה מהלוח', `<label class="check"><input type="checkbox" data-act="auto-clip"${autoClipOn() ? ' checked' : ''}> להוסיף למתכון תמונה שהועתקה (כתובת של תמונה בלוח), כשחוזרים לאפליקציה במסך העריכה</label>`);

  // the key for the phone's own transcribing and extracting (not connected to a repository)
  const aiCard = () => {
    const k = getAiKeys();
    return foldCard('ai', 'תמלול וחילוץ במכשיר (AI)', `<p class="note">מפתח Gemini חינמי של גוגל: תמלול הקלטות וחילוץ מתכון, בלי חיבור לריפו.</p>
        <form id="ai-form" novalidate>
          <a class="btn primary wide" href="${GEMINI_KEY_URL}" target="_blank" rel="noopener">יצירת מפתח חינמי באתר של גוגל</a>
          <label for="ai-gemini">מפתח Gemini</label>
          <input id="ai-gemini" type="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(k.gemini)}" placeholder="AIza…">
          <p id="ai-msg" class="msg" role="status"></p>
          <div class="row grow"><button class="primary" type="submit">שמירה</button><button type="button" data-act="ai-test">בדיקה</button></div>
        </form>
        <p class="note"><b>פרטיות:</b> ההקלטה והטקסט נשלחים לגוגל. במסלול החינמי גוגל עשויה להשתמש בתוכן כדי לשפר את המוצרים שלה, ואנשים עשויים לקרוא אותו.</p>`, 'manager-only');
  };
  const logCard = () => foldCard('log', 'יומן אבחון', `<p class="note"><b>${esc(versionText())}</b></p>
        <p class="note">אין בו מפתחות, אבל יש בו טקסט של מתכונים שהוספתם כטקסט.</p>
        <div class="row grow"><button class="primary" data-act="log-copy">העתקת היומן</button><button data-act="log-clear">ניקוי</button></div>
        <details><summary>הצגת היומן (${LOG.count()} אירועים)</summary>
          <textarea id="log-text" class="logbox" readonly rows="10" dir="ltr" aria-label="היומן">${esc(LOG.text(logHeader()))}</textarea></details>`, 'manager-only');

  /** The lines at the top of the copied log: which build, which phone, which settings. No keys, no tokens. */
  function logHeader() {
    const k = getAiKeys();
    return [
      `גרסה: ${APP.build ? `${APP.build} (${APP.sha}, ${APP.date})` : 'פיתוח'}`,
      `מצב: ${isLocal() ? 'מקומי (בלי ריפו)' : `מחובר לריפו ${S.conn.repo} (${S.role || '?'}), ${S.conn.key === Inv.LEGACY_KEY ? 'הספר הראשון' : 'ספר נפרד'}`}${S.manager ? ' · מצב מנהל' : ''}`,
      `מכשיר: ${navigator.userAgent}`,
      `מסך: ${window.innerWidth}x${window.innerHeight} · שפה: ${navigator.language} · ${isNative() ? 'האפליקציה' : 'דפדפן'}`,
      `מפתח Gemini: ${k.gemini ? 'יש' : 'אין'} · השלמת מילים: ${completeOn() ? 'כן' : 'לא'} · הדבקה אוטומטית: ${autoClipOn() ? 'כן' : 'לא'}`,
      `מתכונים בספר: ${S.recipes.length}`,
    ];
  }

  /** Text to the clipboard: the browser's way, then the phone's plugin, then the old select-and-copy. */
  async function copyText(text) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* the next way */ }
    const native = nativeClipboard();
    if (native && native.write) { try { await native.write({ string: text }); return true; } catch (e) { /* the next way */ } }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch (e) { return false; }
  }

  const aiMsg = (t, bad) => { const el = document.getElementById('ai-msg'); if (el) { el.textContent = t || ''; el.className = 'msg' + (bad ? ' err' : ''); } };
  const aiFormKey = () => document.getElementById('ai-gemini').value.trim();
  function saveAiKeys() {
    const gemini = aiFormKey();
    store.set(KEYS.ai, gemini ? JSON.stringify({ gemini }) : null);
    aiMsg(gemini ? 'נשמר. לחצו ״בדיקה״ כדי לראות שהמפתח עובד.' : 'המפתח הוסר. תמלול וחילוץ במכשיר כבויים.');
  }
  async function testAiKeys() {
    const gemini = aiFormKey();
    if (!gemini) { aiMsg('צריך להדביק מפתח.', true); return; }
    aiMsg('בודק…');
    const r = await window.RecipeAi.checkKeys({ geminiKey: gemini });
    LOG.add(r.gemini === 'ok' ? 'info' : 'warn', 'ai-test', `Gemini: ${r.gemini}`);
    aiMsg(`Gemini: ${r.gemini === 'ok' ? 'עובד' : r.gemini}`, r.gemini !== 'ok');
  }

  // ---------- invitations: reading one, sending one, showing one as a QR ----------
  // An invitation (invite.js) is a text: the repository, the book's key and, if the sender chooses, the token. It is received by pasting it,
  // by scanning its QR code, or by opening the link of the invitation page; in every case it only goes into the invitation field, and the
  // person presses "חיבור". Nothing connects by itself: a link in a message must not move the phone to another repository or keep a token.

  const scriptsLoaded = {};
  const loadScriptOnce = (src) => scriptsLoaded[src] || (scriptsLoaded[src] = new Promise((res, rej) => {
    const e = document.createElement('script');
    e.src = src; e.onload = res; e.onerror = () => { delete scriptsLoaded[src]; rej(new Error('לא נטען: ' + src)); };
    document.head.appendChild(e);
  }));

  const connectMsg = (t, bad) => { const el = document.getElementById('connect-msg'); if (el) { el.textContent = t || ''; el.className = 'msg' + (bad ? ' err' : ''); } };

  /** An invitation that arrived: into the field, a line saying what it is, and the card opens. Answers whether it was one. */
  function onInviteText(text) {
    const code = Inv.parseCode(text);
    const m = /recipe-book:\/\/join\?code=([A-Za-z0-9_-]+)|recipe-book:([A-Za-z0-9_-]+)/.exec(String(text || ''));
    if (!code || !m) { toast('זה לא נראה כמו הזמנה לספר המתכונים'); return false; }
    S.pendingInvite = Inv.CODE_PREFIX + (m[1] || m[2]);
    S.openCard = 'book';
    LOG.info('invite', 'התקבלה הזמנה', { fresh: code.key === null, withToken: !!code.token });
    if (parseRoute().name === 'settings') viewSettings(); else go('#/settings');
    setTimeout(() => {
      const known = code.token || (S.conn && S.conn.repo === code.repo) || S.manager;
      connectMsg(`התקבלה הזמנה לריפו ${code.repo}${code.key === null ? ', לספר חדש' : ''}${code.token ? ' (כולל גישה)' : ''}. ${known ? 'לחצו "חיבור".' : 'היא לא כוללת גישה לריפו: בקשו מבעל הספר הזמנה שכוללת אותה.'}`, !known);
      const card = document.getElementById('card-book');
      if (card) card.scrollIntoView({ block: 'start' });
    }, 80);
    return true;
  }

  // The invitation page (join/index.html on GitHub Pages): a link to it carries the code after the '#', which a browser never sends to the
  // page's host. The link is used only while the page answers; otherwise the code itself is sent.
  const joinBase = () => { const c = Inv.checkJoinUrl(store.get(KEYS.join) || ''); return c.ok ? c.value : Inv.JOIN_URL; };
  let joinMemo = null, joinPending = null;
  function joinLive() {
    const url = joinBase();
    if (joinMemo && joinMemo.url === url && Date.now() - joinMemo.at < 10 * 60000) return Promise.resolve(joinMemo.ok);
    if (joinPending && joinPending.url === url) return joinPending.p;
    const p = (async () => {
      let ok = false;
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
        const res = await fetch(url, { cache: 'no-store', signal: ctl.signal });
        clearTimeout(t);
        ok = res.ok && /ספר המתכונים|recipe-book/i.test((await res.text()).slice(0, 4000));
      } catch (e) { ok = false; }
      joinMemo = { url, ok, at: Date.now() }; joinPending = null;
      return ok;
    })();
    joinPending = { url, p };
    return p;
  }

  /** What the invitation is made of, from the boxes in the card. Asks before the token goes in. Null when it should not be sent. */
  async function inviteParts() {
    const c = S.conn;
    if (!c) return null;
    const withToken = document.getElementById('inv-with-token').checked, fresh = document.getElementById('inv-fresh').checked;
    let token = '';
    if (withToken) {
      token = (document.getElementById('inv-token').value || '').trim() || c.token;
      if (!/^[A-Za-z0-9_]{20,255}$/.test(token)) { toast('זה לא נראה כמו מפתח של GitHub'); return null; }
      if (!confirm(`ההזמנה תכלול מפתח גישה לריפו ${c.repo}. מי שיקבל אותה יוכל לקרוא את כל הספרים שבריפו, ולכתוב בהם אם המפתח מאפשר כתיבה. להמשיך?`)) return null;
    }
    const code = Inv.makeCode({ repo: c.repo, key: c.key, branch: c.branch }, token, fresh);
    const live = await joinLive();
    LOG.info('invite', 'נוצרה הזמנה', { withToken, fresh, page: live }); // never the code itself: it can hold the token
    return { fresh, withToken, code, live, link: live ? Inv.inviteLink(joinBase(), code) : '' };
  }

  let nativeSharePlugin;
  function nativeShare() {
    if (nativeSharePlugin !== undefined) return nativeSharePlugin;
    const C = window.Capacitor;
    nativeSharePlugin = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.Share) nativeSharePlugin = C.Plugins.Share;
      else if (C.registerPlugin) { try { nativeSharePlugin = C.registerPlugin('Share'); } catch (e) { nativeSharePlugin = null; } }
    }
    return nativeSharePlugin;
  }
  // The recipe's photos for a share: read from the recipe (the dish first, then the steps, at most 10), written to the app's cache folder
  // with the Filesystem plugin, and handed to the Share plugin as file addresses (it turns them into content addresses with the app's
  // FileProvider, whose paths already include the cache). The text goes along; what the other app does with text AND several pictures is
  // up to it (WhatsApp shows the text under the first picture, some apps drop it).
  const MAX_SHARE_PHOTOS = 10;
  const shareImgsOn = () => store.get(KEYS.shareimgs) !== 'off';
  async function recipePhotoBlobs(r) {
    const out = [];
    for (const im of viewerImages(r).slice(0, MAX_SHARE_PHOTOS)) {
      try {
        const url = isGh(im.url) ? await githubApi().mediaUrl(im.url.slice(3), im.mime) : im.url;
        const blob = await (await fetch(url)).blob();
        if (blob && blob.size) out.push({ blob, mime: blob.type || im.mime || 'image/jpeg' });
      } catch (e) { LOG.warn('share', 'תמונה לא נקראה לשיתוף', e && e.message); }
    }
    return out;
  }
  let nativeFilesystemPlugin;
  function nativeFilesystem() {
    if (nativeFilesystemPlugin !== undefined) return nativeFilesystemPlugin;
    const C = window.Capacitor;
    nativeFilesystemPlugin = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.Filesystem) nativeFilesystemPlugin = C.Plugins.Filesystem;
      else if (C.registerPlugin) { try { nativeFilesystemPlugin = C.registerPlugin('Filesystem'); } catch (e) { nativeFilesystemPlugin = null; } }
    }
    return nativeFilesystemPlugin;
  }
  const blobToBase64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  /** Writes the photos to the cache folder (what an earlier share left there goes first) and answers their file addresses. */
  async function photoFiles(photos) {
    const fs = nativeFilesystem();
    if (!fs) return [];
    try { await fs.rmdir({ path: 'share', directory: 'CACHE', recursive: true }); } catch (e) { /* nothing from before */ }
    const uris = [];
    for (let i = 0; i < photos.length; i++) {
      const done = await fs.writeFile({ path: `share/recipe-photo-${i + 1}.${L.mediaExt(photos[i].mime, '')}`, data: await blobToBase64(photos[i].blob), directory: 'CACHE', recursive: true });
      const uri = done && done.uri ? String(done.uri) : '';
      // the Share plugin accepts only file: addresses; a bare path is turned into one, anything else (content:, http:) cannot be shared
      if (/^file:/i.test(uri)) uris.push(uri);
      else if (uri.startsWith('/')) uris.push('file://' + uri);
      else LOG.warn('share', 'כתובת קובץ שלא ניתן לשתף', uri.slice(0, 40));
    }
    return uris;
  }

  /** A text (and photos) to another app: the phone's share sheet, else the browser's, else the clipboard (`copiedMsg` says so; only the text is
   *  copied, the clipboard holds one thing). An Android WebView has no navigator.share, so the Share plugin is the only way to the sheet
   *  there: a button that "only copies" meant it was not reached. `photos` is [{ blob, mime }]. */
  async function sendText(title, text, copiedMsg = 'ההזמנה הועתקה. אפשר להדביק בכל מקום', { photos = [] } = {}) {
    const sh = nativeShare();
    if (sh && sh.share) {
      let files = [];
      if (photos.length) {
        try { files = await photoFiles(photos); }
        catch (e) { LOG.warn('share', 'התמונות לא הוכנו לשיתוף', e && e.message); toast('התמונות לא נוספו, משתף רק את הטקסט'); }
        if (files.length && files.length < photos.length) toast(`מצרף ${files.length} תמונות מתוך ${photos.length}`);
      }
      const open = (withFiles) => sh.share({ title, text, ...(withFiles ? { files } : {}), dialogTitle: title });
      const cancelled = (e) => /cancel|abort|dismiss/i.test(String((e && e.message) || '')); // the person closed the sheet
      try { const res = await open(files.length > 0); LOG.info('share', 'שיתוף', { photos: files.length, of: photos.length, to: (res && res.activityType) || '' }); return true; }
      catch (e) {
        if (cancelled(e)) return null;
        LOG.warn('share', 'חלון השיתוף של הטלפון לא נפתח', { photos: files.length, of: photos.length, error: e && e.message });
        if (files.length) {
          // the sheet refused the files (an address it cannot hand out, a full cache...): the text alone is still better than a copy
          toast('לא הצלחתי לצרף את התמונות, משתף רק את הטקסט');
          try { await open(false); LOG.info('share', 'שיתוף בלי תמונות אחרי כישלון', { of: photos.length }); return true; }
          catch (e2) { if (cancelled(e2)) return null; LOG.warn('share', 'גם שיתוף הטקסט לבדו נכשל', e2 && e2.message); }
        }
      }
    }
    if (navigator.share) {
      const files = photos.map((p, i) => new File([p.blob], `recipe-photo-${i + 1}.${L.mediaExt(p.mime, '')}`, { type: p.mime }));
      const data = { title, text };
      if (files.length && navigator.canShare && navigator.canShare({ files })) data.files = files;
      try { await navigator.share(data); return true; } catch (e) { if (e && e.name === 'AbortError') return null; }
    }
    const copied = await copyText(text);
    toast(copied ? copiedMsg : 'לא הצלחתי להעתיק');
    return copied;
  }

  async function sendInvite() {
    const q = await inviteParts();
    if (!q) return;
    const own = q.fresh ? ' ייווצר לכם ספר משלכם.' : '';
    const text = q.live
      ? `הזמנה לספר המתכונים של המשפחה. לוחצים על הקישור ואז על "פתיחה בספר המתכונים":\n${q.link}${own ? '\n' + own.trim() : ''}`
      : `הזמנה לספר המתכונים של המשפחה. באפליקציה, בהגדרות, בכרטיס "חיבור לספר", מדביקים את הקוד בשדה "הזמנה" ולוחצים "חיבור".${own}\n${q.code}`;
    await sendText('ספר המתכונים: הזמנה', text);
  }

  async function drawQr(canvas, text) {
    await loadScriptOnce('vendor/qrcode.js');
    const qr = window.qrcode(0, 'M'); qr.addData(text); qr.make();
    const n = qr.getModuleCount(), quiet = 4, total = n + 2 * quiet, px = Math.max(3, Math.ceil(340 / total));
    canvas.width = canvas.height = total * px;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect((c + quiet) * px, (r + quiet) * px, px, px);
  }
  const qrOpen = () => !document.getElementById('qr-overlay').hidden;
  function closeQr() {
    const o = document.getElementById('qr-overlay'), cv = document.getElementById('qr-canvas');
    o.hidden = true; cv.width = cv.height = 1; // the picture may hold a token: it goes with the overlay
  }
  async function showInviteQr() {
    const q = await inviteParts();
    if (!q) return;
    try { await drawQr(document.getElementById('qr-canvas'), q.link || q.code); } catch (e) { toast('יצירת ה־QR נכשלה'); return; }
    document.getElementById('qr-note').textContent = q.live
      ? 'מי שסורק עם מצלמת הטלפון מגיע לדף ההזמנה, ומשם פותח את האפליקציה. אפשר גם בתוך האפליקציה: בהגדרות, "סריקת QR".'
      : 'דף ההזמנות לא פעיל, ולכן ב־QR יש את הקוד עצמו. סורקים אותו בתוך האפליקציה: בהגדרות, "סריקת QR".';
    document.getElementById('qr-warn').textContent = q.withToken ? 'ההזמנה הזאת כוללת מפתח גישה: מי שמצלם את המסך מקבל גישה לריפו. מראים אותה רק למי שמזמינים.' : '';
    document.getElementById('qr-overlay').hidden = false;
    document.querySelector('#qr-overlay [data-act="qr-close"]').focus();
  }

  /** The text of a QR code in a photo (jsQR). A screen photographed from close up often reads better smaller, so three sizes are tried. */
  async function readQr(file) {
    await loadScriptOnce('vendor/jsQR.js');
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const sw = bmp.width || bmp.naturalWidth, sh = bmp.height || bmp.naturalHeight;
    for (const side of [1600, 1000, 640]) {
      const sc = Math.min(1, side / Math.max(sw, sh)), w = Math.round(sw * sc), h = Math.round(sh * sc);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h), r = window.jsQR(d.data, w, h, { inversionAttempts: 'attemptBoth' });
      if (r && r.data) return r.data;
      if (sc === 1) break; // a photo already smaller than the next size gains nothing
    }
    return null;
  }

  // ---------- manager mode and the credit line ----------
  // What only whoever runs the book needs (the repository and key fields, sending invitations, the Gemini key, the log,
  // disconnecting) is hidden until the line at the bottom of Settings is tapped seven times in a row (1.5 s at most between taps).
  // It is a tidy-up for the people who only read, never a lock (anyone can tap), and it is not saved: closing the app turns it off.

  let appInfo = null;
  const creditText = () => `ספר המתכונים · ${appInfo && appInfo.version ? `גרסה ${appInfo.version}` : 'גרסת דפדפן'} · י.א.ב${S.manager ? ' · מצב מנהל' : ''}`;
  function setManager(on) {
    S.manager = !!on;
    document.documentElement.classList.toggle('manager', S.manager);
    toast(S.manager ? 'מצב מנהל פועל, עד שסוגרים את האפליקציה' : 'מצב מנהל כבוי');
    if (parseRoute().name === 'settings') viewSettings();
  }
  let versionTaps = 0, versionTapAt = 0;
  function versionTap() {
    const t = Date.now();
    versionTaps = t - versionTapAt < 1500 ? versionTaps + 1 : 1;
    versionTapAt = t;
    if (versionTaps >= 7) { versionTaps = 0; setManager(!S.manager); }
  }

  // ---------- connecting from the form ----------

  /** What the form asks for: { repo, token, key (null = a new book), branch }. Throws the reason in Hebrew when it cannot be done. */
  function planConnect() {
    const val = (id) => ((document.getElementById(id) || {}).value || '').trim();
    const text = val('inv-code'), mgr = S.manager;
    const code = text ? Inv.parseCode(text) : null;
    const bareKey = !code && text ? Inv.parseKey(text) : null;
    const bad = (c, m) => new ApiError(0, c, m);
    if (text && !code && !bareKey) throw bad('bad_invite', 'לא זיהיתי הזמנה. הדביקו אותה בדיוק כפי שהתקבלה');
    if (bareKey && !mgr) throw bad('bare_key', 'מפתח בלבד לא מספיק: צריך הזמנה שמכילה גם את הריפו והגישה. בקשו מבעל הספר לשלוח הזמנה');
    if (!text && !mgr) throw bad('no_invite', 'כדי להתחבר צריך הזמנה. בקשו מבעל הספר לשלוח לכם אחת');
    let repo = code ? code.repo : '', key = code ? code.key : bareKey, branch = code ? code.branch : '', token = code ? code.token : '';
    if (mgr) { // the fields fill in what the invitation does not say
      repo = repo || val('gh-repo'); token = token || val('gh-token'); branch = branch || val('gh-branch');
      if (!text) {
        const k = val('gh-key');
        key = k ? Inv.parseKey(k) : null; // empty: a new book
        if (k && !key) throw bad('bad_key', 'המפתח של הספר לא תקין. הוא 24 תווים בקבוצות של ארבעה, או המילה recipes לספר הראשון');
      }
    }
    if (branch && !Inv.validBranch(branch)) throw bad('bad_branch', 'שם הענף לא תקין');
    if (!token && S.conn && S.conn.repo === repo) token = S.conn.token; // the same repository: the key this phone already has
    if (!token) throw bad('no_token', code && !mgr ? 'ההזמנה לא כוללת גישה לריפו. בקשו מבעל הספר הזמנה שכוללת אותה' : code ? 'ההזמנה לא כוללת מפתח גישה. הדביקו אותו בשדה "המפתח"' : 'הדביקו את מפתח הגישה של GitHub');
    return { repo, token, key: key || null, branch };
  }

  async function connectFromForm() {
    const plan = planConnect();
    const other = !!S.conn && (!plan.key || plan.repo !== S.conn.repo || plan.key !== S.conn.key);
    if (other && !confirm('לעבור לספר אחר? העותק של הספר הנוכחי יימחק מהמכשיר (בריפו הכול נשאר).')) return false;
    const r = await connectBook(plan);
    LOG.info('connect', r.created ? 'נוצר ספר חדש' : 'מחוברים לספר', { role: r.writable ? 'write' : 'read', first: plan.key === Inv.LEGACY_KEY });
    toast(r.created ? 'נוצר ספר חדש, ומחוברים אליו' : r.writable ? 'מחוברים לספר, במצב עריכה' : 'מחוברים לספר, במצב צפייה (המפתח לקריאה בלבד)');
    return true;
  }

  // ---------- the Settings screen ----------

  const themeCard = () => foldCard('theme', 'תצוגה', `<button data-act="theme" class="wide">${icon(THEMES[theme()][1])} מצב תצוגה: ${THEMES[theme()][2]}</button>
        <label class="check"><input type="checkbox" data-act="haptics"${hapticsOn() ? ' checked' : ''}> רטט קל כשלוחצים על פעולה איטית (שמירה, פרסום, מחיקה…)</label>
        <label class="check"><input type="checkbox" data-act="share-imgs"${shareImgsOn() ? ' checked' : ''}> לצרף את תמונות המתכון כשמשתפים אותו</label>`);

  function bookCard() {
    const connected = !isLocal();
    return foldCard('book', 'חיבור לספר',
      (connected
        ? `<p class="note">מחוברים לספר משותף${S.role === 'admin' ? ': אפשר להוסיף ולערוך' : ' (צפייה בלבד)'}. כדי לעבור לספר אחר, הדביקו הזמנה.</p>`
        : '<p class="note">הספר נשמר רק בטלפון הזה. כדי להתחבר לספר משותף, הדביקו הזמנה.</p>')
      + ghForm()
      + (connected ? '<button class="danger wide manager-only" data-act="logout">ניתוק מהריפו</button>' : ''));
  }

  const inviteCard = () => foldCard('invite', 'הזמנת בני משפחה', `
        <p class="note">מפתח הספר: <b dir="ltr" id="book-key">${esc(keyText(S.conn))}</b> <button type="button" class="link" data-act="key-copy">העתקה</button></p>
        <div id="inv-box">
          <label class="check"><input type="checkbox" id="inv-with-token" data-act="inv-token-toggle"> לכלול בהזמנה מפתח גישה</label>
          <div id="inv-token-box" hidden>
            <label for="inv-token">מפתח לצירוף (ריק: המפתח של הטלפון הזה)</label>
            <input id="inv-token" type="password" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…">
            <a class="btn wide" href="${tokenUrl(false)}" target="_blank" rel="noopener">יצירת מפתח לקריאה בלבד</a>
          </div>
          <label class="check"><input type="checkbox" id="inv-fresh"> הזמנה לספר נפרד, בלי המפתח שלי</label>
          <div class="row grow"><button class="primary" data-act="invite-send">שליחת הזמנה</button><button data-act="invite-qr">הצגת QR</button></div>
        </div>
        <details><summary>הגדרות מתקדמות</summary>
          <label for="join-url">כתובת דף ההזמנות</label>
          <input id="join-url" type="text" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(store.get(KEYS.join) || '')}" placeholder="${esc(Inv.JOIN_URL)}">
        </details>`, 'manager-only');

  function viewSettings() {
    if (S.authError && !S.openCard) S.openCard = 'book';
    view.innerHTML = `
      <header class="appbar"><h1>הגדרות</h1><p>${isLocal() ? 'מצב מקומי: הכול נשמר בטלפון הזה' : S.role === 'admin' ? 'מצב עריכה: אפשר להוסיף ולערוך' : 'מצב צפייה'}</p>${themeBtn()}</header>
      ${isLocal() && S.volatile ? '<div class="banner err">הדפדפן לא מאפשר לשמור נתונים במכשיר, ולכן המתכונים יימחקו כשסוגרים את האפליקציה</div>' : ''}
      ${S.authError ? '<div class="banner err">המפתח של GitHub לא תקין או שפג תוקפו. הדביקו הזמנה חדשה בכרטיס החיבור.</div>' : ''}
      ${bookCard()}
      ${isLocal() ? aiCard() : inviteCard()}
      ${typingCard()}
      ${clipCard()}
      ${logCard()}
      ${themeCard()}
      <p id="credit" class="credit" data-act="version-tap">${esc(creditText())}</p>
      <button class="wide manager-only" data-act="manager-off">יציאה ממצב מנהל</button>`;
  }

  // ---------- print ----------
  // The recipe as a page for A4 (Logic.recipeToPrintHtml). On the phone the native Print plugin (android/.../PrintPlugin.java) loads it
  // in a WebView and opens Android's print dialog (a printer, or "Save as PDF"): window.print() does nothing inside an Android WebView.
  // In a browser a hidden frame is printed.

  let nativePrintPlugin;
  function nativePrint() {
    if (nativePrintPlugin !== undefined) return nativePrintPlugin;
    const C = window.Capacitor;
    nativePrintPlugin = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.Print) nativePrintPlugin = C.Plugins.Print;
      else if (C.registerPlugin) { try { nativePrintPlugin = C.registerPlugin('Print'); } catch (e) { nativePrintPlugin = null; } }
    }
    return nativePrintPlugin;
  }

  /** The recipe's photos as small JPEG data: addresses for the print page, which is loaded on its own and so cannot use the app's blob:
   *  addresses: [{ src, step }] in the order of the viewer (the dish first, then the photos of the steps), `step` 0 for a photo of the dish.
   *  They come from the recipe, not from what the page shows (it showed only the top picture, and none when every photo sat on a step,
   *  and a picture that had not loaded yet was a one-pixel placeholder). A photo that cannot be read is left out. */
  async function printImages(r) {
    const list = viewerImages(r).slice(0, 12);
    const bitmapOf = async (blob) => {
      try { return await createImageBitmap(blob); }
      catch (e) { // an older WebView
        const url = URL.createObjectURL(blob);
        try { return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }); } finally { URL.revokeObjectURL(url); }
      }
    };
    const one = async (im, i) => {
      try {
        const url = isGh(im.url) ? await githubApi().mediaUrl(im.url.slice(3), im.mime) : im.url;
        const bmp = await bitmapOf(await (await fetch(url)).blob());
        const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
        const k = Math.min(1, (i === 0 ? 1000 : 720) / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        return { src: c.toDataURL('image/jpeg', 0.75), step: isStepImage(r, im) ? im.step : 0 };
      } catch (e) { LOG.warn('print', 'תמונה לא נקראה להדפסה', e && e.message); return null; }
    };
    const out = [];
    for (let i = 0; i < list.length; i += 3) out.push(...await Promise.all(list.slice(i, i + 3).map((im, j) => one(im, i + j)))); // three at a time: each is decoded in memory
    return out.filter(Boolean);
  }

  async function printRecipe(r) {
    const images = await printImages(r);
    const html = L.recipeToPrintHtml(r, { images });
    const native = nativePrint();
    if (native && native.print) {
      try { await native.print({ html, name: r.title }); LOG.info('print', `הדפסה: ${r.title}`, { native: true, chars: html.length, photos: images.length, of: (r.images || []).length }); return; }
      catch (e) { LOG.warn('print', 'ההדפסה במכשיר נכשלה', e && e.message); toast('ההדפסה לא נפתחה. אפשר לשתף את המתכון ולהדפיס מהאפליקציה שנפתחת'); return; }
    }
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { toast('ההדפסה לא זמינה בדפדפן הזה'); } setTimeout(() => frame.remove(), 60000); };
    document.body.appendChild(frame);
    frame.srcdoc = html;
    LOG.info('print', `הדפסה: ${r.title}`, { native: false, chars: html.length, photos: images.length, of: (r.images || []).length });
  }

  // ---------- the recipe as one picture (title, photos, ingredients, steps with their photos) ----------
  // Sharing text plus several files depends on what the receiving app does with them (WhatsApp drops the text, some show only text), and
  // an Android WebView cannot put a picture of a page on the clipboard by itself. One picture with everything in it is the one thing
  // every app takes, and it is drawn here on a canvas (right-to-left text, wrapped by words) so no layout engine is involved.
  const PIC = { W: 1080, M: 56, ink: '#222222', gray: '#6b6b6b', accent: '#b4441a', line: '#e3ddd6', max: 15000 };
  const picFont = (px, bold) => `${bold ? '700 ' : ''}${px}px "Noto Sans Hebrew","Segoe UI",Roboto,Arial,sans-serif`;
  async function recipeCanvas(r) {
    const loaded = [];
    for (const x of await printImages(r)) {
      try { const im = new Image(); im.src = x.src; await im.decode(); loaded.push({ im, step: x.step || 0 }); } catch (e) { LOG.warn('share', 'תמונה לא נטענה לתמונת המתכון', e && e.message); }
    }
    const { W, M, ink, gray, accent, line } = PIC, CW = W - 2 * M;
    const cv = document.createElement('canvas'), g = cv.getContext('2d');
    const rrect = (x, y, w, h, rad) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h); };
    // lays the page out from the top; with draw=false it only measures (and so decides the height of the canvas)
    function layout(draw, k) {
      let y = M;
      const setText = (px, bold, color) => { g.font = picFont(px, bold); g.fillStyle = color; g.direction = 'rtl'; g.textAlign = 'right'; g.textBaseline = 'alphabetic'; };
      const wrap = (str, maxW) => {
        const out = []; let cur = '';
        for (const w of String(str).split(/\s+/).filter(Boolean)) {
          const t = cur ? cur + ' ' + w : w;
          if (!cur || g.measureText(t).width <= maxW) cur = t; else { out.push(cur); cur = w; }
        }
        if (cur) out.push(cur);
        return out;
      };
      // a paragraph at `indent` from the right edge; returns nothing, moves y
      const para = (str, px, { bold = false, color = ink, indent = 0, gap = 0.4, lh = 1.45 } = {}) => {
        setText(px, bold, color);
        for (const ln of wrap(str, CW - indent)) { if (draw) g.fillText(ln, W - M - indent, y + px); y += Math.round(px * lh); }
        y += Math.round(px * gap);
      };
      const heading = (str) => {
        y += 18;
        setText(42, true, accent);
        if (draw) { g.fillText(str, W - M, y + 42); g.fillStyle = line; g.fillRect(M, y + 56, CW, 3); }
        y += 82;
      };
      // photos in rows of `cols` inside the width `w` (right aligned at `indent`); each is cropped to fill its tile
      const photos = (items, cols, indent, ratio) => {
        const w = CW - indent, tw = Math.floor((w - (cols - 1) * 16) / cols), th = Math.round(tw * ratio * k);
        for (let i = 0; i < items.length; i += cols) {
          const row = items.slice(i, i + cols), single = row.length === 1;
          const rw = single ? w : tw, rh = single ? Math.round(w * ratio * k) : th;
          row.forEach((it, j) => {
            if (!draw) return;
            const x = W - M - indent - rw - j * (tw + 16), sc = Math.max(rw / it.im.width, rh / it.im.height), sw = rw / sc, sh = rh / sc;
            g.save(); rrect(x, y, rw, rh, 22); g.clip();
            g.drawImage(it.im, (it.im.width - sw) / 2, (it.im.height - sh) / 2, sw, sh, x, y, rw, rh);
            g.restore();
          });
          y += (single ? rh : th) + 16;
        }
        y += 6;
      };
      const general = loaded.filter(x => !x.step), byStep = (n) => loaded.filter(x => x.step === n);
      para(r.title, 60, { bold: true, gap: 0.25, lh: 1.3 });
      const meta = [r.storyteller && `מאת ${r.storyteller}`, r.time, r.servings].filter(Boolean).join(' · ');
      if (meta) para(meta, 32, { color: gray, gap: 0.5 });
      if (general.length) { photos(general.slice(0, 1), 1, 0, 0.62); if (general.length > 1) photos(general.slice(1), 2, 0, 0.75); }
      if ((r.ingredients || []).length) {
        heading('מרכיבים');
        for (const grp of r.ingredients) {
          if (grp.title) para(grp.title + ':', 34, { bold: true, gap: 0.15 });
          for (const it of grp.items) {
            if (draw) { g.fillStyle = accent; g.beginPath(); g.arc(W - M - 10, y + 24, 7, 0, Math.PI * 2); g.fill(); }
            para(it, 34, { indent: 40, gap: 0.12, lh: 1.4 });
          }
        }
      }
      if ((r.steps || []).length) {
        heading('אופן ההכנה');
        r.steps.forEach((st, i) => {
          if (draw) { g.fillStyle = accent; g.beginPath(); g.arc(W - M - 24, y + 26, 24, 0, Math.PI * 2); g.fill(); setText(28, true, '#ffffff'); g.textAlign = 'center'; g.fillText(String(i + 1), W - M - 24, y + 37); }
          para(st, 34, { indent: 68, gap: 0.3, lh: 1.45 });
          const mine = byStep(i + 1);
          if (mine.length) photos(mine, 2, 68, 0.7);
          y += 10;
        });
      }
      if ((r.notes || []).length) {
        heading('הערות');
        for (const n of r.notes) para(n, 32, { gap: 0.3 });
      }
      y += M - 10;
      return y;
    }
    let k = 1, H = layout(false, k);
    for (const kk of [0.75, 0.55, 0.4]) { if (H <= PIC.max) break; k = kk; H = layout(false, k); } // a very long recipe: smaller photos
    H = Math.min(H, PIC.max);
    cv.width = W; cv.height = H;
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
    layout(true, k);
    LOG.info('share', 'תמונת המתכון', { w: W, h: H, photos: loaded.length, of: (r.images || []).length });
    return cv;
  }
  const canvasBlob = (cv, type, q) => new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('לא נוצרה תמונה'))), type, q));

  const shareMenuOpen = () => !document.getElementById('share-menu').hidden;
  /** The menu behind the share button (`kind` 'share') and the one behind the copy button ('copy'): one overlay, two lists. */
  function openShareMenu(kind = 'share') {
    const box = document.getElementById('share-menu');
    box.dataset.kind = kind;
    document.getElementById('share-title').textContent = kind === 'copy' ? 'העתקת המתכון' : 'שיתוף המתכון';
    box.querySelectorAll('.menulist').forEach(l => { l.hidden = l.dataset.menu !== kind; });
    const t = box.querySelector('[data-act="share-text"] b');
    if (t) t.textContent = shareImgsOn() ? 'טקסט עם קבצי התמונות' : 'טקסט בלבד';
    box.hidden = false;
    box.querySelector(`.menulist[data-menu="${kind}"] button`).focus();
  }
  function closeShareMenu() { document.getElementById('share-menu').hidden = true; }

  // ---------- feedback for a press: the button shows it is working, and the phone ticks ----------
  // A slow action (saving, publishing, uploading, deleting) used to give no sign that the press had registered, so people pressed again.
  // Now `track` runs the action for a pressed button: the button shows a spinner and ignores the same press until it is done, the phone
  // ticks when it starts and once more when it ends (a long pulse when it did not work). Ticks come from the Haptics plugin on the phone
  // (registered like the other plugins) or navigator.vibrate in a browser; Settings > תצוגה has the switch (default on).

  const hapticsOn = () => store.get(KEYS.haptics) !== 'off';
  let nativeHapticsPlugin;
  function nativeHaptics() {
    if (nativeHapticsPlugin !== undefined) return nativeHapticsPlugin;
    const C = window.Capacitor;
    nativeHapticsPlugin = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.Haptics) nativeHapticsPlugin = C.Plugins.Haptics;
      else if (C.registerPlugin) { try { nativeHapticsPlugin = C.registerPlugin('Haptics'); } catch (e) { nativeHapticsPlugin = null; } }
    }
    return nativeHapticsPlugin;
  }
  /** kind: 'tap' (a press registered), 'ok' (it worked), 'bad' (it did not). */
  function buzz(kind) {
    if (!hapticsOn()) return;
    try {
      const h = nativeHaptics();
      if (h) {
        const p = kind === 'tap' ? h.impact({ style: 'LIGHT' }) : h.notification({ type: kind === 'ok' ? 'SUCCESS' : 'ERROR' });
        if (p && p.catch) p.catch(() => {});
        return;
      }
      if (navigator.vibrate) navigator.vibrate(kind === 'tap' ? 12 : kind === 'ok' ? 20 : [40, 70, 40]);
    } catch (e) { /* no vibration on this device */ }
  }

  const inflight = new Set(); // the keys of the actions that are running
  const busyKeyOf = (el) => `${el.dataset.act || el.id || ''}:${el.dataset.id || el.dataset.i || ''}`;
  /** Puts aria-busy (the spinner, see style.css) on exactly the buttons whose action is running, also on one that a redraw made new. */
  function syncBusy() {
    document.querySelectorAll('[data-act]').forEach((b) => {
      const on = inflight.has(busyKeyOf(b));
      if (on !== (b.getAttribute('aria-busy') === 'true')) { if (on) b.setAttribute('aria-busy', 'true'); else b.removeAttribute('aria-busy'); }
    });
  }
  /** Runs fn for the pressed button `el`. fn answers false when it did not work and null when nothing was done (a cancelled question). */
  async function track(el, fn, key) {
    key = key || busyKeyOf(el);
    if (inflight.has(key)) { buzz('tap'); return false; } // pressed again while it works: ignored
    inflight.add(key);
    syncBusy();
    if (!el.dataset.act) el.setAttribute('aria-busy', 'true'); // a form's submit button has no action of its own
    buzz('tap');
    let res;
    try { res = await fn(); }
    catch (e) { res = false; LOG.error('js', `פעולה נכשלה: ${key}`, e && e.message); }
    inflight.delete(key);
    syncBusy();
    if (!el.dataset.act) el.removeAttribute('aria-busy');
    if (res !== null) buzz(res === false ? 'bad' : 'ok');
    return res;
  }

  // ---------- events ----------

  document.addEventListener('click', async (ev) => {
    if (ev.target.id === 'qr-overlay') { closeQr(); return; } // only a tap on the dimmed area itself
    if (ev.target.id === 'share-menu') { closeShareMenu(); return; }
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'copy-all' && el.closest('#share-menu')) closeShareMenu(); // the slow choices of the share menu close it themselves when they are ready
    switch (act) {
      case 'theme': store.set(KEYS.theme, THEMES[theme()][0] === 'auto' ? null : THEMES[theme()][0]); applyTheme(); route(); break;
      case 'home': go('#/'); break;
      case 'tag': S.tag = el.dataset.tag; renderResults(); break;
      case 'tag-go': S.tag = el.dataset.tag; S.query = ''; break; // the link goes to the list
      case 'sort': S.sort = S.sort === 'new' ? 'title' : 'new'; store.set(KEYS.sort, S.sort); renderResults(); break;
      case 'group': S.group = S.group === 'category' ? 'none' : 'category'; store.set(KEYS.group, S.group); renderResults(); break;
      case 'cat-toggle': { const k = el.dataset.cat; if (S.collapsed.has(k)) S.collapsed.delete(k); else S.collapsed.add(k); store.set(KEYS.collapsed, JSON.stringify([...S.collapsed])); renderResults(); break; }
      case 'tick': el.classList.toggle('done'); break;
      case 'find-next': stepFind(1, true); break;
      case 'find-prev': stepFind(-1, true); break;
      case 'wake': setWake(el.checked); break;
      case 'copy-part': { // one part of the recipe on the clipboard, a line for each item (the way the edit form takes it)
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (!r) break;
        const part = el.dataset.part;
        const text = part === 'ingredients' ? L.ingredientsToText(r.ingredients || []) : L.linesToText(part === 'steps' ? r.steps || [] : r.notes || []);
        const what = { ingredients: 'המרכיבים', steps: 'אופן ההכנה', notes: 'ההערות' }[part];
        toast((await copyText(text)) ? `${what} הועתקו` : 'לא הצלחתי להעתיק');
        break;
      }
      case 'copy-all': { // the whole recipe as text: title, ingredients, steps and notes
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (r) toast((await copyText(L.recipeToText(r))) ? 'כל המתכון הועתק' : 'לא הצלחתי להעתיק');
        break;
      }
      case 'copy-field': { // a text box of the edit form, as it is written now
        const ta = document.getElementById(el.dataset.for);
        if (!ta || !ta.value.trim()) { toast('אין מה להעתיק'); break; }
        toast((await copyText(ta.value)) ? `${el.dataset.what} הועתקו` : 'לא הצלחתי להעתיק');
        break;
      }
      case 'copy-all-form': { // the whole recipe from what is in the edit form now
        const val = (id) => (document.getElementById(id) || {}).value || '';
        const text = L.recipeToText({ title: val('f-title'), storyteller: val('f-storyteller'), time: val('f-time'), servings: val('f-servings'), ingredients: L.textToIngredients(val('f-ingredients')), steps: L.textToLines(val('f-steps')), notes: L.textToLines(val('f-notes')) });
        toast((await copyText(text)) ? 'כל המתכון הועתק' : 'לא הצלחתי להעתיק');
        break;
      }
      case 'print': {
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (r) await track(el, () => printRecipe(r));
        break;
      }
      case 'share': openShareMenu('share'); break;
      case 'copy-menu': openShareMenu('copy'); break;
      case 'share-close': closeShareMenu(); break;
      case 'share-text': {
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (!r) break;
        await track(el, async () => {
          const want = shareImgsOn() && (r.images || []).length;
          const photos = want ? await recipePhotoBlobs(r) : [];
          if (want && !photos.length) { LOG.warn('share', 'אף תמונה לא נקראה לשיתוף', { images: r.images.length }); toast('לא הצלחתי לקרוא את התמונות, משתף רק את הטקסט'); }
          closeShareMenu();
          return sendText(r.title, L.recipeToText(r), 'המתכון הועתק (בלי התמונות)', { photos });
        });
        break;
      }
      case 'share-picture': {
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (!r) break;
        await track(el, async () => {
          let blob;
          try { blob = await canvasBlob(await recipeCanvas(r), 'image/jpeg', 0.88); }
          catch (e) { LOG.warn('share', 'תמונת המתכון לא נוצרה', e && e.message); toast('לא הצלחתי ליצור את התמונה'); return false; }
          closeShareMenu();
          const file = () => new File([blob], 'recipe.jpg', { type: 'image/jpeg' });
          const sh = nativeShare();
          if (!(sh && sh.share) && !(navigator.share && navigator.canShare && navigator.canShare({ files: [file()] }))) { // nowhere to send it: keep it as a file
            const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${r.title}.jpg`; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
            toast('התמונה נשמרה כקובץ'); return true;
          }
          return sendText(r.title, r.title, 'המתכון הועתק', { photos: [{ blob, mime: 'image/jpeg' }] });
        });
        break;
      }
      case 'copy-picture': {
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (!r) break;
        await track(el, async () => {
          try {
            if (!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem)) throw new Error('no image clipboard');
            const png = await canvasBlob(await recipeCanvas(r), 'image/png');
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
            closeShareMenu(); toast('התמונה הועתקה. אפשר להדביק בכל מקום שמקבל תמונות'); return true;
          } catch (e) {
            LOG.warn('clipboard', 'העתקת תמונת המתכון נכשלה', e && e.message);
            closeShareMenu(); toast('הטלפון לא מאפשר להעתיק תמונה מכאן. אפשר לבחור "שיתוף כתמונה אחת"'); return false;
          }
        });
        break;
      }
      case 'photo': {
        if (Date.now() - heroSwiped < 400) break; // the click that ends a swipe of the top picture
        const r = S.recipes.find(x => x.id === parseRoute().id);
        if (r && r.images && r.images.length) { const list = viewerImages(r); hintOpened(); showPhoto(list, Number(el.dataset.i) || 0, '', list.map(im => (isStepImage(r, im) ? im.step : 0))); }
        break;
      }
      case 'lb-close': if (Date.now() - lbSwiped > 400) closePhoto(); break; // not the click that ends a swipe
      case 'lb-prev': ev.stopPropagation(); showPhoto(box.images, box.i - 1, 'prev'); break;
      case 'lb-next': ev.stopPropagation(); showPhoto(box.images, box.i + 1, 'next'); break;
      // add
      case 'rec-start': startRec(); break;
      case 'rec-stop': if (rec) rec.recorder.stop(); break;
      case 'pick-audio': document.getElementById('audio-file').click(); break;
      case 'audio-drop': URL.revokeObjectURL(A.audios[Number(el.dataset.i)].url); A.audios.splice(Number(el.dataset.i), 1); viewAdd(); break;
      case 'pick-photos': document.getElementById('photo-files').click(); break;
      case 'photo-drop': ev.preventDefault(); URL.revokeObjectURL(A.photos[Number(el.dataset.i)].url); A.photos.splice(Number(el.dataset.i), 1); viewAdd(); break;
      case 'mode': if (!A.recording && !A.busy) { A.mode = el.dataset.mode === 'text' ? 'text' : 'audio'; viewAdd(); } break;
      case 'send': await track(el, sendRecipe); break;
      case 'send-bg': A.leave = true; toast('ממשיכים ברקע. הטיוטה תופיע ברשימה'); go('#/'); refresh(); break;
      // edit
      case 'dismiss-error': { // local mode: the message about the automatic step is not wanted any more
        const id = E && E.id;
        if (!id) break;
        await track(el, async () => {
          try { upsert(await api(`/api/recipes/${id}`, { method: 'PUT', json: { clearError: true } })); if (E && E.id === id) viewEdit({ id }); return true; } // the form is drawn from E, so what is typed stays
          catch (e) { toast('לא הצלחתי להסתיר את ההודעה'); return false; }
        });
        break;
      }
      case 'edit-back': leaveEdit(); break;
      case 'publish': await track(el, () => saveEdit('published')); break;
      case 'save-draft': await track(el, () => saveEdit('draft')); break;
      case 'save': await track(el, () => saveEdit('published')); break;
      case 'unpublish': if (confirm('המתכון יוסתר מהמשפחה עד שתפרסמו אותו שוב. להמשיך?')) await track(el, () => saveEdit('draft')); break;
      case 'redo-transcribe': await track(el, () => rerunStep('transcribe')); break;
      case 'redo-extract': await track(el, () => rerunStep('extract')); break;
      case 'pick-more': document.getElementById('more-photos').click(); break;
      case 'pick-rec': document.getElementById('more-audio').click(); break;
      case 'audio-del':
        if (E && confirm('להסיר את ההקלטה מהמתכון?')) {
          await track(el, async () => {
            try { upsert(await api(`/api/recipes/${E.id}/audio/${el.dataset.id}`, { method: 'DELETE' })); renderAudio(); return true; }
            catch (e) { editMsg(e.message); return false; }
          });
        }
        break;
      case 'clip-paste': await track(el, () => addFromClipboard({ auto: false })); break;
      case 'tag-add': addTag(el.dataset.tag); break;
      case 'sugg': pickSuggestion(Number(el.dataset.i)); break;
      case 'step-toggle': {
        const list = el.closest('.phw').querySelector('.steplist'), open = list.hasAttribute('hidden');
        document.querySelectorAll('.steplist').forEach(l => { l.hidden = true; }); // one list open at a time
        document.querySelectorAll('.stepbtn').forEach(b => b.setAttribute('aria-expanded', 'false'));
        if (open) { list.hidden = false; el.setAttribute('aria-expanded', 'true'); }
        break;
      }
      case 'step-more': { // the "…" of a step: its whole text in a small box under it
        const box = el.closest('.stepcol, .stepopt').querySelector('.fulltext');
        if (!box) break;
        box.hidden = !box.hidden;
        el.setAttribute('aria-expanded', String(!box.hidden));
        el.textContent = box.hidden ? '…' : 'פחות';
        el.style.fontSize = box.hidden ? '' : '13px';
        break;
      }
      case 'step-pick':
        if (E) { E.values.imageSteps = { ...E.values.imageSteps, [el.dataset.id]: Number(el.dataset.n) }; renderPhotos(); }
        break;
      case 'photo-del':
        ev.preventDefault();
        if (confirm('למחוק את התמונה?')) {
          await track(el, async () => {
            try {
              const id = E.id;
              upsert(await api(`/api/recipes/${id}/photos/${el.dataset.id}`, { method: 'DELETE' }));
              viewEdit({ id });
              return true;
            } catch (e) { editMsg(e.message); return false; }
          });
        }
        break;
      case 'delete':
        if (confirm('למחוק את המתכון לצמיתות, כולל התמונות וההקלטה?')) {
          await track(el, async () => {
            try {
              await api(`/api/recipes/${E.id}`, { method: 'DELETE' });
              S.recipes = S.recipes.filter(r => r.id !== E.id); E = null; toast('המתכון נמחק'); go('#/');
              return true;
            } catch (e) { editMsg(e.message); return false; }
          });
        }
        break;
      // recordings from the repository load on a tap (they can be several MB)
      case 'load-audio': {
        el.disabled = true; el.textContent = 'טוען…';
        try {
          const a = document.createElement('audio');
          a.controls = true; a.src = await githubApi().mediaUrl(el.dataset.gh, el.dataset.mime);
          el.replaceWith(a);
          a.play().catch(() => {});
        } catch (e) { el.disabled = false; el.textContent = 'לא הצלחתי לטעון את ההקלטה. נסו שוב'; }
        break;
      }
      // settings
      case 'share-imgs': store.set(KEYS.shareimgs, el.checked ? null : 'off'); break;
      case 'haptics': store.set(KEYS.haptics, el.checked ? null : 'off'); if (el.checked) buzz('ok'); break; // a sample of the tick when it is switched on
      case 'auto-clip': store.set(KEYS.autoclip, el.checked ? null : 'off'); break;
      case 'auto-complete': store.set(KEYS.complete, el.checked ? null : 'off'); if (!el.checked) hideComplete(); break;
      case 'complete': pickComplete(+el.dataset.i); break;
      case 'spell-fix': fixSpell(el.dataset.for, +el.dataset.i); break;
      case 'resplit': await track(el, () => resplit()); break;
      case 'claude-copy': copyForClaude(); break;
      case 'claude-paste': pasteClaudeAnswer(); break;
      case 'claude-apply': await track(el, () => applyClaudeAnswer()); break;
      case 'log-copy': toast((await copyText(LOG.text(logHeader()))) ? 'היומן הועתק. הדביקו אותו בשיחה' : 'לא הצלחתי להעתיק. אפשר לפתוח את היומן ולהעתיק ידנית'); break;
      case 'log-clear': LOG.clear(); LOG.info('log', 'היומן נוקה'); viewSettings(); break;
      case 'version-tap': versionTap(); break;
      case 'manager-off': setManager(false); break;
      case 'key-copy': toast((await copyText(keyText(S.conn))) ? 'המפתח הועתק' : `לא הצלחתי להעתיק. המפתח: ${keyText(S.conn)}`); break;
      case 'inv-token-toggle': document.getElementById('inv-token-box').hidden = !el.checked; break;
      case 'invite-send': await track(el, () => sendInvite()); break;
      case 'invite-qr': await track(el, () => showInviteQr()); break;
      case 'qr-close': closeQr(); break;
      case 'qr-scan': document.getElementById('qr-file').click(); break;
      case 'ai-test': await track(el, () => testAiKeys()); break;
      case 'logout':
        if (confirm('לנתק את החיבור לריפו? העותק של המתכונים יימחק מהמכשיר (בריפו הכול נשאר), והמתכונים שנשמרו בטלפון במצב מקומי יחזרו.')) {
          disconnect(); E = null; resetAdd(); go('#/'); refresh();
        }
        break;
      default:
    }
  });

  document.addEventListener('input', (ev) => {
    const t = ev.target;
    if (t.id === 'q') { S.query = t.value; renderResults(); renderSugg(); }
    else if (t.id === 'find') { R.find = t.value; applyFind(true); }
    else if (t.dataset.f && E) {
      E.values[t.dataset.f] = t.value;
      if (['title', 'ingredients', 'steps', 'tags', 'storyteller', 'time'].includes(t.dataset.f)) scheduleTagSugg();
      if (t.dataset.f === 'steps') scheduleStepPickers();
    }
    else if (t.dataset.a) A[t.dataset.a] = t.value;
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.target.id === 'find') { ev.preventDefault(); stepFind(ev.shiftKey ? -1 : 1, true); }
    else if (ev.target.id === 'q' && (ev.key === 'Enter' || ev.key === 'Escape')) { hideSugg(); if (ev.key === 'Enter') ev.target.blur(); }
  });
  // the suggestions open with the box and close when it loses focus; a tap on one must not take the focus away first
  let suggTimer = null;
  document.addEventListener('focusin', (ev) => { if (ev.target.id === 'q') { clearTimeout(suggTimer); renderSugg(); } });
  document.addEventListener('focusout', (ev) => {
    if (ev.target.id !== 'q') return;
    clearTimeout(suggTimer);
    suggTimer = setTimeout(() => { if (!document.activeElement || document.activeElement.id !== 'q') hideSugg(); }, 150); // a late close must not hide a box that has the focus again
  });
  document.addEventListener('mousedown', (ev) => { if (ev.target.closest && ev.target.closest('#sugg')) ev.preventDefault(); });

  // the step pickers under the photos list the steps as typed: refresh them (not on every keystroke, and not while one is open)
  let stepPickTimer = null, stepPickSig = '';
  function scheduleStepPickers() {
    clearTimeout(stepPickTimer);
    stepPickTimer = setTimeout(() => {
      const sig = L.textToLines(E ? E.values.steps : '').map(x => x.slice(0, 20)).join('|');
      if (sig === stepPickSig || document.querySelector('.steplist:not([hidden])')) return; // not while a list is open
      stepPickSig = sig; renderPhotos();
    }, 500);
  }

  document.addEventListener('change', async (ev) => {
    const t = ev.target;
    if (t.id === 'qr-file') {
      const f = t.files && t.files[0];
      t.value = '';
      if (!f) return;
      try {
        const text = await readQr(f);
        if (!text) { connectMsg('לא נמצא קוד QR בתמונה. מצלמים מקרוב, כשהקוד ממלא את רוב התמונה.', true); return; }
        onInviteText(text);
      } catch (e) { connectMsg('קריאת הקוד נכשלה', true); }
      return;
    }
    if (t.id === 'join-url') {
      const c = Inv.checkJoinUrl(t.value);
      if (!c.ok) { toast(c.error); return; }
      store.set(KEYS.join, t.value.trim() ? c.value : null);
      joinMemo = null;
      toast(t.value.trim() ? 'כתובת דף ההזמנות נשמרה' : 'חזרנו לכתובת הרגילה');
      return;
    }
    if (t.id === 'audio-file' && t.files.length) { Array.from(t.files).forEach(addAudioFile); viewAdd(); }
    else if (t.id === 'photo-files') { await addPhotos(t.files); }
    else if (t.id === 'more-audio' && t.files.length && E) {
      const files = Array.from(t.files), id = E.id;
      const btn = document.querySelector('[data-act="pick-rec"]') || t; // the visible button gets the spinner
      await track(btn, async () => {
        try {
          const fd = new FormData();
          for (const f of files) fd.append('audio', f, f.name);
          setAudioNote(`מעלה ${files.length === 1 ? 'הקלטה' : `${files.length} הקלטות`}… (${fmtSize(files.reduce((n, f) => n + f.size, 0))})`);
          upsert(await api(`/api/recipes/${id}/audio`, { method: 'POST', body: fd }));
          setAudioNote('');
          toast('ההקלטות נוספו למתכון');
          return true;
        } catch (e) { setAudioNote(''); editMsg(e.message); return false; }
      });
    }
    else if (t.id === 'more-photos' && t.files.length && E) {
      const files = Array.from(t.files), id = E.id;
      const btn = document.querySelector('[data-act="pick-more"]') || t; // the visible button gets the spinner
      await track(btn, async () => {
        try {
          const fd = new FormData();
          for (let i = 0; i < files.length; i++) {
            setPhotoNote(files.length === 1 ? 'מכין את התמונה…' : `מכין תמונה ${i + 1} מתוך ${files.length}…`);
            const s = await shrink(files[i]);
            fd.append('photos', s, s.name);
          }
          setPhotoNote(`מעלה ${files.length === 1 ? 'תמונה' : `${files.length} תמונות`} לריפו…`);
          upsert(await api(`/api/recipes/${id}/photos`, { method: 'POST', body: fd }));
          setPhotoNote('');
          if (E && E.id === id) viewEdit({ id });
          return true;
        } catch (e) { setPhotoNote(''); editMsg(e.message); return false; }
      });
    }
  });

  document.addEventListener('submit', async (ev) => {
    const form = ev.target;
    ev.preventDefault();
    if (form.id === 'ai-form') { saveAiKeys(); return; }
    if (form.id !== 'gh-form') return;
    const btn = form.querySelector('button[type=submit]');
    connectMsg('');
    await track(btn, async () => {
      try {
        const done = await connectFromForm();
        if (done) { go('#/'); await refresh(); }
        return done ? true : null; // null: the person said no to the question, nothing was done
      } catch (e) { connectMsg(e.message, true); return false; }
    }, 'gh-form');
  });

  // Settings cards: only one is open at a time, and opening one brings it to the top of the screen. A card drawn open on a redraw
  // fires this too, but S.openCard already says so then, and nothing moves.
  document.addEventListener('toggle', (ev) => {
    const d = ev.target;
    if (!d.classList || !d.classList.contains('foldd')) return;
    if (d.open) {
      const fresh = S.openCard !== d.dataset.card;
      S.openCard = d.dataset.card;
      document.querySelectorAll('details.foldd[open]').forEach((o) => { if (o !== d) o.open = false; });
      if (fresh) setTimeout(() => d.closest('.card').scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
    } else if (S.openCard === d.dataset.card) S.openCard = null;
  }, true);

  window.addEventListener('hashchange', route);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.conn && Date.now() - S.fetchedAt > 60000 && !A.busy) refresh();
    if (document.visibilityState === 'visible') clipboardCheck();
  });
  window.addEventListener('focus', clipboardCheck);

  // an ordinary paste: a picture file, or (outside a text field) an address of a picture
  document.addEventListener('paste', (ev) => {
    if (!E || parseRoute().name !== 'edit' || !isAdmin() || !ev.clipboardData) return;
    const file = Array.from(ev.clipboardData.files || []).find((f) => /^image\//.test(f.type));
    const text = ev.clipboardData.getData('text/plain');
    const inField = /^(INPUT|TEXTAREA)$/.test((ev.target && ev.target.tagName) || '');
    if (file) { ev.preventDefault(); addFromClipboard({ auto: false, item: { blob: file } }); }
    else if (!inField && Web.imageUrlFromText(text, { strict: false })) { ev.preventDefault(); addFromClipboard({ auto: false, item: { text } }); }
  });

  // ---------- the phone's back button ----------
  // Capacitor 8's Android core does nothing with the back button (that is in the @capacitor/app plugin), so without the plugin the button
  // closed the app from any screen. The plugin reports each press as a 'backButton' event and what it does is decided here, the same as
  // the arrows inside the app: the photo viewer closes first, an edit form asks before it drops changes, a recipe, Add and Settings go to
  // the list, and on the list a search or a tag is undone first and only then the app closes.

  function leaveEdit() {
    if (!dirty() || confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור?')) {
      const r = S.recipes.find(x => x.id === (E && E.id));
      E = null; go(r && r.status === 'published' ? '#/r/' + r.id : '#/');
    }
  }

  let nativeAppPlugin;
  function nativeApp() {
    if (nativeAppPlugin !== undefined) return nativeAppPlugin;
    const C = window.Capacitor;
    nativeAppPlugin = null;
    if (isNative() && C) {
      if (C.Plugins && C.Plugins.App) nativeAppPlugin = C.Plugins.App;
      else if (C.registerPlugin) { try { nativeAppPlugin = C.registerPlugin('App'); } catch (e) { nativeAppPlugin = null; } }
    }
    return nativeAppPlugin;
  }

  function handleBack() {
    LOG.info('back', parseRoute().name, { viewer: !document.getElementById('lightbox').hidden });
    if (qrOpen()) { closeQr(); return; }
    if (shareMenuOpen()) { closeShareMenu(); return; }
    if (!document.getElementById('lightbox').hidden) { closePhoto(); return; }
    const r = parseRoute();
    if (r.name === 'edit') { leaveEdit(); return; }
    if (r.name === 'add' && A.busy) { A.leave = true; toast('ממשיכים ברקע. הטיוטה תופיע ברשימה'); go('#/'); refresh(); return; }
    if (r.name !== 'list') { go('#/'); return; }
    if (S.tag || S.query) { // on the list: undo the search or the tag first
      S.tag = ''; S.query = '';
      const q = document.getElementById('q'); if (q) { q.value = ''; q.blur(); }
      renderResults(); renderSugg();
      return;
    }
    const app = nativeApp();
    if (app && app.exitApp) app.exitApp();
  }
  (function () {
    const app = nativeApp();
    if (app && app.addListener) { try { app.addListener('backButton', () => handleBack()); } catch (e) { /* no plugin: the button does what the phone does */ } }
  })();

  // an invitation opened from a link (recipe-book://join?code=..., from the invitation page): it goes into the field, nothing connects
  (function () {
    const app = nativeApp();
    if (!app) return;
    try { app.addListener('appUrlOpen', (e) => { if (e && e.url) onInviteText(e.url); }); } catch (e) { /* no plugin */ }
    try { app.getLaunchUrl().then((r) => { if (r && r.url) setTimeout(() => onInviteText(r.url), 400); }).catch(() => {}); } catch (e) { /* no plugin */ }
    try { app.getInfo().then((i) => { appInfo = i; const el = document.getElementById('credit'); if (el) el.textContent = creditText(); }).catch(() => {}); } catch (e) { /* no plugin */ }
  })();

  /** A key that was entered without the "I upload recipes" box, or an older connection saved as a viewer, may still be able to write:
   *  ask GitHub once on start and, if so, switch to the uploader's mode. */
  async function promoteIfWritable() {
    if (isLocal() || S.role === 'admin' || S.authError) return;
    try {
      const ping = await githubApi()('/api/ping', { probeWrite: true });
      if (!ping.canWrite) return;
      S.conn = { ...S.conn, role: 'admin' }; ghApi = null;
      store.set(KEYS.conn, JSON.stringify(S.conn));
      S.role = 'admin';
      toast('המפתח מאפשר כתיבה, מעכשיו במצב עריכה');
      renderTabs();
      await refresh();
    } catch (e) { /* offline or refused: stays as it is */ }
  }

  // ---------- start ----------

  applyTheme();
  S.role = isLocal() ? 'admin' : S.conn.role;
  LOG.info('start', versionText(), [logHeader()[1], logHeader()[4]].join(' | '));
  route();
  promoteIfWritable();
  // connected: show what was fetched last time at once, then ask the repository
  if (!isLocal()) {
    githubApi().cachedList().then((c) => { if (c && !S.loaded) { S.recipes = c.recipes; redraw(); } }).catch(() => {});
  }
  refresh();

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !isNative()) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* works without it, just not offline */ });
  }
})();
