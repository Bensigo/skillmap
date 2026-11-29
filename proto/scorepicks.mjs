// Score direct map picks: hit = a gold skill named; section hit = a gold skill inside an opened section.
import { readFileSync } from 'node:fs';
import { split } from './bench.mjs';
const [file, sp = 'tune'] = process.argv.slice(2);
const P = JSON.parse(readFileSync(new URL(file, import.meta.url)));
const toc = readFileSync(new URL('./toc.local.md', import.meta.url), 'utf8');
const sections = new Map();
let cur = null;
for (const line of toc.split('\n')) {
  if (line.startsWith('## ')) cur = line.slice(3).split(' — ')[0].trim();
  else if (cur && line.trim()) sections.set(cur, line.split(',').map((x) => x.trim()).filter(Boolean));
}
const rows = split(sp);
const lab = rows.filter((r) => r.want.size), nones = rows.filter((r) => r.none);
const named = (p) => p?.skills ?? [];
const opened = (p) => (p?.sections ?? []).flatMap((s) => sections.get(s.split(' — ')[0].trim()) ?? []);
let hit1 = 0, hit3 = 0, secHit = 0, shown = 0, noise = 0, secSize = 0, failed = 0;
for (const r of lab) {
  const p = P[r.i];
  if (!p) failed++;
  const s = named(p);
  if (r.want.has(s[0])) hit1++;
  if (s.some((id) => r.want.has(id))) hit3++;
  const o = new Set([...s, ...opened(p)]);
  if ([...o].some((id) => r.want.has(id))) secHit++;
  shown += s.length;
  noise += s.filter((id) => !r.want.has(id)).length;
  secSize += o.size;
}
const pct = (a) => Math.round((100 * a) / lab.length);
console.log(file, sp, JSON.stringify({
  n: lab.length,
  'r@1': pct(hit1),
  'r@3': pct(hit3),
  sectionRecall: pct(secHit),
  avgShown: +(shown / lab.length).toFixed(1),
  avgNoise: +(noise / lab.length).toFixed(1),
  avgOpened: +(secSize / lab.length).toFixed(0),
  abstain: `${nones.filter((r) => !named(P[r.i]).length).length}/${nones.length}`,
  noneShown: +(nones.reduce((n, r) => n + named(P[r.i]).length, 0) / nones.length).toFixed(1),
  failed,
}));
