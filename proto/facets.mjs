// Q1/Q2: a stronger model writes 1-3 short facet queries (optionally after reading the skill map's
// table of contents); BM25 ranks each, and reciprocal-rank fusion merges them.
// usage: SET= | SET=2   TOC=0|1   MODEL=sonnet   node facets.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = (f) => new URL(f, import.meta.url);
const SET = process.env.SET ?? '';
const TOC = process.env.TOC === '1';
const MODEL = process.env.MODEL ?? 'sonnet';
const cands = JSON.parse(readFileSync(here(`./candidates${SET}.local.json`)));
const gold = JSON.parse(readFileSync(here(`./gold${SET}.local.json`)));
const toc = TOC ? readFileSync(here('./toc.local.md'), 'utf8') : '';

const ASK = (task) => `A coding agent received the message below from its user. Before it starts, it searches a catalog of installed agent skills for ones that would help with WHAT is being made or changed (a domain, artifact, tool or platform). Process skills (planning, debugging, review) are chosen separately; ignore them.
${TOC ? `\nThe catalog's table of contents:\n${toc}\n` : ''}
Write 1 to 3 short search queries (3-8 words each), one per distinct need, using the words the skills themselves would use. If the message is chit-chat, a yes/no, a status check, or needs no domain help, reply NONE. Reply with one query per line and nothing else.

MESSAGE:
${task.slice(0, 1500)}`;

async function facets(task) {
  const p = run('claude', ['-p', '--model', MODEL, '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'], { timeout: 120000 });
  p.child.stdin.end(ASK(task));
  return (await p).stdout.trim().split('\n').map((l) => l.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean);
}

const file = here(`./facets${SET}-${MODEL}-toc${TOC ? 1 : 0}.local.json`);
const cache = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
const todo = gold.filter((g) => !(g.i in cache));
const t0 = Date.now();
for (let n = 0; n < todo.length; n += 6) {
  await Promise.all(todo.slice(n, n + 6).map(async (g) => (cache[g.i] = await facets(cands[g.i].prompt).catch(() => []))));
  writeFileSync(file, JSON.stringify(cache, null, 1));
}
console.log(`wrote facets for ${todo.length} in ${Math.round((Date.now() - t0) / 1000)}s -> ${file.pathname.split('/').pop()}`);
