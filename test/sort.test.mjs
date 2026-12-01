import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { env, base } from './helpers.mjs';
import { sortTree } from '../src/sort.mjs';
import { parseTree, formatTree } from '../src/tree.mjs';

function withScriptedModel() {
  const t = env();
  const llm = join(t.root, 'llm.mjs');
  const log = join(t.root, 'calls.log');
  const replies = join(t.root, 'replies.json');
  writeFileSync(llm, `import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
let p='';for await(const c of process.stdin)p+=c;
const task=p.match(/^TASK: (\\w+)/)[1];
appendFileSync(${JSON.stringify(log)},task+'\\n');
const r=JSON.parse(readFileSync(${JSON.stringify(replies)},'utf8'));
const out=(r[task]??[]).shift()??'';
writeFileSync(${JSON.stringify(replies)},JSON.stringify(r));
process.stdout.write(out);
`);
  t.env = { SKILLMAP_LLM: `node ${llm}` };
  t.script = (r) => writeFileSync(replies, JSON.stringify(r));
  t.tasks = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  return t;
}

const BOOT = '```markdown\n## Water and 3D — oceans, shaders\n### Oceans — water shaders\n### Scenes — 3D scenes\n## Web — pages and motion\n### Motion — scroll and animation\n### Hosting — deploy and run\n```';

test('sort builds the tree from nothing, files every skill, and a second sort makes no call', () => {
  const t = withScriptedModel();
  base(t);
  t.script({
    bootstrap: [BOOT],
    file: [JSON.stringify({
      'ocean-water': ['water-and-3d/oceans'],
      'gsap-scroll': ['web/motion', 'water-and-3d/scenes'],
      'railway-deploy': ['web/hosting'],
      'secret-tool': ['web/hosting'],
      'design-taste-frontend': ['web/motion'],
      invented: ['web/motion'],
      'ghost-leaf': ['nowhere/at-all'],
    })],
  });
  const a = t.run('sort');
  assert.equal(a.code, 0, a.err);
  assert.deepEqual(t.tasks(), ['bootstrap', 'file']);
  assert.equal(
    t.readMap(),
    '## Water and 3D — oceans, shaders\n### Oceans — water shaders\nocean-water\n### Scenes — 3D scenes\ngsap-scroll\n\n## Web — pages and motion\n### Motion — scroll and animation\ngsap-scroll, design-taste-frontend\n### Hosting — deploy and run\nrailway-deploy, secret-tool\n',
  );
  const view = t.run('map').out;
  assert.doesNotMatch(view, /not yet sorted/);
  assert.doesNotMatch(view, /invented|design-taste-frontend-v1/);

  const b = t.run('sort');
  assert.equal(b.code, 0, b.err);
  assert.match(b.out, /Nothing to sort/);
  assert.equal(t.tasks().length, 2);
});

test('sort files only what is new, creates a leaf under a branch, and ignores unknown paths', () => {
  const t = withScriptedModel();
  base(t);
  t.script({
    bootstrap: [BOOT],
    file: [JSON.stringify({ 'ocean-water': ['water-and-3d/oceans'], 'gsap-scroll': ['web/motion'], 'railway-deploy': ['web/hosting'], 'secret-tool': ['web/hosting'], 'design-taste-frontend': ['web/motion'] })],
  });
  t.run('sort');
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  t.addSkill('mystery', 'Unrelated thing nobody sorts');
  t.script({ file: ['Sure! ```json\n{"pdf-forms": ["web/documents"], "mystery": ["bogus/path"], "ocean-water": ["web/hosting"], "ghost": ["web/motion"]}\n``` done'] });
  const r = t.run('sort');
  assert.equal(r.code, 0, r.err);
  const map = t.readMap();
  assert.match(map, /### Documents\npdf-forms\n/);
  assert.match(map, /### Oceans — water shaders\nocean-water\n/);
  assert.doesNotMatch(map, /ghost|mystery/);
  assert.match(t.run('map').out.split('## New, not yet sorted')[1], /mystery/);
  assert.match(r.out, /1 skills left unsorted/);
});

test('garbage replies leave map.md as it was and exit nonzero', () => {
  const t = withScriptedModel();
  base(t);
  t.script({ bootstrap: [BOOT], file: [JSON.stringify({ 'ocean-water': ['water-and-3d/oceans'], 'gsap-scroll': ['web/motion'], 'railway-deploy': ['web/hosting'], 'secret-tool': ['web/hosting'], 'design-taste-frontend': ['web/motion'] })] });
  t.run('sort');
  const before = t.readMap();
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  for (const junk of ['I cannot help with that.', '{"pdf-forms": ', '[1,2,3]', '{"ghost":["web/motion"]}', '{"pdf-forms": ["nope"]}']) {
    t.script({ file: [junk] });
    const r = t.run('sort');
    assert.notEqual(r.code, 0, junk);
    assert.equal(t.readMap(), before, junk);
  }
});

test('empty bootstrapped sections stay in map.md while filing fails, and a later sort fills them', () => {
  const t = withScriptedModel();
  base(t);
  t.script({ bootstrap: [BOOT], file: ['I cannot help with that.'] });
  const first = t.run('sort');
  assert.equal(first.code, 0, first.err);
  const empty = t.readMap();
  assert.equal(empty, '## Water and 3D — oceans, shaders\n### Oceans — water shaders\n### Scenes — 3D scenes\n\n## Web — pages and motion\n### Motion — scroll and animation\n### Hosting — deploy and run\n');
  assert.match(first.out, /5 skills left unsorted/);

  t.script({ file: [JSON.stringify({ 'ocean-water': ['water-and-3d/oceans'], 'gsap-scroll': ['web/motion'], 'railway-deploy': ['web/hosting'], 'secret-tool': ['web/hosting'], 'design-taste-frontend': ['web/motion'] })] });
  const second = t.run('sort');
  assert.equal(second.code, 0, second.err);
  assert.equal(t.tasks().join(), 'bootstrap,file,file');
  assert.match(t.readMap(), /### Oceans — water shaders\nocean-water\n/);
  assert.match(t.readMap(), /### Hosting — deploy and run\nrailway-deploy, secret-tool\n/);
});

test('a garbage bootstrap writes no map', () => {
  const t = withScriptedModel();
  base(t);
  t.script({ bootstrap: ['no headings here'] });
  assert.notEqual(t.run('sort').code, 0);
  assert.equal(t.readMap(), null);
});

test('a failing model command reports the failure', () => {
  const t = withScriptedModel();
  base(t);
  t.env = { SKILLMAP_LLM: 'exit 3' };
  const r = t.run('sort');
  assert.equal(r.code, 1);
  assert.match(r.err, /model command failed/);
});

test('an existing flat map is regrouped, and a big leaf is split, with ids kept', () => {
  const t = withScriptedModel();
  const ids = [];
  for (let i = 1; i <= 45; i++) {
    const id = `w-${String(i).padStart(2, '0')}`;
    ids.push(id);
    t.addSkill(id, `Widget ${i} ${['p', 'q', 'r', 's', 't', 'u'].map((c) => c + 'zz' + i).join(' ')}`);
  }
  t.addSkill('v-1', 'Gadget one pgg1 qgg1 rgg1 sgg1');
  t.addSkill('v-2', 'Gadget two pgg2 qgg2 rgg2 sgg2');
  const small = `## S2 — small\nv-1\n## S3 — small\nv-2\n` + Array.from({ length: 14 }, (_, i) => `## S${i + 4} — small\n`).join('');
  mkdirSync(t.data, { recursive: true });
  writeFileSync(t.mapFile, `## S1 — big\n${ids.join(', ')}\n${small}`);
  t.script({
    split: [JSON.stringify({ sections: [{ name: 'Low', when: 'first half', ids: ids.slice(0, 20) }, { name: 'High', when: 'second half', ids: ids.slice(20, 44) }] })],
    regroup: [JSON.stringify({ domains: [{ name: 'North', when: 'upper', sections: ['S1', 'S2'] }, { name: 'South', when: 'lower', sections: Array.from({ length: 15 }, (_, i) => `S${i + 3}`) }] })],
  });
  const r = t.run('sort');
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(t.tasks(), ['split', 'regroup']);
  const tree = parseTree(t.readMap());
  assert.deepEqual(tree.children.map((n) => n.name), ['North', 'South']);
  const s1 = tree.children[0].children[0];
  assert.deepEqual(s1.children.map((n) => [n.name, n.ids.length]), [['Low', 20], ['High', 24], ['Other', 1]]);
  assert.deepEqual(s1.children[2].ids, ['w-45']);
  assert.equal(t.run('sort').out.match(/Nothing to sort/)?.length, 1);
  assert.equal(t.tasks().length, 2);
});

test('sortTree: scripted ask, small limits, every step reported, second run asks nothing', async () => {
  const skills = Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: `s${i}`, clients: ['claude'], hash: `h${i}`, description: `skill ${i}` }));
  const seen = [];
  const ask = (prompt) => {
    const task = prompt.match(/^TASK: (\w+)/)[1];
    seen.push(task);
    if (task === 'bootstrap') return '## A — a\n### A1 — a1\n### A2 — a2\n## B — b\n## C — c\n';
    if (task === 'file') {
      const batch = [...prompt.matchAll(/^(s\d) ::/gm)].map((m) => m[1]);
      return Promise.resolve(JSON.stringify(Object.fromEntries(batch.map((id) => [id, [Number(id.slice(1)) < 6 ? 'a/a1' : 'b']]))));
    }
    if (task === 'split') {
      const ids = [...prompt.matchAll(/^(s\d) ::/gm)].map((m) => m[1]);
      return JSON.stringify({ sections: [{ name: 'X', when: '', ids: ids.slice(0, 3) }, { name: 'Y', when: '', ids: ids.slice(3) }] });
    }
    return JSON.stringify({ domains: [{ name: 'D1', when: '', sections: ['A'] }, { name: 'D2', when: '', sections: ['B', 'C'] }] });
  };
  const steps = [];
  const first = await sortTree({ children: [] }, skills, ask, { limits: { batch: 5, maxLeaf: 4, maxRoot: 2 }, onStep: (t) => steps.push(formatTree(t)) });
  assert.deepEqual(seen, ['bootstrap', 'file', 'file', 'split', 'regroup']);
  assert.equal(first.calls, 5);
  assert.equal(first.saves, steps.length);
  assert.deepEqual(first.unfiled, []);
  assert.equal(
    formatTree(first.tree),
    '## D1\n### A — a\n#### A1 — a1\n##### X\ns0, s1, s2\n##### Y\ns3, s4, s5\n\n## D2\n### B — b\ns6, s7, s8\n',
  );
  assert.ok(steps.length >= 5 && new Set(steps).size === steps.length, 'each step changed the tree');
  const again = await sortTree(first.tree, skills, () => assert.fail('asked'), { limits: { batch: 5, maxLeaf: 4, maxRoot: 2 } });
  assert.equal(again.calls, 0);
});

const mk = (ids) => ids.map((id) => ({ id, name: id, clients: ['claude'], hash: `h-${id}`, description: `skill ${id}` }));
const roundTrips = (tree) => assert.deepEqual(parseTree(formatTree(tree)), { children: tree.children });
const asked = (prompt) => [...prompt.matchAll(/^(\S+) ::/gm)].map((m) => m[1]);

test('sort creates a new section when the model names one in a flat map', () => {
  const t = withScriptedModel();
  base(t);
  mkdirSync(t.data, { recursive: true });
  writeFileSync(t.mapFile, '## Water — oceans\nocean-water\n## Web — scroll\ngsap-scroll, railway-deploy, secret-tool, design-taste-frontend\n');
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  t.script({ file: ['{"pdf-forms": "Documents"}'] });
  const r = t.run('sort');
  assert.equal(r.code, 0, r.err);
  assert.match(t.readMap(), /## Documents\npdf-forms\n/);
});

test('a regroup that names a domain Other does not leave two siblings named Other', async () => {
  const skills = mk(['s1', 's2', 's3', 's4']);
  const tree = parseTree('## S1\ns1\n## S2\ns2\n## S3\ns3\n## S4\ns4\n');
  const ask = () => JSON.stringify({ domains: [{ name: 'Other', when: 'misc', sections: ['S1', 'S2'] }, { name: 'Rest', when: 'rest', sections: ['S3'] }] });
  const r = await sortTree(tree, skills, ask, { limits: { maxRoot: 3 } });
  assert.equal(r.tree.children.length, 3);
  roundTrips(r.tree);
});

test('a split keeps a twin that is not its representative', async () => {
  const skills = mk(['t', 't-v1', 'a', 'b', 'c', 'd', 'e']);
  const tree = parseTree('## L\nt-v1, a, b, c, d, e\n');
  const ask = (prompt) => {
    const ids = asked(prompt);
    assert.deepEqual(ids, ['t', 'a', 'b', 'c', 'd', 'e']);
    return JSON.stringify({ sections: [{ name: 'X', when: '', ids: ['t', 'a', 'b'] }, { name: 'Y', when: '', ids: ['c', 'd', 'e'] }] });
  };
  const r = await sortTree(tree, skills, ask, { groups: [['t', 't-v1']], limits: { maxLeaf: 4 } });
  assert.deepEqual(r.tree.children[0].children.map((k) => k.ids), [['t-v1', 'a', 'b'], ['c', 'd', 'e']]);
});

test('a regroup that places few sections, or leaves too many roots, changes nothing', async () => {
  const ids = Array.from({ length: 20 }, (_, i) => `s${i}`);
  const skills = mk(ids);
  const text = ids.map((id, i) => `## Sec ${i}\n${id}\n`).join('');
  const partial = JSON.stringify({ domains: [{ name: 'A', when: '', sections: ['Sec 0'] }, { name: 'B', when: '', sections: ['Sec 1'] }] });
  const many = JSON.stringify({ domains: ids.map((_, i) => ({ name: `D${i}`, when: '', sections: [`Sec ${i}`] })) });
  for (const reply of [partial, many]) {
    const r = await sortTree(parseTree(text), skills, () => reply, { limits: { maxRoot: 5 } });
    assert.equal(formatTree(r.tree), formatTree(parseTree(text)));
  }
});

test('model-written names and when lines cannot rewrite the tree on reparse', async () => {
  const skills = mk(['a', 'b', 'c', 'd', 'e', 'f']);
  const tree = parseTree('## L\na, b, c, d, e, f\n');
  const reply = JSON.stringify({ sections: [{ name: '\n## Pwned', when: '# x\n## y — z', ids: ['a', 'b', 'c'] }, { name: '"Left — right"', when: '', ids: ['d', 'e', 'f'] }] });
  const r = await sortTree(tree, skills, () => reply, { limits: { maxLeaf: 4 } });
  roundTrips(r.tree);
  assert.deepEqual(r.tree.children[0].children.map((k) => [k.name, k.ids.length]), [['Pwned', 3], ['Left - right', 3]]);
  assert.equal(r.tree.children.length, 1);
});

test('help says when sort calls the model and how map spends its budget', () => {
  const out = env().run('--help').out;
  assert.match(out, /files new skills, splits large sections and groups a long top level/);
  assert.match(out, /no model call when there is nothing to do/);
  assert.match(out, /every top-level heading, then lower\s+headings and section ids in order until the budget is used/);
});
