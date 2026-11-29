// Q3: the model reads the skill map (table of contents) and names sections and skills directly.
// usage: SET= | SET=2  MODEL=sonnet  node picks.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = (f) => new URL(f, import.meta.url);
const SET = process.env.SET ?? '';
const MODEL = process.env.MODEL ?? 'sonnet';
const cands = JSON.parse(readFileSync(here(`./candidates${SET}.local.json`)));
const gold = JSON.parse(readFileSync(here(`./gold${SET}.local.json`)));
const toc = readFileSync(here('./toc.local.md'), 'utf8');

const ASK = (task) => `A coding agent received the message below from its user. It has the installed skills listed in this map, grouped by section. Pick the skills that would materially help with WHAT is being made or changed (a domain, artifact, tool or platform). Process skills (planning, debugging, review, brainstorming) are chosen separately; ignore them.

SKILL MAP:
${toc}

Reply with only JSON: {"sections": ["up to 2 section names worth opening"], "skills": ["0 to 3 skill ids, best first"]}. Use {"sections": [], "skills": []} for chit-chat, a yes/no, a status check, or a message that needs no domain help.

MESSAGE:
${task.slice(0, 1500)}`;

async function pick(task) {
  const p = run('claude', ['-p', '--model', MODEL, '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'], { timeout: 180000 });
  p.child.stdin.end(ASK(task));
  const out = (await p).stdout;
  return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
}

const file = here(`./picks${SET}-${MODEL}.local.json`);
const cache = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
const todo = gold.filter((g) => !(g.i in cache));
const t0 = Date.now();
for (let n = 0; n < todo.length; n += 6) {
  await Promise.all(todo.slice(n, n + 6).map(async (g) => (cache[g.i] = await pick(cands[g.i].prompt).catch(() => null))));
  writeFileSync(file, JSON.stringify(cache, null, 1));
}
console.log(`picked for ${todo.length} in ${Math.round((Date.now() - t0) / 1000)}s`);
