// Group skills that do the same job, so the router can suggest one and name the rest as alternatives.
import { tokens, skillText } from './bm25.mjs';

const jaccard = (a, b) => {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

// "design-taste-frontend-v1" and "design-taste-frontend" are versions of one skill.
const base = (name) => name.replace(/[-_]v\d+$/, '');

// A token this common cannot make two skills twins on its own, so it is not used to pick pairs to compare.
const MAX_DF = 50;

export function duplicateGroups(skills, threshold = 0.6) {
  const sets = skills.map((s) => new Set(tokens(skillText(s))));
  const parent = skills.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => void (parent[find(j)] = find(i));

  // Same base name or same file hash: twins without comparing text.
  for (const key of [(s) => base(s.name), (s) => s.hash]) {
    const first = new Map();
    skills.forEach((s, i) => (first.has(key(s)) ? union(first.get(key(s)), i) : first.set(key(s), i)));
  }

  // Similar text: compare only pairs that share a token seen in at most MAX_DF skills.
  const posting = new Map();
  sets.forEach((set, i) => {
    for (const t of set) posting.set(t, [...(posting.get(t) ?? []), i]);
  });
  const rare = [...posting.values()].filter((p) => p.length > 1 && p.length <= MAX_DF);
  const peers = skills.map(() => new Set());
  for (const p of rare) for (let a = 0; a < p.length; a++) for (let b = a + 1; b < p.length; b++) peers[p[a]].add(p[b]);
  peers.forEach((js, i) => {
    for (const j of js) if (jaccard(sets[i], sets[j]) >= threshold) union(i, j);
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
