/* Books, keys and invitations: which book of the repository a phone uses, and the text one phone gives another to join it.
 *
 * A repository can hold several books. A book is a folder: `data/<key>/` (one folder per recipe inside it, like the old `recipes/`),
 * found by its KEY, a random 24-character id shown in groups of four ("k7m2-9qxp-4dfa-w3hc-x8ne-2tvr"). The book that was made before
 * keys existed stays in `recipes/` and its key is the word "recipes". A key is only a name: the token is what gives access to the
 * repository, so anyone with a token can read every book in it (people who must not see each other's recipes need separate repositories).
 *
 * An invitation is the text "recipe-book:" + url-safe base64 of {v:1, r: repo, k?: key, b?: branch, t?: token} (no key = "a book of
 * your own in this repo"). It travels as the bare code, inside a link to the invitation page (after '#', which a browser never sends to
 * a server) or as the app's own link recipe-book://join?code=...
 *
 * Pure (no DOM, no storage, no network). Works as window.RecipeInvite and as a CommonJS module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.RecipeInvite = factory(root.RecipeLogic);
})(typeof self !== 'undefined' ? self : this, function (Logic) {
  'use strict';

  const SCHEME = 'recipe-book';                 // the app's link type: recipe-book://join?code=...
  const CODE_PREFIX = SCHEME + ':';
  const LEGACY_KEY = 'recipes';                 // the book that lives in recipes/
  const KEY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0, 1, i, l, o: they are mistaken for each other
  const KEY_LEN = 24;
  // What a phone uses for the invitation page until another is typed: a public repository that holds nothing but that page.
  const JOIN_URL = 'https://byair74.github.io/recipe-book-join/';

  // ---- keys ----
  function newKey(randomBytes) {
    const bytes = randomBytes ? randomBytes(KEY_LEN) : globalThis.crypto.getRandomValues(new Uint8Array(KEY_LEN));
    let key = '';
    for (const b of bytes) key += KEY_ALPHABET[b % KEY_ALPHABET.length];
    return key;
  }
  const isNewKey = (key) => /^[a-z2-9]{24}$/.test(String(key)) && [...key].every((c) => KEY_ALPHABET.includes(c));
  const formatKey = (key) => (isNewKey(key) ? key.match(/.{4}/g).join('-') : String(key));

  /** A key as typed (any case, with or without dashes or spaces): the key, or null. The word "recipes" is the old book's key. */
  function parseKey(text) {
    const t = String(text == null ? '' : text).trim().toLowerCase();
    if (t === LEGACY_KEY) return LEGACY_KEY;
    if (/^[a-z2-9]{4}([\s-]?[a-z2-9]{4}){5}$/.test(t)) {
      const key = t.replace(/[\s-]/g, '');
      return isNewKey(key) ? key : null;
    }
    return null;
  }

  /** The folder of a book in the repository: `recipes` for the old book (and for a connection that has no key), else `data/<key>`. */
  const bookDir = (key) => (!key || key === LEGACY_KEY ? 'recipes' : 'data/' + key);

  // ---- invitation codes ----
  const toUrlSafe = (b64) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromUrlSafe = (s) => { const t = s.replace(/-/g, '+').replace(/_/g, '/'); return t + '='.repeat((4 - (t.length % 4)) % 4); };

  function b64encode(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
  }

  // a branch name goes into API paths: no '..', no empty parts, nothing but the usual characters
  const validBranch = (b) => typeof b === 'string' && /^[A-Za-z0-9][A-Za-z0-9._\-/]{0,99}$/.test(b) && !b.includes('..') && !b.includes('//') && !b.endsWith('/');

  /** What one phone gives another: the repository, the book's key (left out with `fresh`: an invitation to a book of one's own), the
   *  branch when it is not the default and, when the sender chooses, the token. `cfg` is { repo, key, branch }. */
  function makeCode(cfg, token, fresh) {
    const o = { v: 1, r: cfg.repo };
    if (!fresh) o.k = cfg.key || LEGACY_KEY;
    if (cfg.branch) o.b = cfg.branch;
    if (token) o.t = token;
    return CODE_PREFIX + toUrlSafe(b64encode(JSON.stringify(o)));
  }

  /** The code may sit inside a longer message, after '#' of an invitation link, or in the app's own link. Answers
   *  { repo, key, branch, token } (`key` is null for an invitation to a book of one's own, `token` '' when it carries none) or null. */
  function parseCode(text) {
    const m = new RegExp(SCHEME + '://join\\?code=([A-Za-z0-9_-]{8,})|' + SCHEME + ':([A-Za-z0-9_-]{8,})').exec(String(text == null ? '' : text));
    if (!m) return null;
    let o;
    try { o = JSON.parse(b64decode(fromUrlSafe(m[1] || m[2]))); } catch (e) { return null; }
    if (!o || o.v !== 1) return null;
    const repo = Logic.parseRepo(o.r);
    if (!repo) return null;
    let key = null;
    if (o.k != null) { key = parseKey(o.k); if (!key) return null; }
    let branch = '';
    if (o.b != null) { if (!validBranch(o.b)) return null; branch = o.b; }
    const token = typeof o.t === 'string' && /^[A-Za-z0-9_]{20,255}$/.test(o.t) ? o.t : '';
    return { repo, key, branch, token };
  }

  // ---- the invitation as a link ----
  /** The address of the invitation page as typed: https, no login in it, no query or '#'. '' means the default one. */
  function checkJoinUrl(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return { ok: true, value: JOIN_URL };
    let u;
    try { u = new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t); } catch (e) { return { ok: false, error: 'הכתובת לא תקינה' }; }
    if (u.protocol !== 'https:' || !u.hostname.includes('.') || u.username || u.password) return { ok: false, error: 'צריכה להיות כתובת https של דף' };
    const path = u.pathname.endsWith('/') || /\.[a-z]+$/i.test(u.pathname) ? u.pathname : u.pathname + '/';
    return { ok: true, value: 'https://' + u.host + path };
  }

  const inviteLink = (base, code) => String(base).replace(/#.*$/, '') + '#' + code;
  /** The app's own link, which the invitation page opens: the code without its prefix, so the link has no second colon. */
  const deepLink = (code) => SCHEME + '://join?code=' + String(code).replace(new RegExp('^' + SCHEME + ':'), '');

  return { SCHEME, CODE_PREFIX, LEGACY_KEY, KEY_ALPHABET, KEY_LEN, JOIN_URL, newKey, isNewKey, formatKey, parseKey, bookDir, makeCode, parseCode, validBranch, checkJoinUrl, inviteLink, deepLink, b64encode, b64decode };
});
