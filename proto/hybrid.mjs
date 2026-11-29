// C: the flow the real agent will run. Candidates = skills named from the map + BM25 hits for its
// facet queries; the model then reads their full descriptions and keeps at most 2.
// usage: SET= | SET=2  MODEL=sonnet  node hybrid.mjs   (needs picks and facets files for the set)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildIndex } from '../src/bm25.mjs';

const run = promisify(execFile);
const here = (f) => new URL(f, import.meta.url);
const SET = process.env.SET ?? '';
const MODEL = process.env.MODEL ?? 'sonnet';
const catalog = JSON.parse(readFileSync(here('./catalog.json')));
const byId = new Map(catalog.map((s) => [s.id, s]));
const cands = JSON.parse(readFileSync(here(`./candidates${SET}.local.json`)));
const gold = JSON.parse(readFileSync(here(`./gold${SET}.local.json`)));
const picks = JSON.parse(readFileSync(here(`./picks${SET}-${MODEL}.local.json`)));
const facets = JSON.parse(readFileSync(here(`./facets${SET}-${MODEL}-toc0.local.json`)));
const search = buildIndex(catalog);

export function candidates(i) {
  const out = new Set((picks[i]?.skills ?? []).filter((id) => byId.has(id)));
  const f = facets[i] ?? [];
  if (f.length && !/^NONE\b/i.test(f[0])) for (const q of f) for (const r of search(q, 4)) out.add(r.id);
  return [...out].slice(0, 12);
}

const ASK = (task, ids) => `A coding agent received the message below. These installed skills might help with WHAT is being made or changed. Keep only the ones that would clearly improve the work; most messages need 0 or 1, never more than 2. A skill that is merely related is noise. Reply with only a JSON array of ids, best first, or [].

MESSAGE:
${task.slice(0, 1500)}

CANDIDATES:
${ids.map((id) => `- ${id}: ${byId.get(id).description.slice(0, 500)}`).join('\n')}`;

async function choose(task, ids) {
  if (!ids.length) return [];
  const p = run('claude', ['-p', '--model', MODEL, '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'], { timeout: 120000 });
  p.child.stdin.end(ASK(task, ids));
  const out = (await p).stdout;
  const ok = new Set(ids);
  return JSON.parse(out.slice(out.indexOf('['), out.lastIndexOf(']') + 1)).filter((id) => ok.has(id)).slice(0, 2);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = here(`./hybrid${SET}-${MODEL}.local.json`);
  const cache = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
  const todo = gold.filter((g) => !(g.i in cache));
  const t0 = Date.now();
  for (let n = 0; n < todo.length; n += 6) {
    await Promise.all(todo.slice(n, n + 6).map(async (g) => (cache[g.i] = { skills: await choose(cands[g.i].prompt, candidates(g.i)).catch(() => []) })));
    writeFileSync(file, JSON.stringify(cache, null, 1));
  }
  console.log(`hybrid for ${todo.length} in ${Math.round((Date.now() - t0) / 1000)}s`);
}
