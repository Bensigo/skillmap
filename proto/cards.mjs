// E2: a model reads each skill once and writes a capability card in user words.
// Cards are cached by skill hash, so only new or changed skills cost a call.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const MODEL = process.env.CARD_MODEL ?? 'haiku';
const file = new URL(`./cards-${MODEL}.local.json`, import.meta.url);
const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url)));
const cards = existsSync(file) ? JSON.parse(readFileSync(file)) : {};

const excerpt = (s) =>
  readFileSync(join(s.path, 'SKILL.md'), 'utf8').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').slice(0, 1800);

const ASK = (batch) => `For each agent skill below, write a capability card. Reply with only a JSON object keyed by skill id:
{"<id>": {"kind": "domain" | "process" | "reference", "requests": ["6 to 10 short requests a user would type when this skill is the right tool, in plain everyday words, varied"], "terms": "15 to 25 space-separated keywords and synonyms for the subject matter"}}
"process" means it is about how to work (planning, debugging, review, brainstorming) whatever the subject. "reference" means it is a style guide or lookup with no task of its own. Otherwise "domain".

${batch.map((s) => `### ${s.id}\n${excerpt(s)}`).join('\n\n')}`;

async function card(batch) {
  const p = run('claude', ['-p', '--model', MODEL, '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'], { timeout: 240000, maxBuffer: 1 << 24 });
  p.child.stdin.end(ASK(batch));
  const out = (await p).stdout;
  const json = out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1);
  return JSON.parse(json);
}

const todo = catalog.filter((s) => cards[s.id]?.hash !== s.hash);
const batches = [];
for (let i = 0; i < todo.length; i += 12) batches.push(todo.slice(i, i + 12));
let done = 0, failed = 0;
const t0 = Date.now();
for (let i = 0; i < batches.length; i += 6) {
  await Promise.all(
    batches.slice(i, i + 6).map(async (b) => {
      try {
        const res = await card(b);
        for (const s of b) if (res[s.id]) (cards[s.id] = { ...res[s.id], hash: s.hash }), done++;
      } catch {
        failed += b.length;
      }
    }),
  );
  writeFileSync(file, JSON.stringify(cards, null, 1));
}
console.log(`carded ${done}, failed ${failed}, total ${Object.keys(cards).length}/${catalog.length} in ${Math.round((Date.now() - t0) / 1000)}s`);
