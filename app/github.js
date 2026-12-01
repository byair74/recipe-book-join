/* The recipe book's storage when it is connected: the GitHub repository itself. There is no server. Each recipe is a
 * folder of plain files that anyone can read in the repo:
 *
 *   <book>/<id>/recipe.json        the record (fields, status, which photos and recording belong to it)
 *   <book>/<id>/<mediaId>.jpg      its photos
 *   <book>/<id>/<mediaId>.m4a      its recording
 *
 * <book> is the book's folder: `recipes` for the first book, `data/<key>` for every other (a repository can hold several,
 * each found by its key, see invite.js). A new book also has `data/<key>/book.json`, a marker (git has no empty folders, and the
 * marker is what "this book exists" means when someone joins with a key).
 *
 * This module answers the same calls as local.js and the screens never know which one they talk to. Reading uses the
 * Git Data API (one call lists every recipe folder; each recipe.json is fetched once and cached by its sha, so a
 * refresh costs one request plus whatever changed). Writing makes one commit per action through the same API
 * (blobs, tree, commit, ref update), retrying on top of the new head when someone pushed in between.
 * Transcribing and extracting are not done here: a GitHub Actions workflow does it when a draft is pushed
 * (scripts/process-recipes.mjs); asking for it again is just a commit that puts the draft back in the queue.
 * Works as window.RecipeGithub and as a CommonJS module (the tests give it a fake fetch). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.RecipeGithub = factory(root.RecipeLogic);
})(typeof self !== 'undefined' ? self : this, function (Logic) {
  'use strict';

  const MAX_AUDIOS_PER_RECIPE = 10;
  const MAX_AUDIO = 25 * 1024 * 1024;
  const MAX_PHOTO = 15 * 1024 * 1024;
  const MAX_PHOTOS_PER_REQUEST = 12;
  const MAX_PHOTOS_PER_RECIPE = 30;
  const AUDIO_NAME = /\.(m4a|mp3|mp4|wav|ogg|oga|opus|webm|aac|amr|3gp|flac|mpga|mpeg)$/i;
  const RAW = 'application/vnd.github.raw+json';

  class GhError extends Error {
    constructor(status, code, message, extra) {
      super(message);
      this.status = status;
      this.code = code;
      this.extra = extra;
    }
  }

  function randomId(bytes) {
    const a = crypto.getRandomValues(new Uint8Array(bytes));
    return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function toBase64(buffer) {
    if (typeof Buffer !== 'undefined') return Buffer.from(buffer).toString('base64');
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  function memoryCache() {
    const m = new Map();
    return { async get(k) { return m.get(k); }, async put(k, v) { m.set(k, v); } };
  }

  /** Runs fn over items, at most `limit` at a time, keeping the order of the results. */
  async function pool(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
    }));
    return out;
  }

  const files = (form, name) => form.getAll(name).filter(v => v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && v.size > 0);
  const text = (record) => JSON.stringify(record, null, 2) + '\n';

  /**
   * @param opts { repo: 'owner/name', token, role, branch, book ('recipes' or 'data/<key>'), apiBase, fetchImpl, cache: {get(key), put(key, value)},
   *               makeUrl(blob) -> url, revokeUrl(url), now }
   */
  function createGithubApi({ repo, token, role = 'viewer', branch = 'main', book = 'recipes', apiBase = 'https://api.github.com', fetchImpl, cache = memoryCache(), makeUrl, revokeUrl, now = () => new Date() }) {
    if (!/^(recipes|data\/[a-z0-9]{1,64})$/.test(book)) throw new GhError(400, 'bad_book', 'תיקיית ספר לא תקינה');
    const base = `${apiBase}/repos/${repo}`;
    const dirPath = (id) => `${book}/${id}`;
    const listKey = 'list:' + book; // what is shown offline belongs to one book
    const doFetch = fetchImpl || ((...a) => fetch(...a));
    const urls = new Map(); // blob sha -> object URL
    // GitHub lets browsers keep a GET for a minute; reads that must see the latest push carry a changing query instead
    const fresh = () => `_=${Date.now()}`;

    async function errorFrom(res) {
      let msg = '';
      try { msg = (await res.json()).message || ''; } catch (e) { /* no body */ }
      switch (res.status) {
        case 401: return new GhError(401, 'unauthorized', 'המפתח לא תקין או שפג תוקפו');
        case 403:
          if (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(msg)) return new GhError(403, 'rate_limit', 'GitHub הגביל זמנית את מספר הבקשות. נסו שוב בעוד כמה דקות');
          return new GhError(403, 'forbidden', 'למפתח אין הרשאה לפעולה הזו. כדי להעלות מתכונים הוא צריך הרשאת כתיבה לתוכן הריפו');
        case 404: return new GhError(404, 'not_found', 'לא נמצא. בדקו את שם הריפו ושהמפתח מאפשר גישה אליו');
        case 422: return new GhError(422, 'unprocessable', msg || 'GitHub דחה את הבקשה');
        default: return new GhError(res.status, 'error', msg || 'GitHub החזיר שגיאה');
      }
    }

    async function call(path, { method = 'GET', json, accept } = {}) {
      const headers = { authorization: `Bearer ${token}`, accept: accept || 'application/vnd.github+json' };
      if (json !== undefined) headers['content-type'] = 'application/json';
      let res;
      try { res = await doFetch(base + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : undefined }); }
      catch (e) { throw new GhError(0, 'network', 'אין חיבור לאינטרנט'); }
      if (!res.ok) throw await errorFrom(res);
      return res;
    }
    const getJson = async (path, opts) => (await call(path, opts)).json();

    // ---------- reading ----------

    async function headSha() {
      return (await getJson(`/git/ref/heads/${branch}?${fresh()}`)).object.sha;
    }

    /** The book's folder at the branch head: { exists, folders: Map(recipe id -> { recordSha, files: Map(name -> { sha, size }) }) }.
     *  `exists` is false when the book's folder is not there at all (a book that was never made, or a key that was mistyped). */
    async function readBook() {
      const folders = new Map();
      let tree = await getJson(`/git/trees/${branch}?${fresh()}`);
      const parts = book.split('/');
      for (let i = 0; i < parts.length; i++) {
        const e = tree.tree.find(x => x.path === parts[i] && x.type === 'tree');
        if (!e) return { exists: false, folders };
        // a tree sha never changes: no cache-busting needed
        tree = await getJson(`/git/trees/${e.sha}${i === parts.length - 1 ? '?recursive=1' : ''}`);
      }
      for (const e of tree.tree) {
        if (e.type !== 'blob') continue;
        const m = /^([a-f0-9]{12})\/([^/]+)$/.exec(e.path);
        if (!m) continue;
        if (!folders.has(m[1])) folders.set(m[1], { recordSha: null, files: new Map() });
        if (m[2] === 'recipe.json') folders.get(m[1]).recordSha = e.sha;
        else folders.get(m[1]).files.set(m[2], { sha: e.sha, size: e.size });
      }
      return { exists: true, folders };
    }
    const readFolders = async () => (await readBook()).folders;

    async function loadRecord(sha) {
      const key = 'rec:' + sha;
      const hit = await cache.get(key);
      if (hit) return hit;
      const record = JSON.parse(await (await call(`/git/blobs/${sha}`, { accept: RAW })).text());
      await cache.put(key, record);
      return record;
    }

    /** The record as the screens get it: media point at `gh:<blob sha>`, loaded on demand through mediaUrl(). */
    function present(record, fileMap) {
      const sha = (name) => (fileMap.get(name) || {}).sha;
      const audios = Logic.audiosOf(record).filter(a => sha(a.file)).map(a => ({ id: a.id, mime: a.mime, size: a.size, name: a.name, url: 'gh:' + sha(a.file) }));
      return {
        ...record,
        images: (record.images || []).filter(im => sha(im.file)).map(im => ({ id: im.id, mime: im.mime, ...(im.step ? { step: im.step, anchor: im.anchor } : {}), url: 'gh:' + sha(im.file) })),
        audios,
        audio: audios[0] || null, // the first one, for screens that show a single recording
      };
    }

    async function list() {
      let recipes;
      try {
        const folders = await readFolders();
        const loaded = await pool([...folders], 6, async ([id, f]) => {
          if (!f.recordSha) return null;
          try { return present(await loadRecord(f.recordSha), f.files); }
          catch (e) { if (e instanceof GhError) throw e; return null; } // one damaged file does not hide the others
        });
        recipes = loaded.filter(Boolean).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
        await cache.put(listKey, recipes);
      } catch (e) {
        const cached = e instanceof GhError && e.code === 'network' ? await savedList() : null;
        if (!cached) throw e;
        return { role, recipes: cached, offline: true };
      }
      return { role, recipes };
    }

    // the first book also reads the list an earlier version saved under the plain name
    const savedList = async () => (await cache.get(listKey)) || (book === 'recipes' ? await cache.get('list') : null);

    // the saved list (what is shown offline) follows our own changes, not only the last full refresh
    async function remember(recipe) {
      const list = (await savedList()) || [];
      const i = list.findIndex(r => r.id === recipe.id);
      if (i >= 0) list[i] = recipe; else list.push(recipe);
      await cache.put(listKey, list);
      return recipe;
    }
    async function forget(id) {
      const list = await savedList();
      if (list) await cache.put(listKey, list.filter(r => r.id !== id));
    }

    /** One recipe straight from the branch head (used while waiting for the workflow, and before every change). */
    async function readOne(id) {
      const [entries, raw] = await Promise.all([
        getJson(`/contents/${dirPath(id)}?ref=${branch}&${fresh()}`),
        call(`/contents/${dirPath(id)}/recipe.json?ref=${branch}&${fresh()}`, { accept: RAW }),
      ]);
      let record;
      try { record = JSON.parse(await raw.text()); } catch (e) { throw new GhError(404, 'not_found', 'המתכון לא נמצא'); }
      const fileMap = new Map(entries.filter(e => e.type === 'file' && e.name !== 'recipe.json').map(e => [e.name, { sha: e.sha, size: e.size }]));
      return { record, fileMap, names: entries.filter(e => e.type === 'file').map(e => e.name) };
    }

    const notFound = (e) => (e instanceof GhError && e.status === 404 ? new GhError(404, 'not_found', 'המתכון לא נמצא') : e);
    async function readOneOrFail(id) { try { return await readOne(id); } catch (e) { throw notFound(e); } }

    async function mediaUrl(sha, mime) {
      if (urls.has(sha)) return urls.get(sha);
      let blob = await cache.get('blob:' + sha);
      if (!blob) {
        const buf = await (await call(`/git/blobs/${sha}`, { accept: RAW })).arrayBuffer();
        blob = new Blob([buf], { type: mime || 'application/octet-stream' });
        await cache.put('blob:' + sha, blob);
      }
      const url = makeUrl(blob);
      urls.set(sha, url);
      return url;
    }

    // ---------- writing: one commit per action ----------

    /** changes: [{ path, content: string | ArrayBuffer }] or [{ path, remove: true }]. Returns { sha, blobs: Map(path -> blob sha) }. */
    async function commit(message, changes) {
      const blobs = new Map();
      const entries = [];
      for (const c of changes) {
        if (c.remove) { entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null }); continue; }
        const json = typeof c.content === 'string' ? { content: c.content, encoding: 'utf-8' } : { content: toBase64(c.content), encoding: 'base64' };
        const { sha } = await getJson('/git/blobs', { method: 'POST', json });
        blobs.set(c.path, sha);
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha });
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        const head = await headSha();
        const parent = await getJson(`/git/commits/${head}`);
        const tree = await getJson('/git/trees', { method: 'POST', json: { base_tree: parent.tree.sha, tree: entries } });
        const made = await getJson('/git/commits', { method: 'POST', json: { message, tree: tree.sha, parents: [head] } });
        try {
          await getJson(`/git/refs/heads/${branch}`, { method: 'PATCH', json: { sha: made.sha, force: false } });
          return { sha: made.sha, blobs };
        } catch (e) {
          if (!(e instanceof GhError && e.status === 422)) throw e; // anything but "not a fast-forward": someone pushed meanwhile, redo on top
        }
      }
      throw new GhError(409, 'conflict', 'המאגר השתנה כמה פעמים בזמן השמירה. נסו שוב');
    }

    async function saveMedia(list, kind) {
      for (const f of list) {
        if (kind === 'image') {
          if (!/^image\//i.test(f.type || '')) throw new GhError(415, 'bad_photo', 'אחד הקבצים אינו תמונה');
          if (f.size > MAX_PHOTO) throw new GhError(413, 'too_big', 'אחת התמונות גדולה מדי (עד 15MB)');
        } else {
          if (f.size > MAX_AUDIO) throw new GhError(413, 'too_big', 'ההקלטה גדולה מדי (עד 25MB)');
          if (!(/^(audio|video)\//i.test(f.type || '') || AUDIO_NAME.test(f.name || ''))) throw new GhError(415, 'bad_audio', 'הקובץ אינו הקלטת אודיו');
        }
      }
      return Promise.all(list.map(async (f) => {
        const id = randomId(10);
        const mime = kind === 'image' ? (f.type || 'image/jpeg') : (/^(audio|video)\//i.test(f.type || '') ? f.type : 'audio/mp4');
        return { id, mime, size: f.size, name: String(f.name || '').slice(0, 120), file: `${id}.${Logic.mediaExt(mime, f.name)}`, bytes: await f.arrayBuffer() };
      }));
    }

    async function create(form) {
      if (!form || typeof form.getAll !== 'function') throw new GhError(415, 'bad_request', 'הבקשה צריכה להיות טופס עם קבצים');
      const audioFiles = files(form, 'audio');
      const pasted = String(form.get('text') || '').trim();
      const fields = Logic.normalizeRecipe({ title: form.get('title'), storyteller: form.get('storyteller') });
      if (!audioFiles.length && !pasted && !fields.title) throw new GhError(400, 'bad_request', 'צריך הקלטה, טקסט או לפחות שם למתכון');
      const photoFiles = files(form, 'photos');
      if (photoFiles.length > MAX_PHOTOS_PER_REQUEST) throw new GhError(413, 'too_many', `אפשר לשלוח עד ${MAX_PHOTOS_PER_REQUEST} תמונות בכל פעם`);
      if (audioFiles.length > MAX_AUDIOS_PER_RECIPE) throw new GhError(413, 'too_many', `אפשר עד ${MAX_AUDIOS_PER_RECIPE} הקלטות למתכון`);
      const photos = await saveMedia(photoFiles, 'image');
      const recs = await saveMedia(audioFiles, 'audio');
      const id = randomId(6);
      const record = Logic.newRecipe({
        id, fields, text: pasted,
        images: photos.map(p => ({ id: p.id, mime: p.mime, file: p.file })),
        audios: recs.map(a => ({ id: a.id, mime: a.mime, size: a.size, name: a.name, file: a.file })),
        nowIso: now().toISOString(),
      });
      const changes = [{ path: `${dirPath(id)}/recipe.json`, content: text(record) }];
      for (const m of [...photos, ...recs]) changes.push({ path: `${dirPath(id)}/${m.file}`, content: m.bytes });
      const done = await commit(`Add recipe ${id}`, changes);
      const fileMap = new Map(changes.slice(1).map(c => [c.path.split('/').pop(), { sha: done.blobs.get(c.path) }]));
      return remember(present(record, fileMap));
    }

    async function writeRecord(id, record, message, extra = []) {
      const done = await commit(message, [{ path: `${dirPath(id)}/recipe.json`, content: text(record) }, ...extra]);
      return done;
    }

    async function edit(id, body) {
      const { record, fileMap } = await readOneOrFail(id);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new GhError(400, 'bad_request', 'גוף הבקשה אינו אובייקט');
      if (body.status !== undefined && body.status !== 'draft' && body.status !== 'published') throw new GhError(400, 'bad_request', 'סטטוס לא מוכר');
      const nowIso = now().toISOString();
      const out = Logic.applyEdit(record, body, nowIso);
      if (out.problems) throw new GhError(422, 'incomplete', out.problems.join(', '), { problems: out.problems });
      const next = { ...out.recipe, updatedAt: nowIso };
      await writeRecord(id, next, `Edit recipe ${id}`);
      return remember(present(next, fileMap));
    }

    async function remove(id) {
      const { names } = await readOneOrFail(id);
      await commit(`Delete recipe ${id}`, names.map(n => ({ path: `${dirPath(id)}/${n}`, remove: true })));
      await forget(id);
      return { ok: true };
    }

    async function addPhotos(id, form) {
      const { record, fileMap } = await readOneOrFail(id);
      const list = form && typeof form.getAll === 'function' ? files(form, 'photos') : [];
      if (!list.length) throw new GhError(400, 'bad_request', 'לא נשלחו תמונות');
      if (list.length > MAX_PHOTOS_PER_REQUEST) throw new GhError(413, 'too_many', `אפשר לשלוח עד ${MAX_PHOTOS_PER_REQUEST} תמונות בכל פעם`);
      if ((record.images || []).length + list.length > MAX_PHOTOS_PER_RECIPE) throw new GhError(413, 'too_many', `אפשר עד ${MAX_PHOTOS_PER_RECIPE} תמונות למתכון`);
      const photos = await saveMedia(list, 'image');
      const next = { ...record, images: [...(record.images || []), ...photos.map(p => ({ id: p.id, mime: p.mime, file: p.file }))], updatedAt: now().toISOString() };
      const done = await writeRecord(id, next, `Add photos to recipe ${id}`, photos.map(p => ({ path: `${dirPath(id)}/${p.file}`, content: p.bytes })));
      const merged = new Map(fileMap);
      for (const p of photos) merged.set(p.file, { sha: done.blobs.get(`${dirPath(id)}/${p.file}`) });
      return remember(present(next, merged));
    }

    async function removePhoto(id, photoId) {
      const { record, fileMap } = await readOneOrFail(id);
      const im = (record.images || []).find(i => i.id === photoId);
      if (!im) throw new GhError(404, 'not_found', 'התמונה לא נמצאה');
      const next = { ...record, images: record.images.filter(i => i.id !== photoId), updatedAt: now().toISOString() };
      const extra = fileMap.has(im.file) ? [{ path: `${dirPath(id)}/${im.file}`, remove: true }] : [];
      await writeRecord(id, next, `Remove a photo from recipe ${id}`, extra);
      const merged = new Map(fileMap);
      merged.delete(im.file);
      return remember(present(next, merged));
    }

    /** Attaches recordings to an existing recipe (also one that is already extracted); the workflow does not touch them until a new transcription is asked for. */
    async function addAudio(id, form) {
      const { record, fileMap } = await readOneOrFail(id);
      const list = form && typeof form.getAll === 'function' ? files(form, 'audio') : [];
      if (!list.length) throw new GhError(400, 'bad_request', 'לא נשלחו הקלטות');
      const have = Logic.audiosOf(record);
      if (have.length + list.length > MAX_AUDIOS_PER_RECIPE) throw new GhError(413, 'too_many', `אפשר עד ${MAX_AUDIOS_PER_RECIPE} הקלטות למתכון`);
      const recs = await saveMedia(list, 'audio');
      const { audio, ...rest } = record;
      const next = { ...rest, audios: [...have, ...recs.map(a => ({ id: a.id, mime: a.mime, size: a.size, name: a.name, file: a.file }))], updatedAt: now().toISOString() };
      const done = await writeRecord(id, next, `Add recordings to recipe ${id}`, recs.map(a => ({ path: `${dirPath(id)}/${a.file}`, content: a.bytes })));
      const merged = new Map(fileMap);
      for (const a of recs) merged.set(a.file, { sha: done.blobs.get(`${dirPath(id)}/${a.file}`) });
      return remember(present(next, merged));
    }

    async function removeAudio(id, audioId) {
      const { record, fileMap } = await readOneOrFail(id);
      const have = Logic.audiosOf(record);
      const a = have.find(x => x.id === audioId);
      if (!a) throw new GhError(404, 'not_found', 'ההקלטה לא נמצאה');
      const { audio, ...rest } = record;
      const next = { ...rest, audios: have.filter(x => x.id !== audioId), updatedAt: now().toISOString() };
      const extra = fileMap.has(a.file) ? [{ path: `${dirPath(id)}/${a.file}`, remove: true }] : [];
      await writeRecord(id, next, `Remove a recording from recipe ${id}`, extra);
      const merged = new Map(fileMap);
      merged.delete(a.file);
      return remember(present(next, merged));
    }

    /** Puts a draft back in the workflow's queue: transcribe (and then extract) again, or only extract. */
    async function queue(id, kind, body) {
      const { record, fileMap } = await readOneOrFail(id);
      if (record.status !== 'draft') throw new GhError(409, 'not_draft', 'אפשר לעבד מחדש רק טיוטה');
      const edited = body && typeof body.transcript === 'string' ? Logic.normalizeRecipe({ transcript: body.transcript }, { partial: true }) : {}; // a transcript fixed by hand goes in the same commit
      const next = { ...record, ...edited, error: '', updatedAt: now().toISOString() };
      if (kind === 'transcribe') {
        if (!Logic.audiosOf(record).length) throw new GhError(409, 'no_audio', 'אין הקלטה במתכון הזה');
        next.stage = 'new';
      } else {
        if (!next.transcript) throw new GhError(409, 'no_transcript', 'אין עדיין תמלול');
        next.stage = 'transcribed';
      }
      await writeRecord(id, next, `Process recipe ${id} again`);
      return remember(present(next, fileMap));
    }

    /** Is there a book with this key in the repository? */
    async function bookInfo() {
      const { exists, folders } = await readBook();
      return { exists, dir: book, recipes: folders.size };
    }

    /** Starts a new book: its marker file. Never for the first book (recipes/), and never over one that is there. */
    async function createBook() {
      if (book === 'recipes') throw new GhError(400, 'bad_book', 'אי אפשר ליצור מחדש את הספר הראשון');
      if ((await readBook()).exists) return { exists: true, created: false, dir: book };
      await commit('Create a recipe book', [{ path: `${book}/book.json`, content: text({ app: 'recipe-book', version: 1, createdAt: now().toISOString() }) }]);
      return { exists: true, created: true, dir: book };
    }

    async function api(path, opts = {}) {
      const method = opts.method || 'GET';
      const [res, id, sub, subId] = String(path).split('?')[0].split('/').filter(Boolean).slice(1); // after /api
      if (res === 'ping' && method === 'GET') {
        await headSha();
        const out = { role, ai: { transcribe: true, extract: true, mock: false, github: true } };
        if (opts.probeWrite) { // can this key write? An (always empty, so harmless) blob is made: it needs Contents: write, and a read-only key is refused
          try { await getJson('/git/blobs', { method: 'POST', json: { content: '', encoding: 'utf-8' } }); out.canWrite = true; }
          catch (e) { if (e instanceof GhError && [401, 403, 404].includes(e.status)) out.canWrite = false; else throw e; }
        }
        return out;
      }
      if (res === 'book' && !id) {
        if (method === 'GET') return bookInfo();
        if (method === 'POST') return createBook();
      }
      if (res === 'recipes') {
        if (!id) {
          if (method === 'GET') return list();
          if (method === 'POST') return create(opts.body);
        } else if (!sub) {
          if (method === 'GET') { const { record, fileMap } = await readOneOrFail(id); return present(record, fileMap); }
          if (method === 'PUT') return edit(id, opts.json);
          if (method === 'DELETE') return remove(id);
        } else if ((sub === 'transcribe' || sub === 'extract') && method === 'POST') return queue(id, sub, opts.json);
        else if (sub === 'audio' && !subId && method === 'POST') return addAudio(id, opts.body);
        else if (sub === 'audio' && subId && method === 'DELETE') return removeAudio(id, subId);
        else if (sub === 'photos' && !subId && method === 'POST') return addPhotos(id, opts.body);
        else if (sub === 'photos' && subId && method === 'DELETE') return removePhoto(id, subId);
      }
      throw new GhError(404, 'not_found', 'לא נמצא');
    }

    api.mediaUrl = mediaUrl;
    api.cachedList = async () => {
      const recipes = await savedList();
      return recipes ? { role, recipes, offline: true } : null;
    };
    return api;
  }

  return { createGithubApi, GhError, memoryCache };
});
