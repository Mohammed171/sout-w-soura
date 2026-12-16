/* Arabic-aware normalisation for search.
   Same rules as the studio ledger: alef forms, taa marbuta, alef maqsura,
   hamza carriers, diacritics and tatweel are folded, Arabic-Indic digits
   become ASCII, and everything that is not a letter or a digit becomes a
   space. Both the index and the query go through this, so a search for
   "ام كلثوم" finds "أم كلثوم" and "بليغ حمدى" finds "بليغ حمدي". */

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const BIDI = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

export function norm(input) {
  if (input == null) return '';
  let s = String(input).toLowerCase();
  s = s.replace(BIDI, '');
  s = s.replace(DIACRITICS, '');
  s = s.replace(/[\u0622\u0623\u0625\u0627\u0671\u0672\u0673]/g, '\u0627'); // alef
  s = s.replace(/\u0649/g, '\u064A');                                        // alef maqsura
  s = s.replace(/\u0629/g, '\u0647');                                        // taa marbuta
  s = s.replace(/\u0624/g, '\u0648');                                        // waw with hamza
  s = s.replace(/\u0626/g, '\u064A');                                        // yeh with hamza
  s = s.replace(/[\u0660-\u0669]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x0660 + 48));
  s = s.replace(/[\u06F0-\u06F9]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0x06F0 + 48));
  s = s.replace(/[^\p{L}\p{N}]+/gu, ' ');
  return s.trim();
}

export function tokens(input) {
  const n = norm(input);
  return n ? n.split(' ').filter(Boolean) : [];
}

/* A haystack keeps the normalised text and a space-stripped copy, so
   "عبدالوهاب" and "عبد الوهاب" both hit, in either direction. */
export function haystack(values) {
  const text = values.filter(Boolean).map(norm).join(' ');
  return { text, flat: text.replace(/ /g, '') };
}

export function match(hay, query) {
  const qs = tokens(query);
  if (!qs.length) return true;
  for (const q of qs) {
    if (hay.text.includes(q) || hay.flat.includes(q)) continue;
    return false;
  }
  return true;
}
