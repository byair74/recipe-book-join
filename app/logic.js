/* Pure recipe logic: no DOM, no storage, no network.
 * Works as window.RecipeLogic in the browser and as a CommonJS module, so the tests, the
 * server (which bundles it) and the app all run the same code. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RecipeLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Hebrew text normalisation and search ----------

  const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
  const HEBREW = /[א-ת]/;
  // One-letter prefixes (and, the, in, to, from, as, that) and the common plural/feminine endings,
  // written in the folded form (final mem is plain mem), so "ים" is "ימ".
  const PREFIXES = 'והבלמכש';
  const SUFFIXES = ['ימ', 'ות', 'ית', 'ה', 'ת'];

  /** Lower-case, no niqqud or quotes, final letters folded to their plain form, punctuation to spaces. */
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[֑-ׇ]/g, '')
      .replace(/["'`´‘’“”׳״]/g, '')
      .replace(/[ךםןףץ]/g, c => FINAL[c])
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  function tokens(s) {
    const n = norm(s);
    return n ? n.split(' ') : [];
  }

  function dropSuffix(t) {
    for (const suf of SUFFIXES) {
      if (t.length - suf.length >= 2 && t.endsWith(suf)) return t.slice(0, -suf.length);
    }
    return t;
  }

  function dropPrefix(t) {
    return t.length >= 4 && PREFIXES.includes(t[0]) ? t.slice(1) : t;
  }

  /** The forms a word may be searched under: as written, without a plural ending, without a one-letter prefix, both.
   *  A prefix letter can also be part of the root (בצל), so no single stem is trusted: any shared form counts. */
  function variants(t) {
    if (!HEBREW.test(t)) return [t];
    const out = new Set([t]);
    const a = dropSuffix(t), b = dropPrefix(t), c = dropPrefix(a);
    for (const v of [a, b, c]) if (v.length >= 2) out.add(v);
    return [...out];
  }

  /** Does the search word q (already normalised) match the text word t? Also matches while q is still being typed. */
  function tokenMatches(q, t) {
    if (t === q) return true;
    if (q.length >= 2 && t.startsWith(q)) return true;
    const tv = variants(t);
    return variants(q).some(v => tv.includes(v));
  }

  /** Where the search words occur in `text`: [start, end) offsets of every word that matches one of them, with the same
   *  Hebrew-aware matching as the list search (plural endings, one-letter prefixes, final letters, niqqud, a word still being typed).
   *  Used to highlight the matches inside a recipe. */
  function matchRanges(text, query) {
    const qs = tokens(query);
    const s = String(text == null ? '' : text);
    const out = [];
    if (!qs.length) return out;
    const word = /[\p{L}\p{N}\p{M}]+(?:['"׳״’][\p{L}\p{N}\p{M}]+)*/gu; // a word; a geresh or gershayim stays inside it
    let m;
    while ((m = word.exec(s))) {
      const w = norm(m[0]);
      if (w && qs.some(q => tokenMatches(q, w))) out.push([m.index, m.index + m[0].length]);
    }
    return out;
  }

  const FIELD_WEIGHTS = { title: 10, tags: 6, ingredients: 4, storyteller: 3, steps: 2, notes: 1 };

  function fieldText(recipe) {
    const groups = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
    return {
      title: recipe.title,
      tags: (recipe.tags || []).join(' '),
      ingredients: groups.map(g => [g.title || '', ...(g.items || [])].join(' ')).join(' '),
      storyteller: recipe.storyteller,
      steps: (recipe.steps || []).join(' '),
      notes: (recipe.notes || []).join(' '),
    };
  }

  /** Recipes that contain every search word somewhere, best first (title beats tags beats ingredients...).
   *  With an empty query the list is returned as it came (the caller sorts). `tag` narrows to one tag. */
  function searchRecipes(recipes, query, opts) {
    const tag = opts && opts.tag;
    const list = tag ? recipes.filter(r => (r.tags || []).includes(tag)) : recipes.slice();
    const qs = tokens(query);
    if (!qs.length) return list;
    const whole = qs.join(' ');
    const scored = [];
    for (const r of list) {
      const text = fieldText(r);
      const toks = {};
      for (const f of Object.keys(text)) toks[f] = tokens(text[f]);
      let total = 0, ok = true;
      for (const q of qs) {
        let best = 0;
        for (const f of Object.keys(toks)) {
          if (FIELD_WEIGHTS[f] > best && toks[f].some(t => tokenMatches(q, t))) best = FIELD_WEIGHTS[f];
        }
        if (!best) { ok = false; break; }
        total += best;
      }
      if (!ok) continue;
      if (norm(r.title).includes(whole)) total += 5;
      scored.push({ r, total });
    }
    scored.sort((a, b) => b.total - a.total || String(a.r.title).localeCompare(String(b.r.title), 'he'));
    return scored.map(x => x.r);
  }

  function allTags(recipes) {
    const counts = new Map();
    for (const r of recipes) for (const t of r.tags || []) counts.set(t, (counts.get(t) || 0) + 1);
    return [...counts].map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'he'));
  }

  // ---------- suggestions while typing in the search box ----------
  // From the book itself: its tags, recipe titles, the ingredients it uses most, and who told the recipes. They complete the word being
  // typed (the last one); a title or tag matches only if the words before it fit too.

  const INGREDIENT_STOP = new Set('של עם בלי או גם לפי טעם מעט קצת חצי רבע שליש כוס כוסות כף כפות כפית כפיות גרם קילו ליטר יחידה יחידות חבילה קופסה פחית שן שיני לקישוט להגשה לציפוי לשומן אופציונלי מרוסק קצוץ קצוצה פרוס פרוסות טחון חתוך מגורד מומס רך רכה גדול גדולה קטן קטנה בינוני בינונית טרי טריה יבש יבשה בערך'.split(' ').map(norm));
  const wordRe = /[\p{L}\p{N}\p{M}]+(?:['"׳״’][\p{L}\p{N}\p{M}]+)*/gu;
  const wordsOf = (text) => String(text == null ? '' : text).match(wordRe) || [];

  /** How well the typed prefix `q` (normalised) matches the start of a word `w` (normalised): 3 at its start, 2 after a one-letter prefix, 0 not at all. */
  function prefixScore(q, w) {
    if (w.startsWith(q)) return 3;
    if (q.length >= 2 && w.length >= 4 && PREFIXES.includes(w[0]) && w.slice(1).startsWith(q)) return 2;
    return 0;
  }

  function suggestSearch(recipes, query, opts) {
    const limit = (opts && opts.limit) || 8;
    const qs = tokens(query);
    if (!qs.length || !(recipes || []).length) return [];
    const last = qs[qs.length - 1], head = qs.slice(0, -1);
    const rawWords = String(query).trim().split(/\s+/).filter(Boolean);
    const lead = rawWords.slice(0, -1).join(' ');
    const complete = (word) => (lead ? lead + ' ' : '') + word; // the query with the word being typed completed
    const out = [];
    const seen = new Set();
    const push = (type, text, score, extra) => {
      const k = type + ':' + norm(text);
      if (seen.has(k) || !text) return;
      seen.add(k);
      out.push({ type, text, score, ...extra });
    };

    // titles: every earlier word fits somewhere in the title, and the last one starts a word of it
    for (const r of recipes) {
      const ws = tokens(r.title);
      const best = Math.max(0, ...ws.map(w => prefixScore(last, w)));
      if (best && head.every(h => ws.some(w => tokenMatches(h, w)))) push('title', r.title, best + 0.5, { id: r.id });
    }
    // tags: the whole query is (the start of) a tag
    for (const { tag, count } of allTags(recipes)) {
      const tw = tokens(tag);
      if (tw.length >= qs.length && qs.every((q, i) => (i === qs.length - 1 ? prefixScore(q, tw[i]) : tw[i] === q))) {
        push('tag', tag, prefixScore(last, tw[qs.length - 1]) + 1 + Math.log(1 + count) / 4, { count });
      }
    }
    // who told it
    const tellers = new Map();
    for (const r of recipes) if (r.storyteller) tellers.set(r.storyteller.trim(), (tellers.get(r.storyteller.trim()) || 0) + 1);
    for (const [name, count] of tellers) {
      const nw = tokens(name);
      const best = Math.max(0, ...nw.map(w => prefixScore(last, w)));
      if (best) push('teller', complete(name), best + Math.log(1 + count) / 4, { count, label: name });
    }
    // ingredients, from two letters on: the words the recipes use for what goes in
    if (last.length >= 2) {
      const counts = new Map();
      for (const r of recipes) {
        const seenHere = new Set();
        for (const g of r.ingredients || []) {
          for (const item of [g.title || '', ...(g.items || [])]) {
            for (const w of wordsOf(String(item).replace(/\([^)]*\)/g, ' '))) {
              const n = norm(w);
              if (n.length < 3 || /^\d/.test(n) || INGREDIENT_STOP.has(n) || seenHere.has(n)) continue;
              seenHere.add(n);
              const c = counts.get(n) || { word: w, count: 0 };
              c.count++;
              counts.set(n, c);
            }
          }
        }
      }
      for (const [n, { word, count }] of counts) {
        const sc = prefixScore(last, n);
        if (sc) push('ingredient', complete(word), sc + Math.log(1 + count) / 4, { count, label: word });
      }
    }
    const order = { tag: 0, title: 1, ingredient: 2, teller: 3 }, cap = { tag: 3, title: 3, ingredient: 3, teller: 2 }, used = {};
    out.sort((a, b) => b.score - a.score || order[a.type] - order[b.type] || a.text.localeCompare(b.text, 'he'));
    const picked = out.filter(x => (used[x.type] = (used[x.type] || 0) + 1) <= cap[x.type]);
    return picked.slice(0, limit);
  }

  // ---------- suggestions for tags ----------
  // From what the recipe says (title, ingredients, steps, time, who told it) and from the tags the book already uses, so the
  // owner's own words come first. Only suggestions: the person taps the ones they want.

  // [tag, words, kind]: a "dish" tag needs the word in the title or two of its words in the recipe; an "ingredient" tag, one word
  const TAG_RULES = [
    ['קינוח', 'קינוח עוגה עוגת עוגות עוגיה עוגיות עוגיית מוס פאי טארט טורט גלידה פודינג בראוניז קרם סופגניה סופגניות מאפינס קראמבל פנקייק פנקייקים מלבי', 'dish'],
    ['מרק', 'מרק מרקים', 'dish'],
    ['סלט', 'סלט סלטים', 'dish'],
    ['לחם ומאפים', 'לחם חלה פיתה לחמניה לחמניות מחמצת בורקס מאפה מאפים פוקאצה בייגלה בייגל', 'dish'],
    ['פסטה', 'פסטה ספגטי פנה לזניה ניוקי', 'dish'],
    ['אורז', 'אורז ריזוטו', 'dish'],
    ['פשטידה', 'פשטידה פשטידת פשטידות קיש', 'dish'],
    ['תבשיל', 'תבשיל תבשילים קדירה', 'dish'],
    ['בשרי', 'בשר עוף חזה כרעיים שוקיים שניצל קבב קציצות בקר טלה הודו נקניק כבד אסאדו סטייק המבורגר כנפיים בשרים', 'ingredient'],
    ['חלבי', 'גבינה גבינת חלב שמנת חמאה יוגורט קוטג מוצרלה פרמזן לבנה ריקוטה', 'ingredient'],
    ['דגים', 'דג דגים סלמון טונה פורל דניס לברק אמנון בורי מושט', 'ingredient'],
    ['פסח', 'מצה מצות חרוסת קניידלך', 'ingredient'],
    ['חנוכה', 'סופגניה סופגניות לביבות סביבון', 'ingredient'],
    ['ראש השנה', 'רימון סימנים', 'ingredient'],
    ['פורים', 'המן הנס', 'ingredient'],
    ['שבועות', 'בלינצס', 'ingredient'],
    ['שבת', 'חמין צולנט קוגל', 'ingredient'],
  ].map(([tag, words, kind]) => [tag, words.split(/\s+/).map(norm).filter(Boolean), kind]);

  // words of a dish name that say what kind of dish it is, not what it is made of
  const DISH_WORDS = new Set('עוגת עוגה עוגות עוגיות עוגיית פשטידת פשטידה מרק סלט לחם תבשיל של עם בלי על קלה קל מהירה מהיר ביתי ביתית פשוטה פשוט טעימה סבתא סבא אמא אבא קילו גרם'.split(' ').map(norm));

  /** The word itself, with a one-letter prefix and/or a plural or feminine ending (but not just any word that begins alike). */
  function sameWord(word, tok) {
    for (const t of [tok, tok.length >= 4 && PREFIXES.includes(tok[0]) ? tok.slice(1) : null]) {
      if (!t) continue;
      if (t === word) return true;
      if (t.length > word.length && t.startsWith(word) && ['ימ', 'ות', 'ה', 'ת', 'ית'].includes(t.slice(word.length))) return true;
    }
    return false;
  }

  function minutesOf(time) {
    const t = String(time || '');
    if (/חצי\s+שעה/.test(t)) return 30;
    const m = /(\d+(?:[.,]\d+)?)\s*(דקות|דק|שעות|שעה)/.exec(t);
    if (!m) return null;
    const n = parseFloat(m[1].replace(',', '.'));
    return /^ש/.test(m[2]) ? n * 60 : n;
  }

  /** Tags worth offering for a recipe, best first, without the ones it already has. `bookTags` is the book's tags
   *  ([{ tag, count }] or strings): the owner's own words come first and are used as they spell them. */
  function suggestTags(recipe, bookTags, opts) {
    const limit = (opts && opts.limit) || 10;
    const have = new Set((recipe.tags || []).map(norm));
    const ing = (recipe.ingredients || []).map(g => [g.title || '', ...(g.items || [])].join(' ')).join(' ');
    const bodyToks = tokens([recipe.title, ing, (recipe.steps || []).join(' ')].join(' '));
    const ingToks = tokens(ing);
    const titleWords = String(recipe.title || '').split(/\s+/).map(w => w.replace(/[^\p{L}\p{N}'׳"״]/gu, '')).filter(Boolean);
    const titleToks = titleWords.map(norm);
    const hasWord = (word) => bodyToks.some(t => sameWord(word, t));
    const out = [];
    const add = (tag) => { const k = norm(tag); if (k && !have.has(k) && !out.some(o => norm(o) === k)) out.push(tag); };
    const book = (bookTags || []).map(b => (typeof b === 'string' ? { tag: b, count: 1 } : b));
    const own = (tag) => { const b = book.find(x => norm(x.tag) === norm(tag)); return b ? b.tag : tag; };

    // 1) tags the book already uses, when the recipe talks about them
    for (const b of book) {
      const words = tokens(b.tag);
      if (words.length && words.every(hasWord)) add(b.tag);
    }
    // 2) what the recipe is: kind of dish, holiday, dairy / meat / fish
    for (const [tag, words, kind] of TAG_RULES) {
      const inTitle = titleToks.some(t => words.some(w => sameWord(w, t)));
      const hits = words.filter(hasWord).length;
      if (inTitle || (kind === 'dish' ? hits >= 2 : hits >= 1)) add(own(tag));
    }
    // 3) what the dish name says it is made of, when the ingredients have it too ("עוגת תפוחים" + "3 תפוחים", "קוגל תפוחי אדמה")
    let named = 0;
    for (let i = 0; i < titleWords.length && named < 2; i++) {
      const w = titleToks[i];
      if (w.length < 3 || DISH_WORDS.has(w) || /^\d/.test(w)) continue;
      const next = titleToks[i + 1];
      if (next && next.length >= 3 && !DISH_WORDS.has(next) && ingToks.some((x, j) => x === w && ingToks[j + 1] === next)) { add(`${titleWords[i]} ${titleWords[i + 1]}`); named++; i++; continue; }
      if (ingToks.some(x => sameWord(w, x) || sameWord(x, w))) { add(titleWords[i].replace(/^ה(?=\S{3})/, '')); named++; }
    }
    // 4) quick, and who told it
    const mins = minutesOf(recipe.time);
    if (mins != null && mins <= 30) add('מהיר');
    if (recipe.storyteller) add(String(recipe.storyteller).trim());
    return out.slice(0, limit);
  }

  function sortRecipes(recipes, mode) {
    const list = recipes.slice();
    if (mode === 'title') return list.sort((a, b) => String(a.title).localeCompare(String(b.title), 'he'));
    return list.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  }

  // ---------- grouping the list by category ----------
  // Categories are the book's own tags, but a recipe sits under ONE heading so that the counts add up. Which tag: the one that says what
  // kind of dish it is (קינוח, מרק, סלט, עוגות...), else dairy / meat / fish or a holiday, else the tag most recipes use (a person's
  // name or "מהיר" is a tag too, so those come last); a recipe with no tags goes to a last group with an empty name.

  /** 0 = a kind of dish, 1 = dairy / meat / fish / a holiday, 2 = any other tag. Words are read as the tag suggestions read them. */
  function tagClass(tag) {
    const toks = tokens(tag);
    if (!toks.length) return 2;
    for (const [rank, kind] of [[0, 'dish'], [1, 'ingredient']]) {
      if (TAG_RULES.some(([name, words, k]) => k === kind && (norm(tag) === norm(name) || toks.every(t => words.some(w => sameWord(w, t)))))) return rank;
    }
    return 2;
  }

  /** [{ name, recipes, none }]: the recipes (their order kept) under the heading each belongs to; the group of recipes without a tag is last. */
  function groupByCategory(recipes) {
    const counts = new Map();
    for (const r of recipes) for (const k of new Set((r.tags || []).map(t => norm(String(t).trim())).filter(Boolean))) counts.set(k, (counts.get(k) || 0) + 1);
    const groups = new Map();
    const untagged = [];
    for (const r of recipes) {
      let best = null;
      for (const t of r.tags || []) {
        const name = String(t).trim();
        if (!name) continue;
        const cls = tagClass(name);
        const n = counts.get(norm(name));
        if (!best || cls < best.cls || (cls === best.cls && n > best.n)) best = { name, cls, n };
      }
      if (!best) { untagged.push(r); continue; }
      // "קינוח" and "קינוחים" (one word, a plural ending apart) are one heading, named as the book writes it more often
      const k0 = norm(best.name);
      const single = tokens(best.name).length === 1;
      let key = k0;
      if (!groups.has(k0) && single) for (const [k, g] of groups) if (g.single && (sameWord(k, k0) || sameWord(k0, k))) { key = k; break; }
      if (!groups.has(key)) groups.set(key, { name: best.name, cls: best.cls, n: best.n, single, recipes: [] });
      const g = groups.get(key);
      if (best.n > g.n) { g.name = best.name; g.n = best.n; }
      g.recipes.push(r);
    }
    const out = [...groups.values()].sort((a, b) => a.cls - b.cls || b.recipes.length - a.recipes.length || a.name.localeCompare(b.name, 'he'))
      .map(g => ({ name: g.name, recipes: g.recipes, none: false }));
    if (untagged.length) out.push({ name: '', recipes: untagged, none: true });
    return out;
  }

  // ---------- editing: lists <-> text boxes ----------

  const MARKER = /^\s*(?:\d+[.)]|[-•*·])\s+/;

  /** One entry per non-empty line; a leading "1." or "-" is dropped ("1.5 כוסות" is not a marker). */
  function textToLines(text) {
    return String(text == null ? '' : text).split(/\r?\n/)
      .map(l => l.replace(MARKER, '').trim())
      .filter(Boolean);
  }

  function linesToText(lines) {
    return (lines || []).join('\n');
  }

  /** Ingredient groups as a text box: a line ending in ":" starts a group ("לבצק:"), the other lines are ingredients. */
  function ingredientsToText(groups) {
    const out = [];
    for (const g of groups || []) {
      if (g.title) out.push(g.title + ':');
      for (const it of g.items || []) out.push(it);
    }
    return out.join('\n');
  }

  function textToIngredients(text) {
    const groups = [];
    let cur = null;
    for (const raw of String(text == null ? '' : text).split(/\r?\n/)) {
      const line = raw.replace(MARKER, '').trim();
      if (!line) continue;
      if (line.endsWith(':') && line.length > 1) {
        cur = { title: line.slice(0, -1).trim(), items: [] };
        groups.push(cur);
      } else {
        if (!cur) { cur = { title: null, items: [] }; groups.push(cur); }
        cur.items.push(line);
      }
    }
    return groups.filter(g => g.items.length);
  }

  function parseTags(text) {
    return String(text == null ? '' : text).split(/[,\n،]/).map(t => t.trim()).filter(Boolean);
  }

  // ---------- the recipe record ----------

  const LIMITS = {
    title: 120, storyteller: 80, servings: 40, time: 40,
    groups: 30, items: 200, itemLen: 200,
    steps: 100, stepLen: 1500, notes: 50, noteLen: 1500,
    tags: 20, tagLen: 30, transcript: 60000, warnings: 30, warnLen: 300,
  };

  function oneLine(v, max) {
    if (typeof v === 'number' && isFinite(v)) v = String(v);
    return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
  }

  function stringList(v, maxItems, maxLen) {
    if (typeof v === 'string') v = textToLines(v);
    if (!Array.isArray(v)) return [];
    return v.map(x => oneLine(x, maxLen)).filter(Boolean).slice(0, maxItems);
  }

  function cleanIngredients(v) {
    if (typeof v === 'string') return textToIngredients(v).slice(0, LIMITS.groups);
    if (!Array.isArray(v)) return [];
    const groups = [];
    let loose = null; // plain strings in the list (no group) go into one untitled group
    for (const g of v) {
      if (typeof g === 'string') {
        const t = oneLine(g, LIMITS.itemLen);
        if (!t) continue;
        if (!loose) { loose = { title: null, items: [] }; groups.push(loose); }
        loose.items.push(t);
      } else if (g && typeof g === 'object') {
        const items = stringList(g.items, LIMITS.items, LIMITS.itemLen);
        if (items.length) groups.push({ title: oneLine(g.title, 80) || null, items });
      }
    }
    return groups.slice(0, LIMITS.groups);
  }

  function cleanTags(v) {
    const list = typeof v === 'string' ? parseTags(v) : Array.isArray(v) ? v : [];
    const seen = new Set(), out = [];
    for (const t of list) {
      const tag = oneLine(t, LIMITS.tagLen);
      const key = norm(tag);
      if (tag && !seen.has(key)) { seen.add(key); out.push(tag); }
    }
    return out.slice(0, LIMITS.tags);
  }

  const FIELDS = {
    title: v => oneLine(v, LIMITS.title),
    storyteller: v => oneLine(v, LIMITS.storyteller),
    servings: v => oneLine(v, LIMITS.servings),
    time: v => oneLine(v, LIMITS.time),
    ingredients: cleanIngredients,
    steps: v => stringList(v, LIMITS.steps, LIMITS.stepLen),
    notes: v => stringList(v, LIMITS.notes, LIMITS.noteLen),
    tags: cleanTags,
    transcript: v => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, LIMITS.transcript) : ''),
    warnings: v => stringList(v, LIMITS.warnings, LIMITS.warnLen),
  };

  /** The editable content of a recipe, cleaned: strings trimmed and capped, lists limited, wrong types dropped.
   *  With { partial: true } only the keys present in `input` come back (for updates). The server runs everything
   *  it receives, including the model's output, through this. */
  function normalizeRecipe(input, opts) {
    const src = input && typeof input === 'object' ? input : {};
    const partial = !!(opts && opts.partial);
    const out = {};
    for (const key of Object.keys(FIELDS)) {
      if (partial && !(key in src)) continue;
      out[key] = FIELDS[key](src[key]);
    }
    return out;
  }

  /** Reasons (in Hebrew, for the screen) why a recipe should not be published yet. */
  function publishProblems(recipe) {
    const problems = [];
    if (!recipe.title) problems.push('חסר שם למתכון');
    const hasIngredients = (recipe.ingredients || []).some(g => g.items && g.items.length);
    if (!hasIngredients && !(recipe.steps || []).length) problems.push('אין מרכיבים ואין שלבי הכנה');
    return problems;
  }

  /** A new draft from the cleaned upload fields (`text` is pasted recipe text, which counts as the transcript). */
  function newRecipe({ id, fields, text, images, audios, audio, nowIso }) {
    return {
      id,
      status: 'draft',
      stage: text ? 'transcribed' : 'new',
      ...normalizeRecipe({ ...fields, transcript: text }),
      images,
      audios: audios || (audio ? [audio] : []),
      error: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  /** The recordings of a recipe, in order. Older records have one `audio`; newer ones have `audios`. */
  function audiosOf(recipe) {
    if (recipe && Array.isArray(recipe.audios) && recipe.audios.length) return recipe.audios;
    return recipe && recipe.audio ? [recipe.audio] : [];
  }

  /** One transcript from the transcripts of several recordings (told in several voice messages, in order). */
  const joinTranscripts = (parts) => parts.map(p => String(p || '').trim()).filter(Boolean).join('\n\n');

  const AI_FIELDS = ['title', 'storyteller', 'servings', 'time', 'ingredients', 'steps', 'notes', 'tags', 'warnings'];

  /** The recipe with an AI job's result applied, or null when the recipe is no longer what the job started from.
   *  `result`: { from: { stage, transcript, sig }, transcript?, extracted?, error? } (the workflow's and the phone's own processing both use it). */
  function applyAiResult(cur, result, nowIso) {
    if (cur.status !== 'draft' || cur.stage !== result.from.stage || cur.error) return null;
    if (result.from.stage === 'transcribed' && cur.transcript !== result.from.transcript) return null; // fixed by hand meanwhile
    const next = { ...cur, updatedAt: nowIso };
    if (result.transcript !== undefined) {
      next.transcript = result.transcript;
      next.stage = 'transcribed';
    }
    if (result.extracted) {
      if (fieldsSignature(cur) !== result.from.sig) {
        next.error = 'ערכת את המתכון בזמן העיבוד, ולכן החילוץ האוטומטי לא הוחל. אפשר ללחוץ ״חילוץ מחדש״';
      } else {
        for (const k of AI_FIELDS) next[k] = result.extracted[k];
        // what was typed at upload time wins over what the model heard
        next.title = cur.title || result.extracted.title;
        next.storyteller = cur.storyteller || result.extracted.storyteller;
        next.stage = 'extracted';
        next.error = '';
      }
    }
    if (result.error) next.error = result.error;
    return next;
  }

  /** The recipe after an edit: { recipe }, or { problems } when it is being published but is not complete yet.
   *  `body.status`, when present, must already be 'draft' or 'published'. Identity and media never come from `body`. */
  // A photo can belong to one step ("שלב 3: מערבבים את הבצק"): the image record has `step` (1-based) and `anchor`, the start of that
  // step's text. When the steps are edited the photo follows its text (a step inserted above does not shift it onto the wrong one);
  // a photo whose step is gone becomes a general photo.
  const ANCHOR_LEN = 24;
  const anchorOf = (text) => norm(text).slice(0, ANCHOR_LEN);

  function assignImageSteps(images, steps, map) {
    return (images || []).map((im) => {
      const out = { ...im };
      if (map && Object.prototype.hasOwnProperty.call(map, im.id)) { // placed by the person in this edit
        const v = Number(map[im.id]);
        if (Number.isInteger(v) && v >= 1 && v <= steps.length) { out.step = v; out.anchor = anchorOf(steps[v - 1]); }
        else { delete out.step; delete out.anchor; }
        return out;
      }
      if (im.step) { // follows its text if the steps changed
        let at = -1;
        if (im.anchor) for (let i = 0; i < steps.length; i++) if (anchorOf(steps[i]) === im.anchor && (at < 0 || Math.abs(i + 1 - im.step) < Math.abs(at + 1 - im.step))) at = i;
        if (at >= 0) out.step = at + 1;
        else if (im.step > steps.length) { delete out.step; delete out.anchor; }
        else out.anchor = anchorOf(steps[im.step - 1]); // the text was reworded in place: it stays on that number
      }
      return out;
    });
  }

  function applyEdit(cur, body, nowIso) {
    const merged = { ...cur, ...normalizeRecipe(body, { partial: true }) };
    if (cur.images && cur.images.length && ('steps' in body || (body.imageSteps && typeof body.imageSteps === 'object'))) {
      merged.images = assignImageSteps(cur.images, merged.steps || [], body.imageSteps && typeof body.imageSteps === 'object' ? body.imageSteps : null);
    }
    if (body.clearError === true) merged.error = ''; // the owner dismissed, or filled in by hand, what the automatic step reported (local mode only: connected, a recipe without an error is picked up by the workflow again)
    const wanted = body.status;
    if (wanted === 'published') {
      const problems = publishProblems(merged);
      if (problems.length) return { problems };
      if (cur.status !== 'published') merged.publishedAt = nowIso;
    }
    if (wanted) merged.status = wanted;
    return { recipe: merged };
  }

  // ---------- a written recipe -> fields, without AI: headings and the shape of the lines ----------
  // Used when the app is not connected (connected, the workflow's model does this far better). It reads what people
  // actually paste: a title line, "מצרכים"/"אופן ההכנה" headings (with or without colons, bullets, emoji or *marks*),
  // "לבצק:" group lines, numbered steps, "זמן:" and "מנות:" lines, a "טיפ:" line; with no headings it tells
  // ingredient lines (they start with a quantity) from instructions.

  const HEADINGS = {
    ingredients: /^(?:ה?מצרכים|ה?מרכיבים|ה?חומרים|ה?רכיבים|מה\s+(?:צריך|נדרש|דרוש)|רשימת\s+ה?(?:מצרכים|מרכיבים))$/,
    steps: /^(?:אופן\s+(?:ה?הכנה|ה?אפייה|ביצוע)|ה?הכנה|ה?הוראות(?:\s+ה?הכנה)?|דרך\s+ה?הכנה|שלבי\s+ה?הכנה|שלבים|ביצוע)$/,
    notes: /^(?:הערות|הערה|טיפים|טיפ|הסוד|סוד|סודות|עצות|עצה|דגשים|דגש|המלצות|המלצה|טריקים|טריק|שימו\s+לב|חשוב|חשוב\s+לדעת|הגשה|הצעות?\s+(?:ה)?הגשה|תוספות|הארות|tips?|notes?)$/i,
  };
  // "טיפים להצלחה:", "טיפים קטנים", "הערות וטיפים", "טיפ מהשף:", "סודות מהמטבח של סבתא:": a notes word and up to three more words.
  // With a colon any such line is a heading; without one only when the extra words are the usual ones, so that a step like
  // "הגשה חמה עם גלידה" is not taken for a heading.
  const NOTES_START = /^(?:ה?(?:טיפים|טיפ|הערות|הערה|סודות|סוד|עצות|עצה|דגשים|דגש|המלצות|המלצה|טריקים|טריק)|שימו\s+לב|חשוב(?:\s+לדעת)?|tips?|notes?)(?:\s+(\S+(?:\s+\S+){0,2}))?$/i;
  const NOTES_TAIL = /^(?:ו?(?:טיפים|טיפ|סודות|סוד|הערות|הערה|דגשים|המלצות|עצות)|ל?הצלחה|קטנים|קטנות|קטן|חשובים|חשובות|חשוב|נוספים|נוספות|שימושיים|כלליים|כלליות|מקצועיים|מהשף|מסבתא|לסיום|להגשה|לשימור|ושימור|לאחסון|למתכון)$/;
  function isNotesHeading(head, hadColon) {
    if (head.length > 34 || /\d/.test(head)) return false;
    const m = NOTES_START.exec(head);
    if (!m) return false;
    return !m[1] || hadColon || m[1].split(/\s+/).every(w => NOTES_TAIL.test(w));
  }
  const META_TIME = /^(?:זמן(?:\s+(?:ה?הכנה|ה?אפייה|ה?בישול|כולל|ה?מנוחה))?|משך(?:\s+ה?הכנה)?)\s*[:：\-–]\s*(.+)$/;
  const META_SERVINGS = /^(?:מספר\s+מנות|מנות|כמות(?:\s+מנות)?|תשואה)\s*[:：\-–]\s*(.+)$/;

  // ---------- ingredients found inside prose ----------
  // A recipe told as a paragraph ("שמים את הסלק בסיר עם מים... כדאי להוסיף מלח עבה טיפה שמן") has no ingredient list to split.
  // When there is none, the steps are searched for ingredients the app knows (a built-in list, longest phrase first), each with
  // the amount just before it and the describing word just after it ("טיפה שמן", "מלח עבה"). It is a guess, so the draft says so.
  const KNOWN_INGREDIENTS = new Set(('קמח|קמח מלא|קמח תופח|קמח שיפון|קמח כוסמין|סוכר|סוכר חום|סוכר וניל|אבקת סוכר|אבקת אפייה|סודה לשתייה|שמרים|מחמצת|מלח|מלח גס|מלח עבה|מלח ים|גרגרי מלח|פלפל|פלפל שחור|פלפל אדום|פלפל חריף|ביצה|ביצים|חלמון|חלמונים|חלבון|חלבונים|חלב|שמנת|שמנת מתוקה|שמנת חמוצה|חמאה|מרגרינה|שמן|שמן זית|שמן קנולה|שמן צמחי|שמן שומשום|מים|שוקולד|שוקולד מריר|קקאו|אבקת קקאו|וניל|תמצית וניל|קינמון|אגוזים|אגוזי מלך|אגוזי לוז|שקדים|פיסטוקים|בוטנים|צימוקים|תמרים|דבש|סילאן|ריבה|גבינה|גבינה לבנה|גבינה צהובה|גבינת שמנת|קוטג|יוגורט|לבנה|לימון|מיץ לימון|קליפת לימון|תפוז|מיץ תפוזים|תפוח|תפוחים|תפוחי עץ|תפוחי אדמה|תפוח אדמה|בטטה|בננה|תותים|סלק|גזר|בצל|בצל ירוק|בצל סגול|שום|שן שום|שיני שום|עגבניה|עגבנייה|עגבניות|רסק עגבניות|מלפפון|מלפפונים|חציל|חצילים|קישוא|קישואים|דלעת|פטריות|תרד|כרוב|כרובית|ברוקולי|תירס|חומוס|טחינה|עדשים|שעועית|אפונה|אורז|פסטה|קוסקוס|בורגול|קינואה|עוף|חזה עוף|שוקיים|בשר|בשר טחון|דג|דגים|סלמון|טונה|פטרוזיליה|כוסברה|שמיר|נענע|בזיליקום|תימין|רוזמרין|אורגנו|פפריקה|כורכום|כמון|זעתר|קורנפלור|פירורי לחם|ציר|ציר עוף|ציר ירקות|יין|יין לבן|יין אדום|חומץ|חומץ בלסמי|חומץ תפוחים|רוטב סויה|מיונז|חרדל|קטשופ|עלי דפנה|שומשום|פרג|קוקוס|אבוקדו|לחם|פירורי לחם|פתיתים|ג׳ינג׳ר|ג\'ינג\'ר|זנגביל|סומאק|פטה|פרמזן|צנונית|סלרי|כרישה|חסה|אנשובי|טונה|זיתים|עגבניות שרי|קמח תירס|עמילן|ג׳לטין|גלידה|פודינג').split('|').map(w => norm(w)));
  const INGREDIENT_ADJ = new Set('עבה עבים גס גסה דק דקה אנגלי אנגלית קצוץ קצוצה קצוצים טרי טרייה טריים יבש יבשה יבשים מלא מלאה לבן לבנה שחור שחורה אדום אדומה ירוק ירוקה חם חמה קר קרה פושר פושרים מומס מומסת רך רכה טחון טחונה מגורד מגורדת חצוי קלוי קלויה קלויים מיובש מתוק מתוקה חמוץ חמוצה חריף חריפה גדול גדולה קטן קטנה'.split(' ').map(w => norm(w)));
  const AMOUNT_UNIT = new Set('כוס כוסות כף כפות כפית כפיות גרם קילו ליטר מל חבילה חבילות קופסה קופסאות יחידה יחידות שן שיני חופן צרור קורטוב טיפה קצת מעט הרבה פרוסה פרוסות'.split(' ').map(w => norm(w)));
  const AMOUNT_NUMBER = new Set('חצי רבע שליש שתי שני שניים שתיים שלוש שלושה ארבע ארבעה חמש חמישה שש שישה שבע שבעה שמונה תשע תשעה עשר עשרה אחד אחת'.split(' ').map(w => norm(w)));
  const CONJ_OR_PREFIX = 'והבלמכש';

  /** Ingredient mentions in the given lines, in the order they appear, as short lines ("טיפה שמן", "מלח עבה", "סלק"). */
  function inferIngredients(lines) {
    const found = []; // { head, text, qty }
    const strip = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}"'׳]+$/gu, '');
    const isAmount = (w) => /^[\d½¼¾⅓⅔][\d.,/½¼¾⅓⅔]*$/.test(w) || AMOUNT_NUMBER.has(norm(w)) || AMOUNT_UNIT.has(norm(w));
    const withoutVav = (w) => (w.length > 2 && w[0] === 'ו' ? w.slice(1) : w);
    for (const line of lines) {
      const words = String(line).split(/\s+/).map(strip).filter(Boolean);
      for (let i = 0; i < words.length;) {
        let hit = null;
        for (let len = Math.min(3, words.length - i); len >= 1 && !hit; len--) {
          const first = words[i], rest = words.slice(i + 1, i + len);
          for (const f of [first, first.slice(1), first.slice(2)]) { // as written, or without a one-letter / two-letter prefix (ה, ו, ב, ל, מ, כ, ש)
            if (f === first.slice(1) && !(first.length >= 4 && CONJ_OR_PREFIX.includes(first[0]))) continue;
            if (f === first.slice(2) && !(first.length >= 5 && CONJ_OR_PREFIX.includes(first[0]) && CONJ_OR_PREFIX.includes(first[1]))) continue;
            if (f !== first && norm(first) === norm('שמים')) continue; // "שמים" (they put) is not ש + "מים" (water)
            const phrase = [f, ...rest].join(' ');
            if (KNOWN_INGREDIENTS.has(norm(phrase))) { hit = { len, phrase, prefixed: f !== first }; break; }
          }
        }
        if (!hit) { i++; continue; }
        let end = i + hit.len;
        while (end < words.length && INGREDIENT_ADJ.has(norm(words[end]))) end++;
        let start = i;
        if (start > 0 && isAmount(withoutVav(words[start - 1]))) {
          start--;
          if (start > 0 && AMOUNT_UNIT.has(norm(withoutVav(words[start]))) && isAmount(withoutVav(words[start - 1])) && !AMOUNT_UNIT.has(norm(withoutVav(words[start - 1])))) start--; // "2 כוסות", "חצי כוס"
        }
        const parts = words.slice(start, end);
        parts[hit.len ? i - start : 0] = hit.phrase.split(' ')[0]; // the head word without its prefix letter
        if (hit.len > 1) parts.splice(i - start + 1, hit.len - 1, ...hit.phrase.split(' ').slice(1));
        if (parts.length && parts[0].length > 2 && parts[0][0] === 'ו' && isAmount(parts[0].slice(1))) parts[0] = parts[0].slice(1); // "וקצת" -> "קצת"
        found.push({ head: norm(hit.phrase), text: parts.join(' '), qty: start < i, adj: end > i + hit.len });
        i = end;
      }
    }
    // the same ingredient once (the version with an amount wins), and no bare "שמן" next to "שמן זית"
    const out = [];
    for (const f of found) {
      const same = out.find(o => o.head === f.head);
      if (same) { if (!same.qty && !same.adj && (f.qty || f.adj)) Object.assign(same, f); continue; }
      out.push({ ...f });
    }
    return out
      .filter(o => o.qty || o.adj || !out.some(x => x !== o && (x.head.startsWith(o.head + ' ') || x.head.endsWith(' ' + o.head))))
      .map(o => o.text);
  }

  // ---------- spelling hints for typed or dictated text ----------
  // Voice typing and quick typing leave two kinds of slips that a spell checker misses because the words are real:
  //  - two words glued together ("שמיםמעט"): Hebrew has final letters (ך ם ן ף ץ) that can only end a word, so one followed by another
  //    letter inside a "word" is a missing space (no word list needed);
  //  - a real word that does not fit the kitchen ("ושמים בשיר": a pot, "בסיר"): only a few, only when the line is about cooking.
  // The hints are offered, never applied by themselves.
  const FINAL_MID = /(?<=[ךםןףץ])(?=[א-ת])/;
  const COOKING_LINE = /(?:^|\s)ו?(?:שמים|מניחים|מכניסים|מוסיפים|מעבירים|מכסים|מבשלים|שופכים|יוצקים|מחממים|מטגנים|מרתיחים|מביאים|שוטפים)(?:\s|$)|(?:^|\s)(?:מים|שמן|להבה|אש)(?:\s|$)/;
  const KITCHEN_TYPOS = [[/^(ו?)בשיר$/, '$1בסיר'], [/^(ו?)השיר$/, '$1הסיר']];
  // Dictation slips that are not words at all, so they are fixed in any line ("אידרואליזיה" for "אוטוליזה", confirmed by the owner)
  const DICTATION_SLIPS = [[/^([והבלמכש]?)אידרו?(?:אל|ל)יזי?ה$/, '$1אוטוליזה']];

  /** Hints for a text: [{ index, from, to, kind: 'glued' | 'typo' | 'join' }], in text order. `index` is where `from` starts in `text`.
   *  With `join` (for the steps box) a line that only continues the one before it gets a 'join' hint: replace the line break with a
   *  space (`label` is the start of the line, to show). */
  function spellHints(text, { join = false } = {}) {
    const out = [];
    const t = String(text == null ? '' : text);
    let lineStart = 0, prev = '';
    for (const line of t.split('\n')) {
      if (join && prev && lineStart > 0 && CONTINUES.test(line.trim()) && !/[.!?:]$/.test(prev.trim())) out.push({ index: lineStart - 1, from: '\n', to: ' ', kind: 'join', label: line.trim().split(/\s+/).slice(0, 3).join(' ') });
      prev = line;
      const cooking = COOKING_LINE.test(line);
      for (const m of line.matchAll(/[א-ת]+/g)) {
        const word = m[0], index = lineStart + m.index;
        const parts = word.split(FINAL_MID);
        if (parts.length > 1 && parts.every(p => p.length >= 2)) { out.push({ index, from: word, to: parts.join(' '), kind: 'glued' }); continue; }
        for (const [re, to] of DICTATION_SLIPS) if (re.test(word)) { out.push({ index, from: word, to: word.replace(re, to), kind: 'typo' }); continue; }
        if (!cooking) continue;
        for (const [re, to] of KITCHEN_TYPOS) if (re.test(word)) out.push({ index, from: word, to: word.replace(re, to), kind: 'typo' });
      }
      lineStart += line.length + 1;
    }
    return out;
  }

  // A line that starts the instructions: a cooking verb ("שמים מעט שמן שיכסה את הסיר"), at least three words.
  const COOK_VERB_START = new RegExp('^ו?(?:מערבבים|מוסיפים|שמים|לוקחים|אופים|מבשלים|מטגנים|חותכים|קוצצים|שוטפים|מחממים|מוציאים|מניחים|מכניסים|מעבירים|שופכים|יוצקים|מקציפים|לשים|מכסים|מסננים|מרתיחים|מקלפים|פורסים|מגרדים|מועכים|סוחטים|מורחים|מפזרים|מתבלים|מצננים|מקררים|מגישים|מרדדים|מתפיחים|ממיסים|מטבלים|טוחנים|מרפדים|משמנים|מקפלים|מקמחים|מגלגלים|מחלקים|מעצבים|יוצרים|משאירים|מסדרים|מחכים|ממלאים|מצפים|משרים|הוסיפו|ערבבו|הכניסו|חממו|אפו|בשלו|חתכו|קלפו|טגנו|שטפו|קצצו)(?:\\s|$)');
  // A line that starts with one of these is the rest of the sentence before it (voice typing breaks a line at a pause:
  // "מוסיפים את הבשר תפו"א והבצל" / "את הסילאן" / "את הרסק עגבניות ואת התבלינים").
  const CONTINUES = /^(?:ואת|את|ועם|עם|וגם|גם|או|כדי|עד|בלי|ללא)(?:\s|$)/;
  // Lines of an ingredient list that are really instructions. A recipe written in the order the dough is made often mixes them in ("שלב ראשון
  // אוטוליזה כשעה", "4 דקות מהירות נמוכה", "עיצוב", "מקמחים משטח..."), with the ingredients that belong to a stage on the line of that stage
  // ("שלב 2 10 גר שמרים"). An ingredient never starts with a cooking verb or with a length of time.
  const STEP_LABEL = /^שלב\s+(?:\d+|ראשון|שני|שלישי|רביעי|חמישי|שישי)\s*[:.\-–]?\s*/;
  const TIME_START = /^(?:כ)?(?:\d+(?:[.,]\d+)?\s*(?:דקות|דקה|שעות|שעה|שניות|ימים|יום)|שעה|שעתיים|חצי שעה|דקות|שעות)(?:\s|$)/;
  const PHASE_WORDS = /^(?:עיצוב|אוטוליזה|התפחה|לישה|אפייה|אפיה|הרכבה)$/;
  /** { kind: 'ingredient', text, label } (a "שלב 2" label taken off), { kind: 'step', text } or { kind: 'phase', text } (a heading such as "עיצוב"). */
  function ingredientLineKind(line) {
    const t = String(line).trim();
    const lab = STEP_LABEL.exec(t);
    if (lab) {
      const rest = t.slice(lab[0].length).trim();
      if (rest && QUANTITY.test(rest) && !TIME_START.test(rest) && !COOK_VERB_START.test(rest)) return { kind: 'ingredient', text: rest, label: true };
      return { kind: 'step', text: t };
    }
    if (PHASE_WORDS.test(t)) return { kind: 'phase', text: t };
    if (TIME_START.test(t) || COOK_VERB_START.test(t)) return { kind: 'step', text: t };
    return { kind: 'ingredient', text: t };
  }

  /**
   * The clean-up that runs when an edited recipe is saved, so the person does not have to tap the hints one by one:
   * input `{ ingredients: [{title, items}], steps: [], notes: [] }`, output the same shape plus `changes`
   * ([{ kind: 'ingredients' | 'join' | 'glued' | 'typo', from, to }]). It does four things, each only when it is safe:
   *  (the order below is the order of the code: 3 and 4 run first, so that a glued first instruction is recognised in 1)
   *  1. ingredient lines that were taken for steps ("שעועית", "כף סילאן ל4 סועדים", ... before the first instruction) become the
   *     ingredients when the ingredient list is empty or mostly a stripped copy of those lines (at least two items and 60% of them
   *     appear in the lines); the items the lines do not have ("שמן", "מים") stay, after them;
   *  2. a step that only continues the step before it (את, עם, או, עד...) is joined to it;
   *  3. glued words are cut at their final letter ("שמיםמעט" -> "שמים מעט");
   *  4. the kitchen slips of `spellHints` are fixed ("ושמים בשיר" -> "בסיר").
   * Titles and the original text are not touched. A recipe with nothing to fix comes back unchanged with no changes.
   */
  function autoFix({ ingredients = [], steps = [], notes = [] } = {}) {
    const changes = [];
    let ing = ingredients.map(g => ({ ...g, items: [...g.items] }));
    let st = [...steps], nt = [...notes];

    // 3 + 4 first: a glued first instruction ("שמיםמעט שמן...") must be cut before it can be seen as the start of the instructions
    const fixLine = (line) => {
      let out = line;
      for (const h of spellHints(line).reverse()) {
        out = out.slice(0, h.index) + h.to + out.slice(h.index + h.from.length);
        changes.push({ kind: h.kind, from: h.from, to: h.to });
      }
      return out;
    };
    ing = ing.map(g => ({ ...g, items: g.items.map(fixLine) }));
    st = st.map(fixLine);
    nt = nt.map(fixLine);
    // 0. instructions that sit among the ingredients go to the front of the steps (in the order they were written, which is before
    //    the steps of the "אופן ההכנה" part), and a "שלב 2" label is taken off an ingredient
    {
      const moved = []; let phase = '', n = 0;
      const kept = [];
      for (const g of ing) {
        const keep = [];
        for (const item of g.items) {
          const k = ingredientLineKind(item);
          if (k.kind === 'ingredient') { if (k.label) changes.push({ kind: 'label', from: item, to: k.text }); keep.push(k.text); continue; }
          n++;
          if (k.kind === 'phase') { phase = `${k.text}:`; continue; }
          moved.push(phase ? `${phase} ${k.text}` : k.text); phase = '';
        }
        if (keep.length || !g.items.length) kept.push({ ...g, items: keep }); // a group that only held instructions goes; a group typed without items stays
      }
      ing = kept;
      if (phase) { if (st.length) st[0] = `${phase} ${st[0]}`; else moved.push(phase.replace(/:$/, '')); }
      if (n) { st = [...moved, ...st]; changes.push({ kind: 'steps-from-ingredients', from: `${n} שורות במרכיבים`, to: 'שלבים' }); }
    }
    // 1. a leading run of ingredient lines inside the steps
    const first = st.findIndex((t, i) => COOK_VERB_START.test(t) && t.split(/\s+/).length >= 3 && i >= 0);
    if (first >= 2 && st.slice(0, first).every(t => t.length <= 70 && !/[.!?]$/.test(t))) {
      const run = st.slice(0, first), items = ing.flatMap(g => g.items);
      const plain = ing.length <= 1 && (!ing[0] || !ing[0].title);
      const blob = norm(run.join(' '));
      const covered = items.filter(x => blob.includes(norm(x)));
      // the list is empty, or mostly a stripped copy of the run (the person may have added a few more, like "שמן" or "מים", that the
      // lines do not have: those are kept after the run)
      if (plain && (!items.length || (covered.length >= 2 && covered.length >= items.length * 0.6))) {
        ing = [{ title: null, items: [...run, ...items.filter(x => !covered.includes(x))] }];
        st = st.slice(first);
        changes.push({ kind: 'ingredients', from: `${run.length} שורות בשלבים`, to: 'מרכיבים' });
      }
    }

    // 2. the rest of a sentence goes back to its sentence
    for (let k = st.length - 1; k >= 1; k--) {
      if (CONTINUES.test(st[k]) && !/[.!?:]$/.test(st[k - 1])) { changes.push({ kind: 'join', from: st[k], to: `${st[k - 1]} ${st[k]}` }); st[k - 1] = `${st[k - 1]} ${st[k]}`; st.splice(k, 1); }
    }

    return { ingredients: ing, steps: st, notes: nt, changes };
  }

  const QUANTITY = /^(?:[\d½¼¾⅓⅔]|(?:כוס|כוסות|כף|כפות|כפית|כפיות|חצי|רבע|שליש|שלוש|שלושה|שתי|שני|שניים|שתיים|אחד|אחת|ארבע|ארבעה|חמש|חמישה|שש|שישה|שבע|שבעה|שמונה|תשע|תשעה|עשר|עשרה|קורטוב|קצת|מעט|חופן|צרור|שן|שיני|גרם|ק"ג|קילו|מ"ל|ליטר|חבילה|חבילת|פחית|קופסת|קופסה|גביע|מקל|פרוסה|פרוסות|יחידה|יחידות)(?![א-ת]))/;
  const INFERRED_NOTE = 'לא הייתה רשימת מרכיבים, אז המרכיבים זוהו אוטומטית מתוך שלבי ההכנה, בלי כמויות מדויקות. כדאי לבדוק ולהשלים.';
  const LOCAL_TEXT_NOTE = 'המתכון חולק אוטומטית לפי כותרות ומבנה השורות, בלי AI. בדקו שכל חלק במקומו.';

  /** A line without its bullet, emoji, markdown marks and "1." numbering. */
  function cleanLine(s) {
    return String(s)
      .replace(/[‎‏‪-‮]/g, '')
      .trim()
      .replace(/^[^\p{L}\p{N}"'(\[]+/u, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/[*_~`]+/g, '')
      .replace(/[^\p{L}\p{N}"')\].!?:]+$/u, '') // a trailing emoji
      .trim();
  }

  function headingOf(t) {
    const m = /^(.{1,30}?)\s*[:：\-–—]\s*(.*)$/.exec(t);
    const head = (m ? m[1] : t).replace(/[:：\-–—\s]+$/, '').trim();
    for (const kind of Object.keys(HEADINGS)) if (HEADINGS[kind].test(head)) return { kind, rest: m ? m[2].trim() : '' };
    if (isNotesHeading(head, !!m)) return { kind: 'notes', rest: m ? m[2].trim() : '' };
    return null;
  }

  const isIngredientLike = (t) => t.length <= 70 && QUANTITY.test(t) && !/[.!]$/.test(t);
  const IMPERATIVE = /^[א-ת]{3,}(?:ים|ות)\s+\S+/; // "מערבבים את הבצק" (but also a noun and a word: "עוגיות שוקולד")
  const isStepLike = (t) => t.length > 50 || /[.!]$/.test(t) || IMPERATIVE.test(t);

  // An ingredients table pasted as one cell per line ("רכיב / משקל (גרם) / הערות", then name, amount, note for every row).
  const TABLE_CELLS = [/^(?:רכיב|מרכיב|מצרך|חומר|פריט)$/, /^(?:משקל|כמות)(?:\s*\(([^)]*)\))?$/, /^הערות?$/];
  const isTableCell = (t) => TABLE_CELLS.some(re => re.test(t));
  const AMOUNT_ONLY = /^[~≈]?\s*\d+(?:[.,]\d+)?(?:\s*(?:גרם|ג'|גר'|מ"ל|מל|ק"ג|קילו|ליטר))?$/;

  // Instructions to the app that people write inside the text: "להוריד שיפון במקום זה קמח רגיל", "להחליף את השיפון בקמח".
  const NO_PREFIX = /^ה(?=[א-ת]{2})/;
  const EDIT_REPLACE = [
    /^(?:רשמתי\s+)?(?:ל?הוריד|ל?הסיר|הורד|הסר)\s+(?:את\s+)?(.+?)\s*,?\s*(?:ו?(?:ל?החליף|להשתמש)\s+(?:אותו\s+)?(?:ב-?|עם\s+)|ו?במקום\s+זה\s+|ו?במקומו\s+)(.+)$/,
    /^(?:רשמתי\s+)?(?:ל?החליף|החלף)\s+(?:את\s+)?(.+?)\s+(?:ב-?|עם\s+)(.+)$/,
  ];
  const EDIT_REMOVE = /^(?:רשמתי\s+)?(?:ל?הוריד|ל?הסיר|הורד|הסר)\s+(?:את\s+)?(.+)$/;
  const escapeRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /** { from, to } when the line is an instruction to change an ingredient, else null (to is '' for a removal). */
  function editInstruction(t) {
    for (const re of EDIT_REPLACE) {
      const m = re.exec(t);
      if (m) return { from: m[1].replace(NO_PREFIX, '').trim(), to: m[2].replace(NO_PREFIX, '').trim().replace(/[.!]+$/, '') };
    }
    const m = EDIT_REMOVE.exec(t);
    return m ? { from: m[1].replace(NO_PREFIX, '').trim().replace(/[.!]+$/, ''), to: '' } : null;
  }

  /** Applies the instructions to the ingredients and steps. Returns what was changed, and the instructions that matched nothing. */
  function applyEdits(ingredients, steps, edits) {
    const warnings = [], unmatched = [];
    for (const ed of edits) {
      if (!ed.from) { unmatched.push(ed); continue; }
      const re = new RegExp('(?:קמח\\s+)?' + escapeRe(ed.from), 'g');
      // "קמח שיפון" -> "קמח רגיל" as a whole; "שיפון" -> "כוסמין" keeps being a flour ("קמח כוסמין") where it was one
      const replacement = (found) => (/^קמח\s/.test(found) && !/^קמח/.test(ed.to) ? 'קמח ' + ed.to : ed.to);
      let touched = 0;
      for (const g of ingredients) {
        const next = [];
        for (const item of g.items) {
          if (!re.test(item)) { next.push(item); re.lastIndex = 0; continue; }
          re.lastIndex = 0;
          touched++;
          if (ed.to) next.push(item.replace(re, replacement).replace(/\s*\([^)]*\)\s*$/, '')); // its note was about the old ingredient
        }
        g.items = next;
      }
      if (ed.to) steps.forEach((st, i) => { if (re.test(st)) { touched++; steps[i] = st.replace(re, replacement); } re.lastIndex = 0; });
      if (!touched) { unmatched.push(ed); continue; }
      warnings.push(ed.to
        ? `לפי ההוראה שבטקסט, ״${ed.from}״ הוחלף ב״${ed.to}״ במרכיבים ובשלבים. כדאי לבדוק גם את ההערות.`
        : `לפי ההוראה שבטקסט, ״${ed.from}״ הוסר מהמרכיבים. בדקו אם השלבים עדיין מתאימים.`);
    }
    return { ingredients: ingredients.filter(g => g.items.length), warnings, unmatched };
  }

  /** { title, servings, time, ingredients, steps, notes, warnings, found: { ingredients, steps } } from a written recipe. */
  function parseRecipeText(raw) {
    const out = { title: '', servings: '', time: '', notes: [] };
    const ing = [];
    const steps = [];
    const edits = [];
    const tableLines = [];
    let section = null, first = true, unit = '', phase = '';
    let explicitSteps = false, movedSteps = 0, movedFirst = '', relabeled = 0; // lines of the ingredients part that were instructions

    const stepListed = []; // per step: was the line numbered or bulleted (then it is a step of its own, never a continuation)
    let curListed = false;
    const pushStep = (t) => {
      if (/:$/.test(t) && t.length <= 40) { phase = t; return; } // "אוטוליזה:" opens a phase: it goes in front of its first step
      steps.push(phase ? `${phase} ${t}` : t);
      stepListed.push(curListed);
      phase = '';
    };
    const flushTable = () => {
      const cells = tableLines.splice(0);
      for (let i = 0; i < cells.length;) {
        const name = cells[i];
        if (i + 1 < cells.length && AMOUNT_ONLY.test(cells[i + 1])) {
          const amount = cells[i + 1];
          const hasNote = i + 2 < cells.length && !AMOUNT_ONLY.test(cells[i + 2]) && !(i + 3 < cells.length && AMOUNT_ONLY.test(cells[i + 3]));
          const shown = /[א-ת]/.test(amount) || !unit ? amount : `${amount} ${unit}`;
          ing.push(`${name} – ${shown}${hasNote ? ` (${cells[i + 2]})` : ''}`);
          i += hasNote ? 3 : 2;
        } else { ing.push(name); i++; }
      }
    };
    const setSection = (kind) => { if (section === 'ingredients' && kind !== 'ingredients') flushTable(); section = kind; };

    const place = (t) => {
      if (section === 'notes') { out.notes.push(t); return; }
      if (section === 'ingredients') {
        if (unit || tableLines.length || out.tableMode) { out.tableMode = true; tableLines.push(t); return; }
        const parts = t.split(/[,،]/).map(x => x.trim()).filter(Boolean);
        if (parts.length >= 3 && parts.every(x => x.length <= 30)) { ing.push(...parts); return; } // "קמח, סוכר, ביצים"
        if (explicitSteps && !/:$/.test(t)) { // the text has a steps part of its own: sort this part line by line (the ingredients may go on after an instruction)
          const k = ingredientLineKind(t);
          if (k.kind === 'ingredient') { ing.push(k.text); if (k.label) relabeled++; return; }
          movedSteps++; movedFirst = movedFirst || t;
          pushStep(k.kind === 'phase' ? `${k.text}:` : k.text);
          return;
        }
        if (!/:$/.test(t) && !isIngredientLike(t) && isStepLike(t) && t.split(/\s+/).length >= 4) { setSection('steps'); pushStep(t); return; } // the instructions began without a heading
        ing.push(t);
        return;
      }
      if (section === 'steps') { pushStep(t); return; }
      if (/:$/.test(t) && t.length <= 30) { setSection('ingredients'); ing.push(t); return; } // "לבצק:" opens the ingredients
      if (isIngredientLike(t)) { setSection('ingredients'); ing.push(t); return; }
      setSection('steps');
      pushStep(t);
    };

    // a line that begins with a tip emoji ("💡 לסחוט חזק") is a tip even without the word; cleanLine drops the emoji, so note it first
    const TIP_EMOJI = /^[\s\p{P}\p{S}]*(?:💡|✨|⭐|🌟|📌|📝|🔑|❗|‼|⚠|💭|🤫)/u;
    const LISTED = /^\s*(?:\d+[.)]\s|[-•*▪●○‣⁃·]\s*)/u;
    const rawLines = String(raw == null ? '' : raw).replace(/\r/g, '').split('\n').map(l => ({ text: cleanLine(l), tip: TIP_EMOJI.test(l), listed: LISTED.test(l) })).filter(l => l.text);
    const lines = rawLines.map(l => l.text);
    explicitSteps = rawLines.some(l => { const h = headingOf(l.text); return h && h.kind === 'steps'; });
    // No headings at all, but the text opens with a run of short lines before the first instruction ("שעועית", "בצל אחד", "כף סילאן ל4 סועדים",
    // then "שמים מעט שמן שיכסה את הסיר"): the run is the ingredients, amounts and all (not steps, and not a list to guess from the steps).
    let leadEnd = -1;
    if (!rawLines.some(l => { const h = headingOf(l.text); return h && (h.kind === 'ingredients' || h.kind === 'steps'); })) {
      const firstStep = lines.findIndex((t, i) => i >= 1 && COOK_VERB_START.test(t) && t.split(/\s+/).length >= 3);
      if (firstStep >= 3 && lines.slice(1, firstStep).every(t => t.length <= 70 && !/[.!?]$/.test(t) && !META_TIME.test(t) && !META_SERVINGS.test(t))) leadEnd = firstStep;
    }
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i];
      let m;
      // the column headers of an ingredients table ("הערות" among them) are not headings
      if (isTableCell(t) && (section === 'ingredients' || section === null) && ((i + 1 < lines.length && isTableCell(lines[i + 1])) || (i > 0 && isTableCell(lines[i - 1])))) {
        setSection('ingredients');
        out.tableMode = true;
        const u = /^(?:משקל|כמות)\s*\(([^)]*)\)/.exec(t);
        if (u) unit = u[1].trim();
        first = false;
        continue;
      }
      if ((m = META_TIME.exec(t))) { out.time = out.time || m[1].trim(); first = false; continue; }
      if ((m = META_SERVINGS.exec(t))) { out.servings = out.servings || m[1].trim(); first = false; continue; }
      const h = headingOf(t);
      if (h) {
        first = false;
        if (h.kind === 'notes' && h.rest && section !== null && section !== 'notes') { out.notes.push(h.rest); continue; } // "טיפ: ..." among the steps: one note, the steps go on
        setSection(h.kind);
        if (h.rest) place(h.rest);
        continue;
      }
      if (rawLines[i].tip && !first && section !== null && section !== 'notes' && t.length > 3 && !isIngredientLike(t)) { out.notes.push(t); continue; } // "💡 ..." among the steps
      if (first) {
        first = false;
        // a title is short, has no sentence ending and is not the first of several instructions
        const startsInstructions = IMPERATIVE.test(t) && lines[i + 1] !== undefined && IMPERATIVE.test(lines[i + 1]);
        if (t.length <= 70 && !/[.:!]$/.test(t) && !isIngredientLike(t) && !startsInstructions) { out.title = t; continue; }
      }
      if (section !== 'steps') { // an instruction to the app, written among the notes ("להוריד שיפון במקום זה קמח רגיל")
        const ed = editInstruction(t);
        if (ed) { edits.push({ ...ed, text: t }); continue; }
      }
      if (i < leadEnd && (section === null || section === 'ingredients')) { setSection('ingredients'); ing.push(t); continue; }
      if (i === leadEnd) setSection('steps');
      curListed = rawLines[i].listed;
      place(t);
    }
    setSection(null);
    if (phase) { steps.push(phase); stepListed.push(false); }
    for (let k = steps.length - 1; k >= 1; k--) { // the rest of a sentence goes back to its sentence
      if (!stepListed[k] && CONTINUES.test(steps[k]) && !/[.!?:]$/.test(steps[k - 1])) { steps[k - 1] = `${steps[k - 1]} ${steps[k]}`; steps.splice(k, 1); stepListed.splice(k, 1); }
    }

    // a title with details after a dash ("לחם מחמצת ~1 קילו – סטרטר 250 גרם, 72% הידרציה"): the details become the first note
    const parts = out.title.split(/\s+[–—-]\s+/);
    if (parts.length > 1 && /[\d%]/.test(parts.slice(1).join(' '))) { out.notes.unshift(parts.slice(1).join(' – ')); out.title = parts[0]; }
    out.title = out.title.replace(/[~≈]\s*/g, '').trim();

    // one paragraph of prose: its sentences are the closest thing to steps
    let stepLines = steps;
    if (!ing.length && steps.length <= 2) {
      const joined = steps.join(' ');
      if (joined.length > 120) stepLines = joined.match(/[^.!?]+[.!?]*/g).map(x => x.trim()).filter(Boolean);
    }
    let ingredients = textToIngredients(ing.join('\n'));
    stepLines = textToLines(stepLines.join('\n'));
    const applied = applyEdits(ingredients, stepLines, edits);
    for (const u of applied.unmatched) out.notes.push(u.text);
    out.ingredients = applied.ingredients;
    out.steps = stepLines;
    out.notes = textToLines(out.notes.join('\n'));
    out.warnings = applied.warnings;
    if (movedSteps) out.warnings.push(`${movedSteps === 1 ? 'שורה אחת' : `${movedSteps} שורות`} ברשימת המרכיבים נראו כמו הוראות (למשל ״${movedFirst.slice(0, 40)}״) והועברו לשלבי ההכנה, לפי הסדר שבו נכתבו. בדקו את הסדר.`);
    if (relabeled) out.warnings.push('הוסרה התווית ״שלב N״ משורת מרכיב. בדקו שהשלב המתאים מופיע בהוראות.');
    if (!out.ingredients.length && out.steps.length) { // told as a paragraph: look for known ingredients inside the steps
      const guess = inferIngredients(out.steps);
      if (guess.length >= 2) { out.ingredients = [{ title: null, items: guess }]; out.warnings.push(INFERRED_NOTE); }
    }
    out.found = { ingredients: out.ingredients.length > 0, steps: out.steps.length > 0 };
    delete out.tableMode;
    return out;
  }

  /** A draft record with the fields a written recipe could be split into; the text itself stays as `transcript`.
   *  What was typed at upload (title, storyteller) wins. */
  function structureText(record, text) {
    const p = parseRecipeText(text);
    const warnings = [LOCAL_TEXT_NOTE, ...p.warnings];
    if (!p.found.ingredients) warnings.push('לא זוהתה רשימת מרכיבים');
    if (!p.found.steps) warnings.push('לא זוהו שלבי הכנה');
    return {
      ...record,
      ...normalizeRecipe({ title: record.title || p.title, storyteller: record.storyteller, servings: p.servings, time: p.time, ingredients: p.ingredients, steps: p.steps, notes: p.notes, tags: record.tags, transcript: text, warnings }),
      stage: 'extracted',
    };
  }

  // ---------- the repository the recipes live in ----------

  /** "owner/repo" from what someone pastes: that, or a github.com link to the repository (with or without .git). */
  function parseRepo(text) {
    const m = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(String(text == null ? '' : text).trim());
    return m ? `${m[1]}/${m[2]}` : null;
  }

  const EXT_BY_MIME = [
    [/jpe?g/, 'jpg'], [/png/, 'png'], [/webp/, 'webp'], [/gif/, 'gif'], [/hei[cf]/, 'heic'],
    [/webm/, 'webm'], [/ogg|opus/, 'ogg'], [/mp4|m4a|aac/, 'm4a'], [/mpeg|mp3/, 'mp3'], [/wav/, 'wav'], [/flac/, 'flac'],
  ];
  /** File extension for a stored photo or recording, from its type (a file name's own extension decides first). */
  function mediaExt(mime, name) {
    const own = /\.([a-z0-9]{1,5})$/i.exec(String(name || ''));
    if (own && ['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'm4a', 'mp3', 'wav', 'ogg', 'webm', 'flac'].includes(own[1].toLowerCase())) return own[1].toLowerCase() === 'jpeg' ? 'jpg' : own[1].toLowerCase();
    if (own && ['opus', 'oga'].includes(own[1].toLowerCase())) return 'ogg';
    const t = String(mime || '').toLowerCase();
    for (const [re, ext] of EXT_BY_MIME) if (re.test(t)) return ext;
    return 'bin';
  }

  /** What the owner may have typed by hand (everything but the transcript and warnings), as one string: lets a background
   *  job see whether the recipe was edited while it ran. */
  function fieldsSignature(recipe) {
    const f = normalizeRecipe(recipe);
    delete f.transcript;
    delete f.warnings;
    return JSON.stringify(f);
  }

  /** The recipe as a page to print: a whole HTML document, right to left, for A4, with the photo when one is given (a data: address). */
  function recipeToPrintHtml(r, { photo = '', images = [] } = {}) {
    const e = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const meta = [r.storyteller && `מאת ${r.storyteller}`, r.time, r.servings].filter(Boolean).map(e).join(' · ');
    const ingredients = (r.ingredients || []).filter(g => g.items && g.items.length).map(g =>
      `${g.title ? `<h3>${e(g.title)}</h3>` : ''}<ul>${g.items.map(it => `<li>${e(it)}</li>`).join('')}</ul>`).join('');
    // photos: `images` = [{ src, step }] (src a data: address, step 1-based or 0 for a photo of the dish itself); `photo` is the older single one.
    // The first general photo is the big one, the other general ones a row of small ones, a step's photos sit under that step.
    const okSrc = (src) => (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : '');
    const nSteps = (r.steps || []).length;
    const pics = (images && images.length ? images : photo ? [{ src: photo, step: 0 }] : [])
      .map(im => ({ src: okSrc(im && im.src), step: im && im.step >= 1 && im.step <= nSteps ? im.step : 0 })).filter(im => im.src);
    const general = pics.filter(im => !im.step).map(im => im.src);
    const byStep = {};
    for (const im of pics) if (im.step) (byStep[im.step] = byStep[im.step] || []).push(im.src);
    const steps = nSteps ? `<ol>${r.steps.map((x, i) => `<li>${e(x)}${byStep[i + 1] ? `<div class="stepimgs">${byStep[i + 1].map(src => `<img alt="" src="${src}">`).join('')}</div>` : ''}</li>`).join('')}</ol>` : '';
    const notes = (r.notes || []).length ? `<ul class="notes">${r.notes.map(x => `<li>${e(x)}</li>`).join('')}</ul>` : '';
    const gallery = general.length > 1 ? `<div class="gallery">${general.slice(1).map(src => `<img alt="" src="${src}">`).join('')}</div>` : '';
    return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${e(r.title)}</title><style>
@page{size:A4;margin:16mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Segoe UI",Arial,Helvetica,sans-serif;font-size:14pt;line-height:1.5;color:#000}
h1{font-size:26pt;margin:0 0 4pt}
.meta{color:#444;margin:0 0 10pt}
.photo{display:block;max-width:100%;max-height:9cm;margin:6pt 0 12pt;border-radius:6pt}
.gallery,.stepimgs{display:flex;flex-wrap:wrap;gap:6pt}
.gallery{margin:0 0 12pt}
.gallery img{max-height:4.2cm;max-width:32%;border-radius:4pt}
.stepimgs{margin:4pt 0 6pt}
.stepimgs img{max-height:5cm;max-width:48%;border-radius:4pt}
h2{font-size:17pt;margin:16pt 0 6pt;border-bottom:1.5pt solid #000;padding-bottom:2pt}
h3{font-size:14pt;margin:10pt 0 2pt}
ul,ol{margin:0;padding-inline-start:20pt}
li{margin:0 0 3pt;break-inside:avoid}
.notes{list-style:square}
.tags{margin-top:14pt;color:#444;font-size:11pt}
</style></head><body>
<h1>${e(r.title)}</h1>
${meta ? `<p class="meta">${meta}</p>` : ''}
${general.length ? `<img class="photo" alt="" src="${general[0]}">` : ''}${gallery}
${ingredients ? `<h2>מרכיבים</h2>${ingredients}` : ''}
${steps ? `<h2>אופן ההכנה</h2>${steps}` : ''}
${notes ? `<h2>הערות</h2>${notes}` : ''}
${(r.tags || []).length ? `<p class="tags">${r.tags.map(e).join(' · ')}</p>` : ''}
</body></html>`;
  }

  /** The recipe as plain text, for sharing in a message. */
  function recipeToText(r) {
    const out = [r.title];
    const meta = [r.storyteller && `מאת ${r.storyteller}`, r.time, r.servings].filter(Boolean).join(' · ');
    if (meta) out.push(meta);
    if ((r.ingredients || []).length) {
      out.push('', 'מרכיבים:');
      for (const g of r.ingredients) {
        if (g.title) out.push(g.title + ':');
        for (const it of g.items) out.push('• ' + it);
      }
    }
    if ((r.steps || []).length) {
      out.push('', 'אופן ההכנה:');
      r.steps.forEach((s, i) => out.push(`${i + 1}. ${s}`));
    }
    if ((r.notes || []).length) {
      out.push('', 'הערות:');
      for (const n of r.notes) out.push('• ' + n);
    }
    return out.join('\n');
  }

  function fmtDate(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  return {
    norm, inferIngredients, spellHints, autoFix, tokens, variants, tokenMatches, matchRanges, suggestTags, suggestSearch, assignImageSteps, searchRecipes, allTags, sortRecipes, groupByCategory,
    textToLines, linesToText, ingredientsToText, textToIngredients, parseTags,
    LIMITS, normalizeRecipe, publishProblems, newRecipe, audiosOf, joinTranscripts, applyAiResult, applyEdit, parseRecipeText, structureText, parseRepo, mediaExt, fieldsSignature, recipeToText, recipeToPrintHtml, fmtDate,
  };
});
