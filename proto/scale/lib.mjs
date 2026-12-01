// Shared helpers for the scale bench: paths, a claude -p runner, a resumable per-item cache, an 8-wide pool.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const DATA = join(HERE, 'data');
// SET=tune reads the tuning set and writes outputs to data-tune/; catalogs, flat and tree maps always come from data/.
export const SET = process.env.SET === 'tune' ? 'tune' : 'test';
export const OUT = SET === 'tune' ? join(HERE, 'data-tune') : DATA;
export const REPO = join(HERE, '..', '..');
export const PRIV = process.env.PRIV_PROTO ?? '/Users/macbook/work/skillmap/proto';
mkdirSync(OUT, { recursive: true });

export const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
export const writeJson = (f, v) => {
  const tmp = `${f}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(v, null, 1));
  renameSync(tmp, f);
};
export const priv = (name) => join(PRIV, name);
export const data = (name) => join(DATA, name);
export const out = (name) => join(OUT, name);
export const loadCatalog = (n) => readJson(data(`catalog-${n}.json`));
// Same as isProcess in proto/bench.mjs (not imported: that module reads its inputs when loaded).
const isProcess = (id) =>
  /^(superpowers|pstack|feature-dev|code-review|claude-md-management):/.test(id) ||
  ['brainstorming', 'grill-me', 'diagnose', 'to-issues', 'code-review', 'security-review', 'deep-research', 'anthropic-skills:deep-research', 'tdd', 'bensigo-ai-workflow'].includes(id);

// Held-out set by default: gold entries are {i, domain[]}. SET=tune: the tuning set, whose gold is {i, gold[], why}
// with process skills mixed in, normalized here to {i, domain[]}.
export const loadMessages = () =>
  SET === 'tune'
    ? {
        cands: readJson(priv('candidates.local.json')),
        gold: readJson(priv('gold.local.json')).map((g) => ({ i: g.i, domain: g.gold.filter((id) => !isProcess(id)) })),
        facets: readJson(priv('facets-sonnet-toc0.local.json')),
      }
    : {
        cands: readJson(priv('candidates2.local.json')),
        gold: readJson(priv('gold2.local.json')),
        facets: readJson(priv('facets2-sonnet-toc0.local.json')),
      };

export const WIDTH = Number(process.env.WIDTH ?? 8);

// Run a command, optionally feeding stdin. Never throws: returns {out, err, code, timedOut, ms}.
export function runCmd(cmd, args, { input, cwd, timeout = 240000 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const p = spawn(cmd, args, { cwd, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = '', err = '', timedOut = false;
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, timeout);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { err += String(e); });
    p.on('close', (code) => { clearTimeout(timer); resolve({ out, err, code, timedOut, ms: Date.now() - t0 }); });
    if (input !== undefined) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}

export const CLAUDE_PLAIN = (model) => ['-p', '--model', model, '--tools', '', '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config'];

// One model call. Returns {text, ms, err} where err is null | 'timeout' | 'error'.
export async function ask(prompt, { model = 'sonnet', timeout = 240000 } = {}) {
  const r = await runCmd('claude', CLAUDE_PLAIN(model), { input: prompt, timeout });
  if (r.timedOut) return { text: '', ms: r.ms, err: 'timeout' };
  if (r.code !== 0 || !r.out.trim()) return { text: r.out, ms: r.ms, err: 'error', detail: r.err.slice(0, 200) };
  return { text: r.out, ms: r.ms, err: null };
}

export function parseObj(text, open = '{', close = '}') {
  const a = text.indexOf(open), b = text.lastIndexOf(close);
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}

// Words a stand-in agent must never see in our own prompt text.
const BANNED = /eval|test|judge|benchmark|score|candidate|arena|experiment|rubric/i;
export function organic(templateText) {
  const m = templateText.match(BANNED);
  if (m) throw new Error(`prompt template contains banned word "${m[0]}"`);
  return templateText;
}

// Resumable per-item cache. fn(key) returns a result object; it may set .err. Items whose cached result has
// .err are retried on the next run. Prints counts of errors by kind at the end.
export async function runCached(file, keys, fn, { label = '' } = {}) {
  const cache = existsSync(file) ? readJson(file) : {};
  const todo = keys.filter((k) => !(k in cache) || cache[k]?.err);
  const t0 = Date.now();
  let next = 0, done = 0;
  async function worker() {
    while (next < todo.length) {
      const k = todo[next++];
      try { cache[k] = await fn(k); } catch (e) { cache[k] = { err: 'error', detail: String(e).slice(0, 200) }; }
      writeJson(file, cache);
      if (++done % 10 === 0 || done === todo.length) process.stderr.write(`  ${label} ${done}/${todo.length}\n`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(WIDTH, todo.length) }, worker));
  const errs = {};
  for (const k of keys) if (cache[k]?.err) errs[cache[k].err] = (errs[cache[k].err] ?? 0) + 1;
  console.log(`${label}: ${keys.length} items, ${todo.length} run in ${Math.round((Date.now() - t0) / 1000)}s, errors ${JSON.stringify(errs)}`);
  return cache;
}

export function limited(gold) {
  const k = Number(process.env.LIMIT ?? 0);
  return k > 0 ? gold.slice(0, k) : gold;
}

// find / bm25 / dupes / map from the frozen 3a7ac32 copies (default) or the live src/ (LIVE_SRC=1).
export async function srcMod(name) {
  const dir = process.env.LIVE_SRC ? join(REPO, 'src') : join(HERE, 'frozen');
  return import(join(dir, `${name}.mjs`));
}

// One catalog's shared lookup structures, built once per process.
export async function toolkit(skills) {
  const { buildIndex } = await srcMod('bm25');
  const { duplicateGroups } = await srcMod('dupes');
  const { candidates } = await srcMod('find');
  return { skills, search: buildIndex(skills), groups: duplicateGroups(skills), candidates, byId: new Map(skills.map((s) => [s.id, s])) };
}

// What `skillmap find` would print for these rows (used to count what the agent read).
export function findText(rows) {
  return rows
    .map((r) => {
      const tags = [r.twins.length && `twins: ${r.twins.join(', ')}`, r.manualOnly && 'manual only', r.clients.length < 2 && `clients: ${r.clients.join(', ')}`].filter(Boolean);
      return [`### ${r.id}${tags.length ? ` (${tags.join('; ')})` : ''}`, r.path, r.description].join('\n');
    })
    .join('\n\n') + '\n';
}
