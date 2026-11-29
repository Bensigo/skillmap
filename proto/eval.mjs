// Score each matcher against the judge's gold labels.
// usage: node eval.mjs bm25 | haiku | sonnet | qwen  [limit]
import { readFileSync, writeFileSync } from 'node:fs';
import { buildIndex } from '../src/bm25.mjs';
import { claudeRerank, ollamaRerank } from './rerank.mjs';
import { duplicateGroups } from '../src/dupes.mjs';

const method = process.argv[2] ?? 'bm25';
const limit = Number(process.argv[3] ?? 999);
const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url)));
const cands = JSON.parse(readFileSync(new URL('./candidates.local.json', import.meta.url)));
const gold = JSON.parse(readFileSync(new URL('./gold.local.json', import.meta.url)));
const byId = new Map(catalog.map((s) => [s.id, s]));
const search = buildIndex(catalog);
// A duplicate copy of a gold skill counts as the gold skill.
const twin = new Map();
for (const g of duplicateGroups(catalog)) for (const id of g) twin.set(id, g);
const expand = (ids) => new Set(ids.flatMap((id) => twin.get(id) ?? [id]));

const rerankers = {
  haiku: claudeRerank('haiku'),
  sonnet: claudeRerank('sonnet'),
  qwen: ollamaRerank('qwen3:4b'),
};

const SHORTLIST = Number(process.env.K ?? 30);
let hit1 = 0, hit3 = 0, recall30 = 0, labeled = 0, noneRight = 0, noneTotal = 0, ms = 0;
const rows = [];
for (const g of gold.slice(0, limit)) {
  const task = cands[g.i].prompt;
  const t0 = Date.now();
  const shortlist = SHORTLIST >= 1000 ? catalog.map((x) => ({ id: x.id })) : search(task, SHORTLIST);
  const picks = method === 'bm25' ? shortlist.slice(0, 3).map((c) => c.id) : rerankers[method](task, shortlist, byId);
  ms += Date.now() - t0;
  const want = expand(g.gold);
  if (want.size) {
    labeled++;
    if (want.has(picks[0])) hit1++;
    if (picks.some((p) => want.has(p))) hit3++;
    if (shortlist.some((c) => want.has(c.id))) recall30++;
  } else {
    noneTotal++;
    if (picks.length === 0) noneRight++;
  }
  rows.push({ i: g.i, gold: g.gold, picks });
}
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');
const report = {
  method,
  labeled,
  top1: pct(hit1, labeled),
  top3: pct(hit3, labeled),
  shortlistRecall: pct(recall30, labeled),
  noneCorrect: `${noneRight}/${noneTotal}`,
  avgMs: Math.round(ms / rows.length),
};
console.log(JSON.stringify(report));
writeFileSync(new URL(`./result-${method}-k${SHORTLIST}.local.json`, import.meta.url), JSON.stringify({ report, rows }, null, 1));
