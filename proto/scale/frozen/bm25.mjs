const STOP = new Set('a an and are as at be by can do for from has have how i if in into is it its me my of on or our so that the this to use used uses using we what when where which with you your skill skills claude user users'.split(' '));

export function tokens(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => t.replace(/(ing|ed|es|s)$/, '') || t);
}

export function skillText(s) {
  const name = s.name.replace(/[-_:]/g, ' ');
  // The name carries the most signal, so it counts three times.
  return `${name} ${name} ${name} ${s.description} ${s.triggers ?? ''} ${s.headings ?? ''}`;
}

export function buildIndex(skills, { k1 = 1.4, b = 0.75 } = {}) {
  const docs = skills.map((s) => tokens(skillText(s)));
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const avg = docs.reduce((n, d) => n + d.length, 0) / docs.length;
  const N = docs.length;
  const tf = docs.map((d) => {
    const m = new Map();
    for (const t of d) m.set(t, (m.get(t) ?? 0) + 1);
    return m;
  });
  return function search(query, k = 10) {
    const q = [...new Set(tokens(query))];
    const scores = skills.map((s, i) => {
      let score = 0;
      for (const t of q) {
        const f = tf[i].get(t);
        if (!f) continue;
        const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
        score += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * docs[i].length) / avg));
      }
      return { id: s.id, score };
    });
    return scores.filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
  };
}
