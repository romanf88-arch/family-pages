// Finds people by name, in either alphabet and in any of the usual spellings, and by the words of their stories.
// Nothing here touches the page, so tests/search.test.mjs can check it without a browser.

// One form for the many ways a sound is written in names: kh, ch, and h; ei, ey, and e; c and k; w and v.
export function plain(text) {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’'`ʼ]/g, '')
    .replace(/[ьъ]/g, '').replace(/э/g, 'е')
    .replace(/kh|ch/g, 'h').replace(/sht/g, 'st').replace(/ph/g, 'f').replace(/ck|c/g, 'k').replace(/w/g, 'v').replace(/tz/g, 'ts')
    .replace(/[yj]/g, 'i').replace(/ie/g, 'i').replace(/ei/g, 'e').replace(/dt\b/g, 't')
    .replace(/(\p{L})\1/gu, '$1');
}
const words = (text) => plain(text).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// How many letters have to change, or trade places with the next one, to turn one word into another, up to a limit.
function apart(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  const d = [Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    d[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

const sentences = (text) => text.split(/(?<=[.!?”»])\s+(?=[\p{Lu}“«])/u);

// `list` has one entry for each person: { id, names: [..], texts: [..] }, with the texts in the reader's language.
export function makeSearch(list) {
  const index = list.map((p) => ({ id: p.id, names: p.names.map(words), texts: p.texts.flatMap(sentences).map((s) => ({ s, w: words(s) })) }));

  // Returns people whose name matches, then people whose story has the words, with the sentence that has them.
  return function search(query) {
    const q = words(query);
    if (!q.length || q.join('').length < 2) return { found: [], near: false };
    const named = index.map((p, i) => {
      const score = Math.max(...p.names.map((n) => (q.every((w) => n.some((x) => x.startsWith(w))) ? q.filter((w) => n.includes(w)).length * 2 + (n[0].startsWith(q[0]) ? 1 : 0) + 1 : 0)));
      return { id: p.id, score, i };
    }).filter((x) => x.score).sort((a, b) => b.score - a.score || a.i - b.i);
    const have = new Set(named.map((x) => x.id));
    // Russian words change at the end, so the last letter of a long word may differ.
    const stems = q.map((w) => (/[а-я]/.test(w) && w.length > 4 ? w.slice(0, -1) : w));
    const told = q.join('').length < 3 ? [] : index.filter((p) => !have.has(p.id)).map((p) => ({ id: p.id, line: p.texts.find(({ w }) => stems.every((s) => w.some((x) => x.startsWith(s))))?.s })).filter((x) => x.line);
    if (named.length || told.length) return { found: [...named.map(({ id }) => ({ id })), ...told], near: false };
    // Nothing fits, so look for names that are one or two letters away.
    const close = index.map((p, i) => ({ id: p.id, i, by: Math.min(...p.names.map((n) => Math.max(...q.map((w) => {
      const limit = w.length > 6 ? 2 : w.length > 3 ? 1 : 0;
      const d = Math.min(...n.map((x) => Math.min(apart(w, x, limit), apart(w, x.slice(0, w.length), limit))));
      return d > limit ? 99 : d;
    })))) })).filter((x) => x.by < 99).sort((a, b) => a.by - b.by || a.i - b.i);
    return { found: close.map(({ id }) => ({ id })), near: close.length > 0 };
  };
}
