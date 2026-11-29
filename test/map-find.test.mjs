import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { env, base, headings } from './helpers.mjs';

const writeMap = (t, text) => (mkdirSync(t.data, { recursive: true }), writeFileSync(t.mapFile, text));

test('map with no map.md lists everything as unsorted and points at sort', () => {
  const t = env();
  base(t);
  const r = t.run('map');
  assert.equal(r.code, 0);
  assert.match(r.out, /## New, not yet sorted/);
  assert.match(r.out, /ocean-water/);
  assert.match(r.out.trim().split('\n').pop(), /skillmap sort/);
});

test('map hides uninstalled ids, shows new skills as unsorted, collapses twins', () => {
  const t = env();
  base(t);
  writeMap(t, '## Web — pages and motion\nghost-skill, gsap-scroll, design-taste-frontend, design-taste-frontend-v1\n\n## Ghosts — nothing here\nlong-gone\n');
  const r = t.run('map');
  assert.equal(r.code, 0);
  assert.doesNotMatch(r.out, /ghost-skill|long-gone|Ghosts/);
  assert.match(r.out, /## Web — pages and motion\ngsap-scroll, design-taste-frontend\n/);
  assert.doesNotMatch(r.out, /design-taste-frontend-v1/);
  const unsorted = r.out.split('## New, not yet sorted')[1];
  assert.match(unsorted, /ocean-water/);
  assert.match(unsorted, /railway-deploy/);
  assert.doesNotMatch(unsorted, /gsap-scroll/);
});

test('find unions --id and facet hits and describes each', () => {
  const t = env();
  base(t);
  const r = t.run('find', '--id', 'railway-deploy', 'scroll storytelling');
  assert.equal(r.code, 0);
  const ids = headings(r.out);
  assert.ok(ids.includes('railway-deploy') && ids.includes('gsap-scroll'), r.out);
  assert.match(r.out, /\/gsap-scroll\/SKILL\.md/);
  assert.match(r.out, /Animate scroll driven/);
  assert.doesNotMatch(r.out, /feedback:/);
});

test('find marks twins and manual-only skills', () => {
  const t = env();
  base(t);
  const r = t.run('find', '--id', 'design-taste-frontend-v1', '--id', 'secret-tool');
  const ids = headings(r.out);
  assert.deepEqual(ids, ['design-taste-frontend', 'secret-tool']);
  assert.match(r.out, /### design-taste-frontend \(twins: design-taste-frontend-v1; clients: claude\)\n/);
  assert.match(r.out, /### secret-tool \(manual only; clients: claude\)\n/);
});

test('find skips unknown ids on stderr and still succeeds', () => {
  const t = env();
  base(t);
  const r = t.run('find', '--id', 'nope', '--id', 'ocean-water');
  assert.equal(r.code, 0);
  assert.match(r.err, /nope/);
  assert.deepEqual(headings(r.out), ['ocean-water']);
});

test('find caps at 12', () => {
  const t = env();
  for (let i = 1; i <= 20; i++) t.addSkill(`gizmo-${i}`, `gizmo w${i}a w${i}b w${i}c w${i}d w${i}e w${i}f`);
  const args = [];
  for (let i = 1; i <= 12; i++) args.push('--id', `gizmo-${i}`);
  const r = t.run('find', ...args, 'gizmo w19a w18a w17a w16a');
  assert.equal(headings(r.out).length, 12);
});

test('find with no id and no facet is a usage error', () => {
  const t = env();
  base(t);
  assert.equal(t.run('find').code, 2);
});

const chart = (t) => {
  t.addSkill('chart-alpha', 'Render sales dashboard chart plots with alpha palette');
  t.addSkill('chart-beta', 'Render sales dashboard chart graphs with beta palette');
};
const order = (t, facet) => headings(t.run('find', '--id', 'chart-alpha', '--id', 'chart-beta', facet).out).filter((i) => i.startsWith('chart'));

test('good feedback reorders similar tasks only', () => {
  const t = env();
  chart(t);
  assert.deepEqual(order(t, 'sales dashboard chart'), ['chart-alpha', 'chart-beta']);
  assert.equal(t.run('feedback', 'chart-beta', 'good', '--task', 'build a sales dashboard chart').code, 0);
  assert.deepEqual(order(t, 'sales dashboard chart'), ['chart-beta', 'chart-alpha']);
  assert.match(t.run('find', '--id', 'chart-beta', 'sales dashboard chart').out, /feedback: \+\d\.\d over 1 similar task\b/);
  assert.deepEqual(order(t, 'ocean sunset horizon'), ['chart-alpha', 'chart-beta']);
});

test('bad feedback demotes on similar tasks only', () => {
  const t = env();
  chart(t);
  t.run('feedback', 'chart-alpha', 'bad', '--task', 'sales dashboard chart for the board');
  assert.deepEqual(order(t, 'sales dashboard chart'), ['chart-beta', 'chart-alpha']);
  assert.match(t.run('find', '--id', 'chart-alpha', 'sales dashboard chart').out, /feedback: -\d\.\d/);
  assert.deepEqual(order(t, 'ocean sunset horizon'), ['chart-alpha', 'chart-beta']);
});

test('good --over counts against the other skill', () => {
  const t = env();
  chart(t);
  assert.equal(t.run('feedback', 'chart-beta', 'good', '--over', 'chart-alpha', '--task', 'sales dashboard chart').code, 0);
  const out = t.run('find', '--id', 'chart-alpha', '--id', 'chart-beta', 'sales dashboard chart').out;
  assert.deepEqual(headings(out), ['chart-beta', 'chart-alpha']);
  assert.match(out.split('### chart-alpha')[1], /feedback: -/);
  assert.deepEqual(order(t, 'ocean sunset horizon'), ['chart-alpha', 'chart-beta']);
});

test('a skill preferred on a similar task is offered even when the search misses it', () => {
  const t = env();
  base(t);
  t.run('feedback', 'railway-deploy', 'good', '--over', 'ocean-water', '--task', 'ocean water waves shader');
  assert.deepEqual(headings(t.run('find', 'ocean water waves').out), ['railway-deploy', 'ocean-water']);
  assert.doesNotMatch(t.run('find', 'gsap scroll timeline').out, /railway-deploy/);
});

test('feedback rejects unknown ids, bad verdicts and a missing task', () => {
  const t = env();
  chart(t);
  const bad = [
    ['feedback', 'ghost', 'good', '--task', 'x y z'],
    ['feedback', 'chart-alpha', 'good', '--over', 'ghost', '--task', 'x y z'],
    ['feedback', 'chart-alpha', 'maybe', '--task', 'x y z'],
    ['feedback', 'chart-alpha', 'good'],
    ['feedback', 'chart-alpha', 'bad', '--over', 'chart-beta', '--task', 'x y z'],
    ['feedback', 'chart-alpha', 'good', '--over', 'chart-alpha', '--task', 'x y z'],
    ['feedback', 'chart-alpha', 'good', '--over', '', '--task', 'x y z'],
  ];
  for (const args of bad) {
    const r = t.run(...args);
    assert.equal(r.code, 2, args.join(' '));
    assert.equal(existsSync(t.fbFile), false, args.join(' '));
  }
  assert.match(t.run(...bad[1]).err, /ghost/);
});

test('--help and -h are read per command, not out of option values', () => {
  const t = env();
  chart(t);
  assert.match(t.run('map', '--help').out, /usage:/);
  assert.match(t.run('find', '-h').out, /usage:/);
  const r = t.run('feedback', 'chart-alpha', 'good', '--task', '--help');
  assert.doesNotMatch(r.out, /usage:/);
  assert.notEqual(r.code, 0);
  assert.equal(existsSync(t.fbFile), false);
  const eq = t.run('feedback', 'chart-alpha', 'good', '--task=--help');
  assert.doesNotMatch(eq.out, /usage:/);
  assert.match(eq.out, /recorded/);
  assert.equal(readFileSync(t.fbFile, 'utf8').trim().split('\n').length, 1);
});

test('feedback after a file with no final newline keeps both events whole', () => {
  const t = env();
  chart(t);
  mkdirSync(t.data, { recursive: true });
  writeFileSync(t.fbFile, JSON.stringify({ ts: 'x', skill: 'chart-beta', verdict: 'good', task: 'sales dashboard chart' }));
  assert.equal(t.run('feedback', 'chart-alpha', 'good', '--task', 'sales dashboard chart').code, 0);
  const lines = readFileSync(t.fbFile, 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  for (const l of lines) JSON.parse(l);
});

test('a feedback line with a non-string task does not break map or find', () => {
  const t = env();
  chart(t);
  mkdirSync(t.data, { recursive: true });
  writeFileSync(t.fbFile, '{"skill":"chart-alpha","verdict":"good","task":5}\n{"skill":"chart-beta","verdict":"bad","task":["a"]}\n');
  assert.equal(t.run('map').code, 0);
  const r = t.run('find', '--id', 'chart-alpha', 'sales dashboard chart');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(headings(r.out).filter((i) => i.startsWith('chart')), ['chart-alpha', 'chart-beta']);
});

test('find with ids only, or only stopword facets, ignores all feedback', () => {
  const t = env();
  chart(t);
  t.run('feedback', 'chart-beta', 'good', '--task', 'build a sales dashboard chart');
  for (const args of [['--id', 'chart-alpha'], ['--id', 'chart-alpha', 'the and of']]) {
    const r = t.run('find', ...args);
    assert.deepEqual(headings(r.out), ['chart-alpha'], args.join(' '));
    assert.doesNotMatch(r.out, /feedback:/);
  }
});

test('liked skills never crowd out named ids: ids, hits, then at most 2 liked', () => {
  const t = env();
  for (let i = 1; i <= 20; i++) t.addSkill(`gizmo-${i}`, `gizmo w${i}a w${i}b w${i}c w${i}d w${i}e w${i}f`);
  for (let i = 1; i <= 14; i++) t.run('feedback', `gizmo-${i}`, 'good', '--task', 'zebra quokka narwhal');
  const few = headings(t.run('find', '--id', 'gizmo-20', '--id', 'gizmo-19', 'zebra quokka narwhal').out);
  assert.ok(few.includes('gizmo-20') && few.includes('gizmo-19'), few.join());
  assert.equal(few.length, 4, few.join());

  const args = [];
  for (let i = 9; i <= 20; i++) args.push('--id', `gizmo-${i}`);
  const full = headings(t.run('find', ...args, 'zebra quokka narwhal').out);
  assert.equal(full.length, 12);
  assert.equal(full.filter((id) => Number(id.split('-')[1]) >= 9).length, 10, full.join());
});

test('a twin that is not manual-only is shown over a manual-only one', () => {
  const t = env();
  t.addSkill('aaa-tool', 'Convert widgets between formats', 'disable-model-invocation: true\n');
  t.addSkill('aaa-tool-v1', 'Convert widgets between formats');
  const r = t.run('find', '--id', 'aaa-tool');
  assert.deepEqual(headings(r.out), ['aaa-tool-v1']);
  assert.match(r.out, /\(twins: aaa-tool; clients: claude\)/);
  assert.doesNotMatch(r.out, /manual only/);
});

test('find shows the clients of a skill that is not installed for both', () => {
  const t = env();
  t.addSkill('codex-only', 'Run codex only widgets', '', '.codex/skills');
  t.addSkill('both-ways', 'Run widgets in both clients');
  t.addSkill('both-ways', 'Run widgets in both clients', '', '.codex/skills');
  assert.match(t.run('find', '--id', 'codex-only').out, /^### codex-only \(clients: codex\)$/m);
  assert.match(t.run('find', '--id', 'both-ways').out, /^### both-ways$/m);
});

test('descriptions are cut at 500 characters', () => {
  const t = env();
  t.addSkill('wordy', 'a'.repeat(700));
  const line = t.run('find', '--id', 'wordy').out.split('\n').find((l) => l.startsWith('aaa'));
  assert.equal(line.length, 500);
});

test('unknown command and --help', () => {
  const t = env();
  assert.equal(t.run('bogus').code, 2);
  assert.match(t.run('--help').out, /skillmap map/);
});
