import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { data, loadCatalog, loadMessages, limited, runCmd, runCached, usage } from './lib.mjs';

const USAGE = `N=<catalog size> node native.mjs
Reads N (required), MODEL (default sonnet), FORCE (set to rebuild the native-<N> skill folder even when it exists), LIMIT (run only the first k messages), SET (tune or test, default test), WIDTH (parallel calls, default 8).`;

const N = process.env.N;
const MODEL = process.env.MODEL ?? 'sonnet';
const dirOf = (n) => data(`native-${n}`);

const DROPPED_KEYS = /^(hooks|allowed-tools)\s*:/;

export function safeSkillText(text, safe) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const lines = [];
  let dropping = false;
  for (const line of m[1].split(/\r?\n/)) {
    if (DROPPED_KEYS.test(line)) dropping = true;
    else if (dropping && /^(\s|-)/.test(line)) continue;
    else dropping = false;
    if (!dropping) lines.push(line);
  }
  const front = lines.join('\n');
  const fm = /^name:.*$/m.test(front) ? front.replace(/^name:.*$/m, `name: ${safe}`) : `name: ${safe}\n${front}`;
  const body = text.slice(m[0].length).split(/\r?\n/).filter((line) => !line.trimStart().startsWith('!`')).join('\n');
  return `---\n${fm}\n---${body}`;
}

export function buildFolder(n, catalog) {
  const root = dirOf(n);
  if (existsSync(join(root, 'names.json')) && !process.env.FORCE) return JSON.parse(readFileSync(join(root, 'names.json'), 'utf8'));
  rmSync(root, { recursive: true, force: true });
  const names = {};
  const used = new Set();
  for (const s of catalog) {
    let safe = s.id.toLowerCase().replace(/:/g, '-').replace(/[^a-z0-9._-]/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 60) || 'skill';
    for (let k = 2; used.has(safe); k++) safe = `${safe.replace(/-\d+$/, '')}-${k}`;
    used.add(safe);
    names[safe] = s.id;
    let text;
    try { text = readFileSync(join(s.path, 'SKILL.md'), 'utf8'); } catch { continue; }
    const out = safeSkillText(text, safe);
    if (out === null) continue;
    mkdirSync(join(root, '.claude/skills', safe), { recursive: true });
    writeFileSync(join(root, '.claude/skills', safe, 'SKILL.md'), out);
  }
  mkdirSync(join(root, '.claude'), { recursive: true });
  writeFileSync(join(root, '.claude/settings.json'), JSON.stringify({ disableAllHooks: true }));
  writeFileSync(join(root, 'names.json'), JSON.stringify(names, null, 1));
  return names;
}

const ARGS = ['-p', '--model', MODEL, '--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence', '--tools', 'Skill,Read,Glob,Grep', '--max-turns', '3', '--output-format', 'stream-json', '--verbose'];

export function parseStream(out, names, catalogIds) {
  let initSkills = null, firstTurnTokens = null, result = null;
  const turnIds = new Set();
  const invoked = [];
  for (const line of out.split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'system' && e.subtype === 'init') initSkills = (e.skills ?? []).length;
    if (e.type === 'assistant') {
      turnIds.add(e.message?.id ?? turnIds.size);
      const u = e.message?.usage;
      if (firstTurnTokens === null && u) firstTurnTokens = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      for (const b of e.message?.content ?? []) if (b.type === 'tool_use' && b.name === 'Skill') invoked.push(String(b.input?.skill ?? b.input?.name ?? ''));
    }
    if (e.type === 'result') result = e;
  }
  const ids = [], bundled = [];
  for (const nm of invoked) {
    const id = names[nm] ?? names[nm.split(':').pop()];
    if (id && catalogIds.has(id)) ids.push(id); else bundled.push(nm);
  }
  const kept = [...new Set(ids)].slice(0, 2);
  return { initSkills, invoked, shown: [...new Set(ids)], kept, bundled, firstTurnTokens, calls: turnIds.size, resultSubtype: result?.subtype ?? null, costUsd: result?.total_cost_usd ?? null };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!N) usage(USAGE);
  const catalog = loadCatalog(N);
  const names = buildFolder(N, catalog);
  const ids = new Set(catalog.map((s) => s.id));
  const { cands, gold } = loadMessages();
  const keys = limited(gold).map((g) => String(g.i));
  await runCached(data(`arm-native-${N}.json`), keys, async (k) => {
    const r = await runCmd('claude', [...ARGS, '--', cands[k].prompt], { cwd: dirOf(N), timeout: 300000 });
    if (r.timedOut) return { err: 'timeout', ms: r.ms };
    const out = parseStream(r.out, names, ids);
    if (out.initSkills === null) return { err: r.code === 0 ? 'unparseable' : 'error', ms: r.ms, detail: (r.err || r.out).slice(0, 200) };
    return { ...out, ms: r.ms, err: null };
  }, { label: `native-${N}` });
}
