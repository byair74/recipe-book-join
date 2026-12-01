/* Local mode: the server's job done on the phone, for when the app is not connected to a server (yet).
 * It answers the same calls as server/handler.mjs (same paths, same shapes, same rules from logic.js), but keeps
 * recipes, photos and recordings in IndexedDB, so the screens do not know the difference. There is no transcription
 * or extraction here: those need the server, and the app falls back to filling the recipe in by hand.
 * Works as window.RecipeLocal and as a CommonJS module (the tests give it an in-memory db). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.RecipeLocal = factory(root.RecipeLogic);
})(typeof self !== 'undefined' ? self : this, function (Logic) {
  'use strict';

  const MAX_AUDIOS_PER_RECIPE = 10;
  const MAX_AUDIO = 25 * 1024 * 1024;    // the same limits as the server, so a recipe made here can move there later
  const MAX_PHOTO = 15 * 1024 * 1024;
  const MAX_PHOTOS_PER_REQUEST = 12;
  const MAX_PHOTOS_PER_RECIPE = 30;
  const AUDIO_NAME = /\.(m4a|mp3|mp4|wav|ogg|oga|opus|webm|aac|amr|3gp|flac|mpga|mpeg)$/i;

  class LocalError extends Error {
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

  const files = (form, name) => form.getAll(name).filter(v => v && typeof v === 'object' && typeof v.arrayBuffer === 'function' && v.size > 0);

  // ---------- storage: IndexedDB in the app, a Map in the tests ----------
  // A db is { getAll(store), get(store, key), put(store, key, value), del(store, key) } over two stores:
  // 'recipes' (id -> record) and 'media' (id -> { blob, mime }).

  function memoryDb() {
    const stores = { recipes: new Map(), media: new Map() };
    return {
      stores,
      async getAll(s) { return [...stores[s].values()]; },
      async get(s, k) { return stores[s].get(k); },
      async put(s, k, v) { stores[s].set(k, v); },
      async del(s, k) { stores[s].delete(k); },
    };
  }

  function openIdb(name, stores) {
    const names = stores || ['recipes', 'media'];
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      const req = indexedDB.open(name || 'recipe-book-local', 1);
      req.onupgradeneeded = () => { for (const n of names) if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n); };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const d = req.result;
        const run = (store, mode, fn) => new Promise((res, rej) => {
          const tx = d.transaction(store, mode);
          const r = fn(tx.objectStore(store));
          tx.oncomplete = () => res(r ? r.result : undefined);
          tx.onerror = () => rej(tx.error);
          tx.onabort = () => rej(tx.error);
        });
        resolve({
          getAll: (s) => run(s, 'readonly', st => st.getAll()),
          get: (s, k) => run(s, 'readonly', st => st.get(k)),
          put: (s, k, v) => run(s, 'readwrite', st => st.put(v, k)),
          del: (s, k) => run(s, 'readwrite', st => st.delete(k)),
        });
      };
    });
  }

  // ---------- the API ----------

  /** @param opts { db, makeUrl(blob) -> url, revokeUrl(url), now, getAi() -> the phone's own AI client (app/ai.js createBrowserAi) or null } */
  function createLocalApi({ db, makeUrl, revokeUrl, now = () => new Date(), getAi = () => null }) {
    const urls = new Map(); // media id -> object URL, made once and reused so a list redraw does not leak

    async function urlFor(id) {
      if (urls.has(id)) return urls.get(id);
      const m = await db.get('media', id);
      const url = m ? makeUrl(m.blob) : '';
      if (url) urls.set(id, url);
      return url;
    }

    function forget(id) {
      const u = urls.get(id);
      if (u) { revokeUrl(u); urls.delete(id); }
    }

    async function present(r) {
      const audios = await Promise.all(Logic.audiosOf(r).map(async a => ({ id: a.id, mime: a.mime, size: a.size, name: a.name, url: await urlFor(a.id) })));
      return {
        ...r,
        images: await Promise.all((r.images || []).map(async im => ({ id: im.id, mime: im.mime, ...(im.step ? { step: im.step, anchor: im.anchor } : {}), url: await urlFor(im.id) }))),
        audios,
        audio: audios[0] || null, // the first one, for screens that show a single recording
      };
    }

    async function find(id) {
      const r = await db.get('recipes', id);
      if (!r) throw new LocalError(404, 'not_found', 'המתכון לא נמצא');
      return r;
    }

    async function removeMedia(ids) {
      for (const id of ids) { await db.del('media', id); forget(id); }
    }

    async function savePhotos(list) {
      if (list.length > MAX_PHOTOS_PER_REQUEST) throw new LocalError(413, 'too_many', `אפשר לשלוח עד ${MAX_PHOTOS_PER_REQUEST} תמונות בכל פעם`);
      for (const f of list) {
        if (!/^image\//i.test(f.type || '')) throw new LocalError(415, 'bad_photo', 'אחד הקבצים אינו תמונה');
        if (f.size > MAX_PHOTO) throw new LocalError(413, 'too_big', 'אחת התמונות גדולה מדי (עד 15MB)');
      }
      const saved = [];
      for (const f of list) {
        const id = randomId(10);
        await db.put('media', id, { blob: f, mime: f.type });
        saved.push({ id, mime: f.type });
      }
      return saved;
    }

    async function saveAudio(file) {
      const type = file.type || '';
      if (file.size > MAX_AUDIO) throw new LocalError(413, 'too_big', 'ההקלטה גדולה מדי (עד 25MB)');
      if (!(/^(audio|video)\//i.test(type) || AUDIO_NAME.test(file.name || ''))) throw new LocalError(415, 'bad_audio', 'הקובץ אינו הקלטת אודיו');
      const id = randomId(10);
      const mime = /^(audio|video)\//i.test(type) ? type : 'audio/mp4';
      await db.put('media', id, { blob: file, mime });
      return { id, mime, size: file.size, name: String(file.name || '').slice(0, 120) };
    }

    async function list() {
      const all = (await db.getAll('recipes')).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      return { role: 'admin', recipes: await Promise.all(all.map(present)) };
    }

    async function create(form) {
      if (!form || typeof form.getAll !== 'function') throw new LocalError(415, 'bad_request', 'הבקשה צריכה להיות טופס עם קבצים');
      const audioFiles = files(form, 'audio');
      const text = String(form.get('text') || '').trim();
      const fields = Logic.normalizeRecipe({ title: form.get('title'), storyteller: form.get('storyteller') });
      if (!audioFiles.length && !text && !fields.title) throw new LocalError(400, 'bad_request', 'צריך הקלטה, טקסט או לפחות שם למתכון');
      if (audioFiles.length > MAX_AUDIOS_PER_RECIPE) throw new LocalError(413, 'too_many', `אפשר עד ${MAX_AUDIOS_PER_RECIPE} הקלטות למתכון`);
      const photos = await savePhotos(files(form, 'photos'));
      const audios = [];
      try {
        for (const f of audioFiles) audios.push(await saveAudio(f));
      } catch (e) {
        await removeMedia([...photos, ...audios].map(m => m.id)); // nothing half-saved
        throw e;
      }
      let recipe = Logic.newRecipe({ id: randomId(6), fields, text, images: photos, audios, nowIso: now().toISOString() });
      if (text) recipe = Logic.structureText(recipe, text); // no AI here: split it by its headings and lines
      await db.put('recipes', recipe.id, recipe);
      return present(recipe);
    }

    async function edit(id, body) {
      const cur = await find(id);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new LocalError(400, 'bad_request', 'גוף הבקשה אינו אובייקט');
      if (body.status !== undefined && body.status !== 'draft' && body.status !== 'published') throw new LocalError(400, 'bad_request', 'סטטוס לא מוכר');
      const nowIso = now().toISOString();
      const out = Logic.applyEdit(cur, body, nowIso);
      if (out.problems) throw new LocalError(422, 'incomplete', out.problems.join(', '), { problems: out.problems });
      const next = { ...out.recipe, updatedAt: nowIso };
      await db.put('recipes', id, next);
      return present(next);
    }

    async function remove(id) {
      const r = await find(id);
      await db.del('recipes', id); // the record first: a leftover file is harmless, a record pointing at nothing is not
      await removeMedia([...(r.images || []).map(i => i.id), ...Logic.audiosOf(r).map(a => a.id)]);
      return { ok: true };
    }

    async function addPhotos(id, form) {
      const r = await find(id);
      const list = form && typeof form.getAll === 'function' ? files(form, 'photos') : [];
      if (!list.length) throw new LocalError(400, 'bad_request', 'לא נשלחו תמונות');
      if ((r.images || []).length + list.length > MAX_PHOTOS_PER_RECIPE) throw new LocalError(413, 'too_many', `אפשר עד ${MAX_PHOTOS_PER_RECIPE} תמונות למתכון`);
      const photos = await savePhotos(list);
      const next = { ...r, images: [...(r.images || []), ...photos], updatedAt: now().toISOString() };
      await db.put('recipes', id, next);
      return present(next);
    }

    async function removePhoto(id, photoId) {
      const r = await find(id);
      if (!(r.images || []).some(i => i.id === photoId)) throw new LocalError(404, 'not_found', 'התמונה לא נמצאה');
      const next = { ...r, images: r.images.filter(i => i.id !== photoId), updatedAt: now().toISOString() };
      await db.put('recipes', id, next);
      await removeMedia([photoId]);
      return present(next);
    }

    /** Attaches recordings to an existing recipe (also one that is already extracted); nothing is processed. */
    async function addAudio(id, form) {
      const r = await find(id);
      const list = form && typeof form.getAll === 'function' ? files(form, 'audio') : [];
      if (!list.length) throw new LocalError(400, 'bad_request', 'לא נשלחו הקלטות');
      const have = Logic.audiosOf(r);
      if (have.length + list.length > MAX_AUDIOS_PER_RECIPE) throw new LocalError(413, 'too_many', `אפשר עד ${MAX_AUDIOS_PER_RECIPE} הקלטות למתכון`);
      const saved = [];
      try { for (const f of list) saved.push(await saveAudio(f)); }
      catch (e) { await removeMedia(saved.map(a => a.id)); throw e; }
      const { audio, ...rest } = r;
      const next = { ...rest, audios: [...have, ...saved], updatedAt: now().toISOString() };
      await db.put('recipes', id, next);
      return present(next);
    }

    async function removeAudio(id, audioId) {
      const r = await find(id);
      const have = Logic.audiosOf(r);
      if (!have.some(a => a.id === audioId)) throw new LocalError(404, 'not_found', 'ההקלטה לא נמצאה');
      const { audio, ...rest } = r;
      const next = { ...rest, audios: have.filter(a => a.id !== audioId), updatedAt: now().toISOString() };
      await db.put('recipes', id, next);
      await removeMedia([audioId]);
      return present(next);
    }

    // The phone's own processing (keys in Settings): the same two steps the workflow does, with the same rules for what it may overwrite.
    // A failure is written into the recipe (`error`) and the recipe is returned, so the screen shows why, like for the workflow.
    async function runJob(record, ai) {
      const result = { from: { stage: record.stage, transcript: record.transcript, sig: Logic.fieldsSignature(record) } };
      try {
        let transcript = record.transcript;
        if (record.stage === 'new') {
          if (!ai.available.transcribe) throw Object.assign(new Error('לתמלול הקלטות צריך מפתח Gemini. אפשר להוסיף אותו בהגדרות'), { code: 'ai_not_configured' });
          const audios = Logic.audiosOf(record), parts = [];
          for (let i = 0; i < audios.length; i++) {
            const m = await db.get('media', audios[i].id);
            if (!m) throw Object.assign(new Error('ההקלטה לא נמצאה במכשיר'), { code: 'missing_media' });
            try { parts.push(await ai.transcribe({ blob: m.blob, contentType: audios[i].mime, name: audios[i].name })); }
            catch (e) { if (audios.length > 1 && e && e.code) e.message = `הקלטה ${i + 1} מתוך ${audios.length}: ${e.message}`; throw e; }
          }
          transcript = Logic.joinTranscripts(parts);
          result.transcript = transcript;
        }
        if (!ai.available.extract) throw Object.assign(new Error('לחילוץ המתכון צריך מפתח Gemini. אפשר להוסיף אותו בהגדרות'), { code: 'ai_not_configured' });
        result.extracted = await ai.extract(transcript, { title: record.title, storyteller: record.storyteller });
      } catch (e) {
        result.error = e && e.code && e.message ? e.message : 'העיבוד נכשל';
      }
      return result;
    }

    /** `transcribe`: transcribe every recording, then extract. `extract`: only extract (from the transcript, which may come hand-fixed in `body`). */
    async function process(id, kind, body) {
      const ai = getAi();
      if (!ai || !(ai.available.transcribe || ai.available.extract)) throw new LocalError(503, 'ai_not_configured', 'תמלול וחילוץ אוטומטיים צריכים מפתח Gemini בהגדרות, או חיבור לריפו');
      const r = await find(id);
      if (r.status !== 'draft') throw new LocalError(409, 'not_draft', 'אפשר לעבד מחדש רק טיוטה');
      const edited = body && typeof body.transcript === 'string' ? Logic.normalizeRecipe({ transcript: body.transcript }, { partial: true }) : {};
      const cur = { ...r, ...edited, error: '' };
      if (kind === 'transcribe') {
        if (!Logic.audiosOf(cur).length) throw new LocalError(409, 'no_audio', 'אין הקלטה במתכון הזה');
        cur.stage = 'new';
      } else {
        if (!cur.transcript) throw new LocalError(409, 'no_transcript', 'אין עדיין תמלול');
        cur.stage = 'transcribed';
      }
      const nowIso = now().toISOString();
      const result = await runJob(cur, ai);
      const next = Logic.applyAiResult(cur, result, nowIso) || { ...cur, error: result.error || 'העיבוד לא הוחל', updatedAt: nowIso };
      await db.put('recipes', id, next);
      return present(next);
    }

    return async function api(path, opts = {}) {
      const method = opts.method || 'GET';
      const [res, id, sub, subId] = String(path).split('?')[0].split('/').filter(Boolean).slice(1); // after /api
      if (res === 'ping' && method === 'GET') { const ai = getAi(); return { role: 'admin', ai: { transcribe: !!(ai && ai.available.transcribe), extract: !!(ai && ai.available.extract), mock: false, local: true } }; }
      if (res === 'recipes') {
        if (!id) {
          if (method === 'GET') return list();
          if (method === 'POST') return create(opts.body);
        } else if (!sub) {
          if (method === 'PUT') return edit(id, opts.json);
          if (method === 'DELETE') return remove(id);
          if (method === 'GET') return present(await find(id));
        } else if ((sub === 'transcribe' || sub === 'extract') && method === 'POST') return process(id, sub, opts.json);
        else if (sub === 'audio' && !subId && method === 'POST') return addAudio(id, opts.body);
        else if (sub === 'audio' && subId && method === 'DELETE') return removeAudio(id, subId);
        else if (sub === 'photos' && !subId && method === 'POST') return addPhotos(id, opts.body);
        else if (sub === 'photos' && subId && method === 'DELETE') return removePhoto(id, subId);
      }
      throw new LocalError(404, 'not_found', 'לא נמצא');
    };
  }

  /** Puts the sample recipe that ships with the app (app/sample/) into the local book: the recipe, then its pictures.
   *  The record and the picture ids are fixed, so running it twice leaves one copy. Throws when the files cannot be read
   *  (for instance index.html opened from disk), so the caller can try again another time. */
  async function seedSample({ db, fetchImpl, base = 'sample/', now = () => new Date() }) {
    const get = fetchImpl || ((...a) => fetch(...a));
    const load = async (name) => { const res = await get(base + name); if (!res.ok) throw new Error('missing ' + name); return res; };
    const rec = await (await load('recipe.json')).json();
    const images = [];
    for (const im of rec.images || []) {
      await db.put('media', im.id, { blob: await (await load(im.file)).blob(), mime: im.mime });
      images.push({ id: im.id, mime: im.mime });
    }
    const stamp = now().toISOString();
    await db.put('recipes', rec.id, { id: rec.id, status: 'published', stage: 'extracted', error: '', ...Logic.normalizeRecipe(rec), images, audios: [], createdAt: stamp, updatedAt: stamp, publishedAt: stamp });
  }

  return { createLocalApi, openIdb, memoryDb, seedSample, LocalError };
});
