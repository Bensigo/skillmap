import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateGroups } from '../src/dupes.mjs';
import { tokens, skillText } from '../src/bm25.mjs';

const skill = (i, description) => ({ id: `sk${i}`, name: `sk${i}`, description, hash: `h${i}`, clients: ['claude'] });
const norm = (groups) => groups.map((g) => [...g].sort().join('|')).sort();

function allPairs(skills, threshold) {
  const sets = skills.map((s) => new Set(tokens(skillText(s))));
  const parent = skills.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < skills.length; i++) {
    for (let j = i + 1; j < skills.length; j++) {
      let inter = 0;
      for (const t of sets[i]) if (sets[j].has(t)) inter++;
      if (inter / (sets[i].size + sets[j].size - inter || 1) >= threshold) parent[find(j)] = find(i);
    }
  }
  const groups = new Map();
  skills.forEach((s, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), s.id]));
  return [...groups.values()].filter((g) => g.length > 1);
}

test('skills whose shared words are all common still group', () => {
  const common = Array.from({ length: 10 }, (_, i) => `cmn${i}x`).join(' ');
  const skills = Array.from({ length: 60 }, (_, i) => skill(i, `${common} uniq${i}x`));
  const groups = duplicateGroups(skills);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].length, 60);
});

test('groups equal the all-pairs groups on random skills at several thresholds', () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const vocab = Array.from({ length: 40 }, (_, i) => `voc${i}x`);
  const skills = Array.from({ length: 150 }, (_, i) => skill(i, Array.from({ length: 4 + Math.floor(rnd() * 12) }, () => vocab[Math.floor(rnd() * vocab.length)]).join(' ')));
  for (const t of [0.5, 0.6, 0.8]) assert.deepEqual(norm(duplicateGroups(skills, t)), norm(allPairs(skills, t)), `threshold ${t}`);
});
