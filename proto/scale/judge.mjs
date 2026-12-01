// Blind rating and scoring across every arm and catalog size.
//   node judge.mjs prep    pool each message's kept skills from arm-<name>-<n>.json (any name, all sizes), shuffled, unlabeled
//   SET=tune reads and writes data-tune/ and uses the tuning set; default is the held-out set and data/.
//   node judge.mjs run     one Opus rater per message (resumable; JUDGE_MODEL=opus)  -> data/ratings.json
//   node judge.mjs score   per arm x size table, plus the flat-708 rerun vs the stored 2026-11-29 run
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { data, out, OUT, SET, priv, readJson, writeJson, loadMessages, ask, parseObj, runCached, srcMod } from './lib.mjs';

const cmd = process.argv[2];
const JUDGE_MODEL = process.env.JUDGE_MODEL ?? 'opus';
const armFiles = () => readdirSync(OUT).map((f) => f.match(/^arm-(.+)-(\d+)\.json$/)).filter(Boolean).map((m) => ({ arm: m[1], n: Number(m[2]), file: out(m[0]) })).sort((a, b) => a.n - b.n || a.arm.localeCompare(b.arm));

let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function allDescriptions() {
  const out = new Map();
  for (const f of readdirSync(data('.')).filter((f) => /^catalog-\d+\.json$/.test(f))) for (const s of readJson(data(f))) if (!out.has(s.id)) out.set(s.id, s.description);
  return out;
}

const PROMPT = (message, skills) => `A coding agent received the message below from its user. Rate each installed skill listed for that message.

useful = would clearly improve the work on what the message is making or changing
ok = relevant but not needed
noise = not relevant

Rate on what is being made or changed, not on how the agent works. Reply with only a JSON object mapping every skill id to "useful", "ok" or "noise".

MESSAGE:
${message.slice(0, 1500)}

SKILLS:
${skills.map((s) => `- ${s.id}: ${s.description}`).join('\n')}`;

if (cmd === 'prep') {
  const { cands, gold } = loadMessages();
  const desc = allDescriptions();
  const pool = new Map();
  for (const { file } of armFiles()) for (const [i, r] of Object.entries(readJson(file))) for (const id of r.kept ?? []) (pool.get(i) ?? pool.set(i, new Set()).get(i)).add(id);
  const items = gold.filter((g) => pool.has(String(g.i))).map((g) => ({
    i: g.i, message: cands[g.i].prompt,
    skills: [...pool.get(String(g.i))].sort(() => rand() - 0.5).map((id) => ({ id, description: (desc.get(id) ?? '').slice(0, 400) })),
  }));
  writeJson(out('judge-input.json'), items);
  console.log(`${items.length} messages, ${items.reduce((n, x) => n + x.skills.length, 0)} skill ratings needed -> judge-input.json in the output dir`);
}

if (cmd === 'run') {
  const items = readJson(out('judge-input.json'));
  const byKey = new Map(items.map((x) => [String(x.i), x]));
  await runCached(out('ratings.json'), [...byKey.keys()], async (k) => {
    const x = byKey.get(k);
    const r = await ask(PROMPT(x.message, x.skills), { model: JUDGE_MODEL, timeout: 300000 });
    if (r.err) return { err: r.err };
    const o = parseObj(r.text);
    if (!o || x.skills.some((s) => !['useful', 'ok', 'noise'].includes(o[s.id]))) return { err: 'unparseable' };
    return { labels: Object.fromEntries(x.skills.map((s) => [s.id, o[s.id]])) };
  }, { label: 'rate' });
}

if (cmd === 'score') {
  const { gold } = loadMessages();
  const R = readJson(out('ratings.json'));
  const label = (i, id) => R[String(i)]?.labels?.[id] ?? null;
  const runs = armFiles().map((a) => ({ ...a, res: readJson(a.file) }));
  const anyUseful = new Set();
  for (const r of runs) for (const [i, v] of Object.entries(r.res)) if ((v.kept ?? []).some((id) => label(i, id) === 'useful')) anyUseful.add(i);
  const groupsFor = new Map();
  const { duplicateGroups } = await srcMod('dupes');
  const expander = (n) => {
    if (!groupsFor.has(n)) {
      const twin = new Map();
      for (const g of duplicateGroups(readJson(data(`catalog-${n}.json`)))) for (const id of g) twin.set(id, g);
      groupsFor.set(n, (ids) => new Set(ids.flatMap((id) => twin.get(id) ?? [id])));
    }
    return groupsFor.get(n);
  };
  const domain = new Map(gold.map((g) => [String(g.i), g.domain]));
  const rows = [];
  for (const r of runs) {
    const expand = expander(r.n);
    const keys = Object.keys(r.res);
    let found = 0, over = 0, useful = 0, okc = 0, noise = 0, kept = 0, unrated = 0, quietRight = 0, quietTotal = 0, goldHit = 0, goldTotal = 0, chars = 0, tokens = 0, calls = 0, errs = 0;
    const errKinds = {};
    for (const i of keys) {
      const v = r.res[i];
      if (v.err) { errs++; errKinds[v.err] = (errKinds[v.err] ?? 0) + 1; }
      const ids = v.kept ?? [];
      const labs = ids.map((id) => label(i, id));
      kept += ids.length;
      useful += labs.filter((x) => x === 'useful').length;
      okc += labs.filter((x) => x === 'ok').length;
      noise += labs.filter((x) => x === 'noise').length;
      unrated += labs.filter((x) => x === null).length;
      if (labs.includes('useful')) found++;
      if (anyUseful.has(i)) over++;
      else { quietTotal++; if (!ids.length) quietRight++; }
      const dom = domain.get(i) ?? [];
      if (dom.length) { goldTotal++; const want = expand(dom); if (expand(ids).size && ids.some((id) => want.has(id))) goldHit++; }
      chars += (v.chars?.map ?? 0) + (v.chars?.find ?? 0);
      tokens += r.arm === 'native' ? v.firstTurnTokens ?? 0 : ((v.chars?.map ?? 0) + (v.chars?.find ?? 0)) / 4;
      calls += v.calls ?? 0;
    }
    const m = keys.length || 1;
    const pct = (a) => `${Math.round((100 * a) / (kept || 1))}%`;
    rows.push({
      arm: r.arm, size: r.n, msgs: keys.length,
      foundUseful: `${found}/${over}`,
      'useful/ok/noise': `${pct(useful)}/${pct(okc)}/${pct(noise)}`,
      noisePerMsg: +(noise / m).toFixed(2), keptPerMsg: +(kept / m).toFixed(2),
      quiet: `${quietRight}/${quietTotal}`, goldHit: `${goldHit}/${goldTotal}`,
      tokensRead: Math.round(tokens / m), callsPerLookup: +(calls / m).toFixed(2),
      errors: errs ? JSON.stringify(errKinds) : 0, unrated,
    });
  }
  console.table(rows);
  console.log('foundUseful = messages with a kept skill rated useful / messages where any arm at any size kept a useful one. tokensRead: chars/4 for map views + find output; native = first-turn prompt tokens (system prompt and skill listing included).');

  // Noise floor: flat at 708 rerun vs the stored hybrid2 run.
  const rerun = SET === 'tune' ? null : runs.find((r) => r.arm === 'flat' && r.n === 708);
  if (rerun) {
    const stored = readJson(priv('hybrid2-sonnet.local.json'));
    const expand = expander(708);
    let same = 0, jac = 0, hitA = 0, hitB = 0, g = 0, n = 0;
    for (const [i, v] of Object.entries(rerun.res)) {
      if (v.err || !stored[i]) continue;
      n++;
      const A = new Set(v.kept), B = new Set(stored[i].skills ?? []);
      const u = new Set([...A, ...B]), x = [...A].filter((id) => B.has(id)).length;
      jac += u.size ? x / u.size : 1;
      if (A.size === B.size && x === A.size) same++;
      const dom = domain.get(i) ?? [];
      if (dom.length) { g++; const want = expand(dom); if ([...A].some((id) => want.has(id))) hitA++; if ([...B].some((id) => want.has(id))) hitB++; }
    }
    console.log(`replicate, flat 708 rerun vs stored 2026-11-29 hybrid2 on ${n} messages: gold hit ${hitA}/${g} vs ${hitB}/${g}; identical kept sets ${same}/${n}; mean kept-set overlap ${(jac / (n || 1)).toFixed(2)}`);
  }
}
