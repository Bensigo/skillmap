// Score facet-query files: BM25 per facet, reciprocal-rank fusion, then recall@k and noise.
import { readFileSync } from 'node:fs';
import { catalog, split } from './bench.mjs';
import { buildIndex } from '../src/bm25.mjs';
const s = buildIndex(catalog);
export function fused(facets, k, depth = 20) {
  const acc = new Map();
  for (const f of facets) s(f, depth).forEach((r, rank) => acc.set(r.id, (acc.get(r.id) ?? 0) + 1 / (10 + rank)));
  return [...acc].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, score]) => ({ id, score }));
}
if (import.meta.url === `file://${process.argv[1]}`) {
const [file, sp = 'tune'] = process.argv.slice(2);
const F = JSON.parse(readFileSync(new URL(file, import.meta.url)));
const rows = split(sp);
const isNone = (f) => !f?.length || /^NONE\b/i.test(f[0]);
const lab = rows.filter((r) => r.want.size), nones = rows.filter((r) => r.none);
const out = { n: lab.length };
for (const k of [1, 3, 5, 8]) out[`r@${k}`] = Math.round((100 * lab.filter((r) => !isNone(F[r.i]) && fused(F[r.i], k).some((x) => r.want.has(x.id))).length) / lab.length);
out.abstain = `${nones.filter((r) => isNone(F[r.i])).length}/${nones.length}`;
out.wronglyNone = `${lab.filter((r) => isNone(F[r.i])).length}/${lab.length}`;
console.log(file, sp, JSON.stringify(out));
}
