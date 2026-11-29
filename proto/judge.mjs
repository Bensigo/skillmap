// Blind judging on the held-out set. `prep` pools every method's picks per message, shuffled and
// unlabeled; a judge rates each skill; `score` maps ratings back to methods.
// usage: node judge.mjs prep | node judge.mjs score
import { readFileSync, writeFileSync } from 'node:fs';
import { buildIndex } from '../src/bm25.mjs';
import { fused } from './scorefacets.mjs';

const here = (f) => new URL(f, import.meta.url);
const read = (f) => JSON.parse(readFileSync(here(f)));
const catalog = read('./catalog.json');
const byId = new Map(catalog.map((s) => [s.id, s]));
const cands = read('./candidates2.local.json');
const gold = read('./gold2.local.json');
const facets = read('./facets2-sonnet-toc0.local.json');
const picks = read('./picks2-sonnet.local.json');
const hybrid = read('./hybrid2-sonnet.local.json');
const search = buildIndex(catalog);
const none = (f) => !f?.length || /^NONE\b/i.test(f[0]);

export const methods = {
  'keywords on message': (i) => search(cands[i].prompt, 3).map((r) => r.id),
  'sonnet queries + keywords': (i) => (none(facets[i]) ? [] : fused(facets[i], 3).map((r) => r.id)),
  'direct pick from map': (i) => (picks[i]?.skills ?? []).filter((id) => byId.has(id)).slice(0, 3),
  'hybrid (map + keywords, then choose)': (i) => hybrid[i]?.skills ?? [],
};

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

if (process.argv[2] === 'prep') {
  const items = gold.map((g) => {
    const ids = [...new Set(Object.values(methods).flatMap((m) => m(g.i)))].sort(() => rand() - 0.5);
    return { i: g.i, message: cands[g.i].prompt, skills: ids.map((id) => ({ id, description: byId.get(id).description.slice(0, 400) })) };
  });
  writeFileSync(here('./judge2-input.local.json'), JSON.stringify(items, null, 1));
  console.log(`${items.length} messages, ${items.reduce((n, x) => n + x.skills.length, 0)} skill ratings needed`);
}

if (process.argv[2] === 'score') {
  const R = read('./ratings2.local.json');
  const gotUseful = new Set(gold.filter((g) => Object.values(R[g.i] ?? {}).includes('useful')).map((g) => g.i));
  console.log(`messages where any method showed a useful skill: ${gotUseful.size}/${gold.length}`);
  for (const [name, m] of Object.entries(methods)) {
    let useful = 0, okc = 0, noise = 0, shown = 0, hitMsgs = 0, quietRight = 0, quietTotal = 0;
    for (const g of gold) {
      const ids = m(g.i);
      const r = ids.map((id) => R[g.i]?.[id] ?? 'noise');
      shown += ids.length;
      useful += r.filter((x) => x === 'useful').length;
      okc += r.filter((x) => x === 'ok').length;
      noise += r.filter((x) => x === 'noise').length;
      if (r.includes('useful')) hitMsgs++;
      if (!gotUseful.has(g.i)) {
        quietTotal++;
        if (!ids.length) quietRight++;
      }
    }
    console.log(
      name.padEnd(38),
      JSON.stringify({
        foundUseful: `${hitMsgs}/${gotUseful.size}`,
        perMessageShown: +(shown / gold.length).toFixed(2),
        noisePerMessage: +(noise / gold.length).toFixed(2),
        precision: `${Math.round((100 * useful) / (shown || 1))}% useful, ${Math.round((100 * okc) / (shown || 1))}% ok`,
        quietWhenNothingUseful: `${quietRight}/${quietTotal}`,
      }),
    );
  }
}
