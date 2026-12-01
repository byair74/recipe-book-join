/* A picture the person copied, added to a recipe: the address of a picture on the clipboard, or the picture itself.
 *  - imageUrlFromText: is the clipboard text one address that is a picture? (strict on its own, lenient when the person asks)
 *  - download: the picture's bytes from an address, directly and, when the host does not let a browser read it, through a
 *    public resizing proxy (wsrv.nl) that does.
 *  - sniffImageType: the picture type from the first bytes of a file the phone served without one.
 * (Searching the web for a picture of the dish, Wikimedia, Openverse and Pixabay, was removed at the owner's request.)
 * Works as window.RecipeWebImage and as a CommonJS module. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecipeWebImage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // If a browser cannot read a picture directly (no CORS headers), a public resizing proxy that does send them is the
  // fallback for downloading it. Only the address of the picture goes there.
  const PROXY = 'https://wsrv.nl/';
  const MAX_BYTES = 15 * 1024 * 1024; // the app's limit for one photo

  /** The picture's bytes as a Blob: tried directly, then through the resizing proxy. Throws if neither works. */
  async function download(candidate, { fetchImpl } = {}) {
    const f = fetchImpl || ((...a) => fetch(...a));
    const src = candidate.src || candidate.url;
    const tries = [src, `${PROXY}?${new URLSearchParams({ url: src, w: '1600', we: '', output: 'jpg', q: '85' })}`];
    for (const u of tries) {
      try {
        const res = await f(u);
        if (!res.ok) continue;
        const blob = await res.blob();
        if (blob && blob.size > 0 && blob.size <= MAX_BYTES && /^image\/(?:jpeg|png|webp)/.test(blob.type)) return blob;
      } catch (e) { /* blocked by CORS or offline: try the next way */ }
    }
    throw new Error('download failed');
  }

  // Addresses that are pictures without saying so in the name (CDNs behind "copy image address")
  const IMAGE_HOSTS = /(?:^|\.)(?:upload\.wikimedia\.org|images\.unsplash\.com|images\.pexels\.com|pixabay\.com|i\.imgur\.com|i\.pinimg\.com|gstatic\.com|googleusercontent\.com|fbcdn\.net|cdninstagram\.com|wp\.com|cloudinary\.com|staticflickr\.com)$/i;
  const IMAGE_EXT = /\.(?:jpe?g|png|webp|gif|avif|bmp)$/i;

  /** The address of a picture, from what is on the clipboard, or null. The clipboard can hold anything (a password-reset
   *  link, a one-time invitation), and fetching an address can act on it, so on its own (`strict`, the default) only a single
   *  address that looks like a picture is accepted: a picture file name, or a known image host. When the person asks for the
   *  paste (`strict: false`) any single http(s) address is accepted and the download decides whether it is a picture. */
  function imageUrlFromText(text, { strict = true } = {}) {
    const t = String(text == null ? '' : text).trim();
    if (!t || t.length > 2000 || /\s/.test(t)) return null;
    let u;
    try { u = new URL(t); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!strict) return u.href;
    return IMAGE_EXT.test(u.pathname) || IMAGE_HOSTS.test(u.hostname) ? u.href : null;
  }

  /** The picture type from the first bytes of a file (a served clipboard file may come without a type), or null. */
  function sniffImageType(bytes) {
    const b = bytes || [];
    const at = (...v) => v.every((x, i) => b[i] === x);
    if (at(0xFF, 0xD8, 0xFF)) return 'image/jpeg';
    if (at(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A)) return 'image/png';
    if (at(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
    if (at(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
    return null;
  }

  return { download, imageUrlFromText, sniffImageType };
});
