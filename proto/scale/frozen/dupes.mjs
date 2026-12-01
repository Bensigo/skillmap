// Group skills that do the same job, so the router can suggest one and name the rest as alternatives.
import { tokens, skillText } from './bm25.mjs';

const jaccard = (a, b) => {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

// "design-taste-frontend-v1" and "design-taste-frontend" are versions of one skill.
const base = (name) => name.replace(/[-_]v\d+$/, '');

export function duplicateGroups(skills, threshold = 0.6) {
  const sets = skills.map((s) => new Set(tokens(skillText(s))));
  const parent = skills.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      const sameBase = base(skills[i].name) === base(skills[j].name);
      if (sameBase || skills[i].hash === skills[j].hash || jaccard(sets[i], sets[j]) >= threshold) parent[find(j)] = find(i);
    }
  }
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
