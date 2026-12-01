/* Word completion while a recipe is typed (the add screen's text box and the edit form's text boxes). Pure: no DOM, storage or
 * network, so the tests run the same code as the app. Works as window.RecipeComplete and as a CommonJS module.
 *
 * The words come from three places: a small built-in list of kitchen phrases (ingredients, amounts, what is done to them),
 * the words of the recipes already in the book (these count three times as much, so the family's own vocabulary wins), and
 * the words of the text being typed (twice, minus the word under the caret). A word is completed from its first two letters.
 * A Hebrew one-letter prefix is understood (ו, ה, ב, ל, מ, כ, ש: "ומערב" -> "ומערבבים"), and after a finished word the words
 * that followed it before are offered ("כוס " -> קמח, סוכר). Matching ignores final letters and niqqud like the search does. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.RecipeComplete = factory(root.RecipeLogic);
})(typeof self !== 'undefined' ? self : this, function (Logic) {
  'use strict';

  const { norm } = Logic;
  const CH = '\\u0590-\\u05FFA-Za-z"\'׳״־-'; // what can be inside a word (Hebrew letters and marks, Latin, quotes, geresh, hyphen)
  const AT_END = new RegExp('[' + CH + ']+$');
  const PREV_WORD = new RegExp('([' + CH + ']+)[ \\t]+$');
  const SPLIT = new RegExp('[^' + CH + ']+');
  const EDGE = /^["'׳״־-]+|["'׳״־-]+$/g;
  const PREFIX_LETTERS = 'והבלמכש';
  const POINTS = /[֑-ׇ]/g;

  // Kitchen phrases, one per line: the words become the vocabulary and the neighbours the "what comes next" hints.
  const LEXICON = `
קמח לבן|קמח מלא|קמח תופח|קמח שיפון|קמח כוסמין|סוכר|סוכר חום|סוכר וניל|אבקת סוכר|אבקת אפייה|סודה לשתייה|שמרים יבשים|שמרים טריים|מלח|מלח גס|פלפל שחור
ביצים|ביצה|חלמונים|חלבונים|חלב|שמנת מתוקה|שמנת חמוצה|חמאה|חמאה מומסת|מרגרינה|שמן קנולה|שמן זית|שמן צמחי|מים פושרים|מים חמים|מים רותחים|מים קרים
שוקולד מריר|שוקולד חלב|שוקולד לבן|שבבי שוקולד|אבקת קקאו|תמצית וניל|וניל|קינמון|אגוזי מלך|שקדים|פיסטוקים|בוטנים|צימוקים|תמרים|דבש|סילאן|ריבה|ריבת חלב
גבינה לבנה|גבינה צהובה|גבינת שמנת|גבינת פטה|פרמזן|יוגורט|קוטג׳|לימון|מיץ לימון|קליפת לימון|תפוז|מיץ תפוזים|תפוחים|תפוחי עץ|תפוחי אדמה|בטטה|בננות|תותים|אוכמניות
בצל|בצל קצוץ|בצל ירוק|בצל סגול|שום|שן שום|שיני שום|עגבניות|עגבנייה|רסק עגבניות|גזר|מלפפון|פלפל אדום|פלפל חריף|חציל|קישואים|דלעת|פטריות|תרד|כרוב|כרובית|ברוקולי|תירס
חומוס|טחינה גולמית|עדשים|שעועית|אורז|אורז בסמטי|פסטה|קוסקוס|בורגול|קינואה|פתיתים|עוף|חזה עוף|שוקיים|כנפיים|בשר טחון|סטייק|צלעות|דג|סלמון|טונה
פטרוזיליה|כוסברה|שמיר|נענע|בזיליקום|תימין|רוזמרין|אורגנו|פפריקה|פפריקה מתוקה|פפריקה חריפה|כורכום|כמון|זעתר|אגוז מוסקט|ג׳ינג׳ר|קורנפלור|פירורי לחם|ציר ירקות|ציר עוף|יין לבן|יין אדום
כוס קמח|כוס סוכר|כוס חלב|כוס מים|כוס שמן|כוסות קמח|חצי כוס|רבע כוס|שליש כוס|כף שמן|כף סוכר|כפות שמן|כפית מלח|כפית קינמון|כפית אבקת אפייה|כפית סודה לשתייה|כפיות סוכר|קורטוב מלח|חופן אגוזים
100 גרם חמאה|200 גרם שוקולד|חצי קילו|קילו קמח|ליטר מים|מיליליטר|מ"ל|ק"ג|חבילה|קופסה|יחידה|פרוסות|קוביות|חתיכות|טבלה
מחממים תנור לחום של 180 מעלות|מחממים את התנור מראש|משמנים תבנית|מרפדים תבנית בנייר אפייה|מערבבים היטב|מערבבים את הקמח עם הסוכר|מוסיפים את הביצים|מוסיפים בהדרגה
מקציפים את הביצים עם הסוכר|מקציפים עד שהתערובת תופחת|לשים את הבצק|לשים עד שהבצק חלק וגמיש|מתפיחים את הבצק|מכסים במגבת ומתפיחים שעה|משטחים את הבצק|מרדדים את הבצק|חותכים לריבועים
פורסים את הבצל|קוצצים את הבצל דק|קוצצים בצל ושום|מטגנים בצל עד שהוא מזהיב|מטגנים על להבה בינונית|מבשלים על אש נמוכה|מביאים לרתיחה|מנמיכים את הלהבה|מבשלים כחצי שעה|מכסים ומבשלים
מתבלים במלח ופלפל|מתבלים לפי הטעם|מעבירים לתבנית|יוצקים לתבנית|שופכים את התערובת לתבנית|מניחים בתנור|אופים בתנור כ-40 דקות|אופים עד שהעוגה מזהיבה|אופים עד שקיסם יוצא יבש
מוציאים מהתנור ומצננים|מצננים לפני ההגשה|מקררים במקרר לפחות שעה|מגישים חם|מגישים עם גלידה|מפזרים אגוזים מעל|מורחים בקרם|מקפלים בעדינות|סוחטים את הלימון|מסננים|מגרדים קליפת לימון
בטמפרטורת החדר|עד שהתערובת חלקה|עד שהבצק מכפיל את נפחו|לפי הטעם|בערך|קצת|מעט|הרבה|בינתיים|בסוף|לבסוף|אחר כך|ואז|קודם כל|לאחר מכן|בינתיים מכינים את הקרם
מצרכים|מרכיבים|אופן ההכנה|אופן הכנה|הוראות הכנה|הערות|טיפ|טיפים|זמן הכנה|זמן אפייה|מספר מנות|לבצק|למילוי|לציפוי|לקרם|לרוטב|לקישוט|לתיבול|להגשה
סלק|סלק מבושל|סלט סלק|סלט ירקות|סלט חצילים|סלט כרוב|סלט גזר|סלט עגבניות ומלפפונים|סיר|סיר גדול|סיר לחץ|מחבת|תבנית|קערה|קערה גדולה|מגרדת|סכין|מסננת|מגש|נייר אפייה|מכסה|מגבת
שמים בסיר עם מים|שמים את הסלק בסיר|מים שמכסים את הירקות|מכסים במים|להוסיף מלח|מוסיפים מלח עבה|טיפה שמן|עלי דפנה|גרגרי מלח|גרגרי פלפל שחור|פלפל שחור גרוס|פלפל שחור טחון
על להבה בינונית|על להבה נמוכה|על אש בינונית|על גז בינוני נמוך|עד שהירקות רכים|עד שמתרכך|עד שמסתדק|עד שהסלק רך|לאחר קירור|אחרי שמתקררים|אפשר לחתוך לקוביות|אפשר לגרד במגרדת|פרוסות דקות|חותכים לפרוסות דקות
מגרדים במגרדת|מטבלים בשמן זית|מתבלים במלח|מתבלים בשמן ובחומץ|שמן קנולה|שמן זית כתית מעולה|חומץ בלסמי|חומץ תפוחים|חומץ יין|מלח וסוכר|שום כתוש|שן שום כתושה|פטרוזיליה קצוצה|גרידת לימון|קליפת לימון מגורדת|מיץ לימון סחוט
מקררים לפני ההגשה|מגישים קר|מגישים בטמפרטורת החדר|שומרים במקרר|יכול להישמר|מכינים מראש|עושים מראש|אפשר להוסיף|כדאי להוסיף|אפשר גם|אפשר לוותר|תוסיף טעם|מוסיף טעם|לפי הטעם והצורך|ככה זה יוצא טעים
`.split(/[\n|]/).map(s => s.trim()).filter(Boolean);

  const stripPoints = (s) => s.replace(POINTS, '');

  /** The words of a line, without the quotes and hyphens around them, one letter words and numbers left out. */
  function tokenize(line) {
    return String(line || '').split(SPLIT).map(t => stripPoints(t).replace(EDGE, '')).filter(t => norm(t).length >= 2 && !/\d/.test(t));
  }

  const emptyIndex = () => ({ words: new Map(), next: new Map() });

  /** Counts the words of one line, and which word follows which. `weight` says how much this source counts. */
  function addLine(idx, line, weight) {
    const toks = tokenize(line);
    let prev = null;
    for (const t of toks) {
      const key = norm(t);
      const e = idx.words.get(key);
      if (!e) idx.words.set(key, { word: t, n: weight, best: weight });
      else { e.n += weight; if (weight > e.best) { e.word = t; e.best = weight; } }
      if (prev) {
        let m = idx.next.get(prev);
        if (!m) idx.next.set(prev, (m = new Map()));
        m.set(key, (m.get(key) || 0) + weight);
      }
      prev = key;
    }
  }

  // The original text of a recipe (what was pasted, or what the recording said) is split into lines and sentences: it is often
  // the most "own words" text there is, and a recipe saved from it has only the tidied-up version.
  const sentences = (t) => String(t || '').split(/\n+|(?<=[.!?])\s+/);
  const recipeLines = (r) => [
    r.title, r.storyteller, ...(r.tags || []),
    ...(r.ingredients || []).flatMap(g => [g.title, ...(g.items || [])]),
    ...(r.steps || []), ...(r.notes || []), ...sentences(r.transcript),
  ].filter(Boolean);

  /** The vocabulary: the built-in phrases (1 each) and every recipe in the book (3 each). */
  function buildIndex(recipes) {
    const idx = emptyIndex();
    for (const l of LEXICON) addLine(idx, l, 1);
    for (const r of recipes || []) for (const l of recipeLines(r)) addLine(idx, l, 3);
    return idx;
  }

  const hasPrefixLetters = (nt, k) => [...nt.slice(0, k)].every(c => PREFIX_LETTERS.includes(c));

  /**
   * What to offer at the caret. Returns { start, end, token, words }: `words` replace text[start..end] (the word before the
   * caret; start = end when the caret follows a space). Nothing is offered inside a word, with a selection, for a word under two
   * letters, or for anything with a digit.
   * @param opts { limit = 5 }
   */
  function suggest(idx, text, caret, { limit = 5 } = {}) {
    const none = { start: caret, end: caret, token: '', words: [] };
    text = String(text || '');
    if (!Number.isInteger(caret) || caret < 0 || caret > text.length) return none;
    if (caret < text.length && new RegExp('[' + CH + ']').test(text[caret])) return none; // the caret is inside a word
    const before = text.slice(0, caret);
    let token = (AT_END.exec(before) || [''])[0], start = caret - token.length;
    const lead = /^["'׳״־-]+/.exec(token);
    if (lead) { token = token.slice(lead[0].length); start += lead[0].length; }
    const prevMatch = PREV_WORD.exec(token ? before.slice(0, start) : before);
    const prev = prevMatch ? norm(stripPoints(prevMatch[1]).replace(EDGE, '')) : '';

    // the words of this very text count too, without the word being typed
    const self = emptyIndex();
    for (const l of (text.slice(0, start) + ' ' + text.slice(caret)).split('\n')) addLine(self, l, 2);

    const followers = (key) => {
      const out = new Map();
      for (const m of [idx.next.get(key), self.next.get(key)]) if (m) for (const [k, n] of m) out.set(k, (out.get(k) || 0) + n);
      return out;
    };
    const prevKeys = prev ? [prev, ...(prev.length > 3 && PREFIX_LETTERS.includes(prev[0]) ? [prev.slice(1)] : [])] : [];
    const follow = new Map();
    for (const k of prevKeys) for (const [w, n] of followers(k)) follow.set(w, Math.max(follow.get(w) || 0, n));
    const display = (key) => { const a = idx.words.get(key), b = self.words.get(key); return (a && (!b || a.best >= b.best) ? a : b).word; };

    if (!token) { // after a finished word: what followed it before
      if (!prev) return none;
      const words = [...follow].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, limit).map(([k]) => display(k));
      return { start: caret, end: caret, token: '', words };
    }

    const nt = norm(token);
    if (nt.length < 2 || /\d/.test(token)) return { ...none, start, token };
    const forms = [{ prefix: '', rest: nt }];
    for (let k = 1; k <= 2; k++) if (nt.length - k >= 2 && hasPrefixLetters(nt, k)) forms.push({ prefix: token.slice(0, k), rest: nt.slice(k) });

    const found = new Map(); // suggestion -> score
    const keys = new Set([...idx.words.keys(), ...self.words.keys()]);
    for (const f of forms) {
      for (const key of keys) {
        if (key === f.rest || !key.startsWith(f.rest)) continue;
        const n = ((idx.words.get(key) || {}).n || 0) + ((self.words.get(key) || {}).n || 0);
        const score = (n + 8 * (follow.get(key) || 0)) * (f.prefix ? 0.6 : 1);
        const word = f.prefix + display(key);
        if (norm(word) === nt) continue;
        if (!found.has(word) || found.get(word) < score) found.set(word, score);
      }
    }
    const words = [...found].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([w]) => w);
    return { start, end: caret, token, words };
  }

  /** The text and caret after the person picks `word` for text[start..caret]: the word, then a space (reused when one follows). */
  function applyCompletion(text, caret, word, start) {
    const rest = text.slice(caret);
    const space = rest[0] === ' ' ? '' : ' ';
    return { text: text.slice(0, start) + word + space + rest, caret: start + word.length + 1 };
  }

  return { LEXICON, tokenize, buildIndex, suggest, applyCompletion };
});
