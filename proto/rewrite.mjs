// Experiment: a model writes the search query (as the main agent would), then BM25 ranks skills on it.
// usage: node rewrite.mjs   (writes rewrites.local.json, then scores)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildIndex } from '../src/bm25.mjs';
import { duplicateGroups } from '../src/dupes.mjs';

const run = promisify(execFile);
const here = (f) => new URL(f, import.meta.url);
const catalog = JSON.parse(readFileSync(here('./catalog.json')));
const SET = process.env.SET ?? '';
const cands = JSON.parse(readFileSync(here(`./candidates${SET}.local.json`)));
const gold = JSON.parse(readFileSync(here(`./gold${SET}.local.json`))).map((g) => ({ ...g, gold: g.gold ?? [...g.domain, ...g.process] }));

const ASK = (task) => `A coding agent is about to work on this message from its user. Write the search query it should run against a catalog of agent skills: 8 to 15 keywords naming the kind of work (domain, artifact, activity), e.g. "threejs water shader realistic ocean rendering" or "restate goal confirm understanding summary". If the message needs no skill (chit-chat, yes/no, status), reply NONE. Reply with only the query.

MESSAGE:
${task.slice(0, 1500)}`;

async function rewrite(task) {
  const child = run('claude', ['-p', '--model', 'haiku', '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'], { timeout: 90000 });
  child.child.stdin.end(ASK(task));
  return (await child).stdout.trim();
}

const cacheFile = here(`./rewrites${SET}.local.json`);
const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile)) : {};
const todo = gold.filter((g) => !(g.i in cache));
const t0 = Date.now();
for (let n = 0; n < todo.length; n += 6) {
  await Promise.all(todo.slice(n, n + 6).map(async (g) => (cache[g.i] = await rewrite(cands[g.i].prompt).catch(() => ''))));
  writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
}
if (todo.length) console.log(`rewrote ${todo.length} in ${Math.round((Date.now() - t0) / 1000)}s`);

const twin = new Map();
for (const d of duplicateGroups(catalog)) for (const id of d) twin.set(id, d);
const search = buildIndex(catalog);
for (const k of [3, 5, 10, 20]) {
  let hit = 0, lab = 0, noneOk = 0, none = 0;
  for (const g of gold) {
    const q = cache[g.i] ?? '';
    const isNone = !q || /^NONE\b/i.test(q);
    const res = isNone ? [] : search(q, k);
    if (g.gold.length) {
      lab++;
      const want = new Set(g.gold.flatMap((id) => twin.get(id) ?? [id]));
      if (res.some((r) => want.has(r.id))) hit++;
    } else {
      none++;
      if (isNone) noneOk++;
    }
  }
  console.log(`top${k}: ${Math.round((100 * hit) / lab)}% of ${lab} labeled; NONE correct ${noneOk}/${none}`);
}
