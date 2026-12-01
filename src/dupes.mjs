// Group skills that do the same job, so the router can suggest one and name the rest as alternatives.
import { tokens, skillText } from './bm25.mjs';

const jaccard = (a, b) => {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

// "design-taste-frontend-v1" and "design-taste-frontend" are versions of one skill.
const base = (name) => name.replace(/[-_]v\d+$/, '');

const couldMatch = (list, other, threshold) => {
  const need = Math.ceil((threshold * (list.length + other.size)) / (1 + threshold) - 1e-9);
  if (Math.min(list.length, other.size) < threshold * Math.max(list.length, other.size) - 1e-9) return false;
  let matches = 0;
  for (let k = 0; k < list.length; k++) {
    if (other.has(list[k])) matches++;
    else if (matches + list.length - k - 1 < need) return false;
  }
  return matches >= need;
};

const prefixLength = (size, threshold) => size - Math.ceil(threshold * size - 1e-9) + 1;

export function duplicateGroups(skills, threshold = 0.6) {
  const sets = skills.map((s) => new Set(tokens(skillText(s))));
  const parent = skills.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => void (parent[find(j)] = find(i));

  for (const key of [(s) => base(s.name), (s) => s.hash]) {
    const first = new Map();
    skills.forEach((s, i) => (first.has(key(s)) ? union(first.get(key(s)), i) : first.set(key(s), i)));
  }

  const df = new Map();
  for (const set of sets) for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
  const rarerFirst = (x, y) => df.get(x) - df.get(y) || (x < y ? -1 : x > y ? 1 : 0);
  const ordered = sets.map((set) => [...set].sort(rarerFirst));
  const posting = new Map();
  const seenBy = new Int32Array(skills.length).fill(-1);
  ordered.forEach((list, i) => {
    for (const t of list.slice(0, prefixLength(list.length, threshold))) {
      for (const j of posting.get(t) ?? []) {
        if (seenBy[j] === i) continue;
        seenBy[j] = i;
        if (couldMatch(ordered[i], sets[j], threshold) && jaccard(sets[i], sets[j]) >= threshold) union(j, i);
      }
      if (posting.has(t)) posting.get(t).push(i);
      else posting.set(t, [i]);
    }
  });

  const groups = new Map();
  skills.forEach((s, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), s.id]);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { scan } = await import('./scan.mjs');
  const t = Number(process.argv[2] ?? 0.6);
  const groups = duplicateGroups(scan(), t);
  console.log(`${groups.length} duplicate groups at threshold ${t}`);
  for (const g of groups) console.log(' ', g.join('  ~  '));
}
