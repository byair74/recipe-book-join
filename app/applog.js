/* A small event log for finding out what went wrong on a phone: what the app did (a recipe split, an AI call, a picture search),
 * and every error, with the app's version. It is kept on the device (localStorage), and Settings has a button that puts the whole
 * text on the clipboard to paste into a chat. Keys and tokens never go in: everything written passes `redact`.
 * Pure but for the storage it is given. Works as window.RecipeLog and as a CommonJS module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecipeLog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STORE_KEY = 'recipe-book.log.v1';
  const MAX_ENTRIES = 200;
  const MAX_STORED_CHARS = 120000;  // what is kept in localStorage
  const MAX_COPY_CHARS = 60000;     // what the copy button puts on the clipboard (the newest part)
  const MAX_DETAIL_CHARS = 5000;    // one entry's details

  // Things that must never be written down: Google API keys, GitHub tokens, "Bearer ...", key-looking parameters and invitation codes
  // (an invitation can hold a token, encoded, which the other patterns cannot see).
  const SECRETS = [
    [/recipe-book:(?:\/\/join\?code=)?[A-Za-z0-9_-]{12,}/g, 'recipe-book:[הזמנה]'],
    [/AIza[0-9A-Za-z_-]{20,}/g, '[מפתח]'],
    [/github_pat_[0-9A-Za-z_]{20,}/g, '[טוקן]'],
    [/\bgh[pousr]_[0-9A-Za-z]{20,}/g, '[טוקן]'],
    [/\bsk-[0-9A-Za-z_-]{16,}/g, '[מפתח]'],
    [/(Bearer\s+)[^\s"']+/gi, '$1[מפתח]'],
    [/([?&](?:key|token|api_key|apikey)=)[^&\s"']+/gi, '$1[מפתח]'],
  ];
  const redact = (s) => SECRETS.reduce((t, [re, to]) => t.replace(re, to), String(s == null ? '' : s));

  /** What to write for `data`: a string as is, anything else as compact JSON; secrets removed, the length capped. */
  function describe(data, max = MAX_DETAIL_CHARS) {
    if (data == null || data === '') return '';
    let t;
    if (typeof data === 'string') t = data;
    else { try { t = JSON.stringify(data); } catch (e) { t = String(data); } }
    t = redact(t);
    return t.length > max ? `${t.slice(0, max)}… (+${t.length - max})` : t;
  }

  const pad = (n) => String(n).padStart(2, '0');
  const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  /**
   * @param opts { storage: { getItem, setItem } | null, now: () => Date, max }
   */
  function createLog({ storage = null, now = () => new Date(), max = MAX_ENTRIES } = {}) {
    let entries = [];
    try { const raw = storage && storage.getItem(STORE_KEY); const a = raw && JSON.parse(raw); if (Array.isArray(a)) entries = a.slice(-max); } catch (e) { /* no storage, or damaged: start empty */ }

    function save() {
      if (!storage) return;
      let list = entries;
      let text = JSON.stringify(list);
      while (text.length > MAX_STORED_CHARS && list.length > 10) { list = list.slice(Math.ceil(list.length / 4)); text = JSON.stringify(list); }
      try { storage.setItem(STORE_KEY, text); } catch (e) { /* full or blocked: the log stays in memory */ }
    }

    /** kind: 'info' | 'warn' | 'error'. `what` names the area ("ai", "images", "api", "text"...). */
    function add(kind, what, message, data) {
      const d = now();
      const e = { t: d.getTime(), k: kind === 'error' || kind === 'warn' ? kind : 'info', w: String(what || ''), m: redact(message).slice(0, 400), d: describe(data) };
      const last = entries[entries.length - 1];
      if (last && last.k === e.k && last.w === e.w && last.m === e.m && last.d === e.d) { last.c = (last.c || 1) + 1; last.t = e.t; save(); return; } // the same thing again (a poll failing offline): counted, not repeated
      entries.push(e);
      if (entries.length > max) entries = entries.slice(-max);
      save();
    }

    const line = (e) => {
      const d = new Date(e.t);
      return `${clock(d)} ${e.k === 'error' ? 'ERR ' : e.k === 'warn' ? 'WARN' : 'info'} ${e.w}${e.m ? ' ' + e.m : ''}${e.c > 1 ? ` (×${e.c})` : ''}${e.d ? '\n    ' + e.d : ''}`;
    };

    /** The whole log as text: `header` (lines about the app and the device), then the events, oldest first, the newest kept when long. */
    function text(header = []) {
      const head = ['== ספר המתכונים · יומן אבחון ==', ...header.map(redact), `אירועים: ${entries.length}`, '---'];
      let lastDay = '';
      const body = [];
      for (const e of entries) {
        const dd = day(new Date(e.t));
        if (dd !== lastDay) { body.push(`[${dd}]`); lastDay = dd; }
        body.push(line(e));
      }
      let out = body.join('\n');
      if (out.length > MAX_COPY_CHARS) out = `(…הקטע הישן קוצר)\n${out.slice(out.length - MAX_COPY_CHARS)}`;
      return `${head.join('\n')}\n${out}`;
    }

    return {
      add,
      info: (w, m, d) => add('info', w, m, d),
      warn: (w, m, d) => add('warn', w, m, d),
      error: (w, m, d) => add('error', w, m, d),
      entries: () => entries.slice(),
      count: () => entries.length,
      clear() { entries = []; save(); },
      text,
    };
  }

  return { createLog, redact, describe, STORE_KEY, MAX_ENTRIES };
});
