import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { env, base } from './helpers.mjs';
import { parseTree, formatTree, slug, findNode, leafPaths, renderTree } from '../src/tree.mjs';

const writeMap = (t, text) => (mkdirSync(t.data, { recursive: true }), writeFileSync(t.mapFile, text));

function bigTree(t) {
  let map = '';
  for (const d of ['Alpha', 'Beta', 'Gamma']) {
    map += `## ${d} — domain ${d} work\n`;
    for (const s of ['One', 'Two', 'Three']) {
      map += `### ${s} ${d} — section ${s}\n`;
      for (const l of ['Left', 'Right']) {
        const ids = [1, 2, 3, 4].map((n) => `${slug(d)}-${slug(s)}-${slug(l)}-${n}`);
        map += `#### ${l} — leaf ${l}\n${ids.join(', ')}\n`;
        for (const id of ids) t.addSkill(id, `Skill ${id.replace(/-/g, ' ')} ${['p', 'q', 'r', 's', 't', 'u'].map((c) => c + id.replace(/-/g, '')).join(' ')}`);
      }
    }
  }
  writeMap(t, map);
}

test('a flat map.md renders section by section as before', () => {
  const t = env();
  base(t);
  writeMap(t, '## Water — oceans\nocean-water\n\n## Web — scroll\ngsap-scroll, design-taste-frontend, design-taste-frontend-v1\n');
  const out = t.run('map').out;
  assert.match(out, /^## Water — oceans\nocean-water\n\n## Web — scroll\ngsap-scroll, design-taste-frontend\n\n## New, not yet sorted\nrailway-deploy, secret-tool\n\n2 skills are not sorted yet\./);
});

test('a tree that fits the budget prints every heading and id with no hints', () => {
  const t = env();
  bigTree(t);
  const out = t.run('map', '--budget', '100000').out;
  assert.match(out, /^## Alpha — domain Alpha work\n### One Alpha — section One\n#### Left — leaf Left\nalpha-one-left-1, /);
  assert.equal((out.match(/^####/gm) ?? []).length, 18);
  assert.doesNotMatch(out, /→/);
});

test('a tight budget shows headings breadth first and points at what is hidden', () => {
  const t = env();
  bigTree(t);
  const out = t.run('map', '--budget', '1400').out;
  assert.ok(out.length <= 1400, `length ${out.length}`);
  assert.match(out, /^## Alpha — domain Alpha work/m);
  assert.match(out, /^## Gamma — domain Gamma work/m);
  assert.match(out, /^### One Alpha — section One/m);
  assert.match(out, /^### One Alpha — .*\(\d+ skills\) → skillmap map alpha\/one-alpha$/m);
  assert.match(out, /\(\d+ skills\)/);
  assert.doesNotMatch(out, /^#### /m, 'level 3 does not fit, so it is not shown');
});

test('headings of every level come before any id list', () => {
  const t = env();
  bigTree(t);
  const sizes = [];
  for (const b of [900, 1500, 3000]) {
    const out = t.run('map', '--budget', String(b)).out;
    assert.ok(out.length <= b, `length ${out.length} > ${b}`);
    const hasIds = /-1, /.test(out);
    const hasDeep = /^#### /m.test(out);
    if (hasIds) assert.ok(hasDeep, `ids shown before level 3 headings at budget ${b}`);
    sizes.push(out.length);
  }
  assert.ok(sizes[0] < sizes[2]);
});

test('map PATH opens one branch, then a leaf', () => {
  const t = env();
  bigTree(t);
  const branch = t.run('map', 'beta', '--budget', '700');
  assert.equal(branch.code, 0, branch.err);
  assert.match(branch.out, /^## Beta — domain Beta work$/m);
  assert.match(branch.out, /^### Two Beta/m);
  assert.doesNotMatch(branch.out, /Alpha|Gamma/);
  const leaf = t.run('map', 'beta/two-beta/right');
  assert.equal(leaf.code, 0, leaf.err);
  assert.match(leaf.out, /^## Right — leaf Right\nbeta-two-right-1, beta-two-right-2, beta-two-right-3, beta-two-right-4\n$/);
});

test('an unknown path is a usage error that lists nearby paths', () => {
  const t = env();
  bigTree(t);
  const r = t.run('map', 'beta/tow-beta');
  assert.equal(r.code, 2);
  assert.match(r.err, /unknown path: beta\/tow-beta/);
  assert.match(r.err, /^ {2}beta\/two-beta$/m);
});

test('a skill filed under two leaves shows in both', () => {
  const t = env();
  base(t);
  writeMap(t, '## Web\n### Animation — motion\ngsap-scroll, ocean-water\n### Landing pages — marketing\ngsap-scroll, design-taste-frontend\n');
  const out = t.run('map').out;
  assert.equal(out.match(/gsap-scroll/g).length, 2);
  assert.match(out, /### Animation — motion\ngsap-scroll, ocean-water\n/);
  assert.match(out, /### Landing pages — marketing\ngsap-scroll, design-taste-frontend\n/);
});

test('unsorted skills past 40 collapse to a count, and map new lists them', () => {
  const t = env();
  for (let i = 1; i <= 45; i++) t.addSkill(`loose-${i}`, `Loose skill number ${i} alpha${i}`);
  const out = t.run('map').out;
  assert.match(out, /## New, not yet sorted \(45 skills\)\n→ skillmap map new\n/);
  assert.doesNotMatch(out, /loose-1,/);
  assert.match(t.run('map', 'new').out, /loose-1, loose-10,/);
});

test('a one-skill catalog still maps', () => {
  const t = env();
  t.addSkill('solo', 'Do one thing');
  assert.match(t.run('map').out, /## New, not yet sorted\nsolo\n\n1 skill is not sorted yet/);
});

test('map rejects a bad budget', () => {
  const t = env();
  assert.equal(t.run('map', '--budget', 'lots').code, 2);
  assert.equal(t.run('map', '--budget', '0').code, 2);
  t.env = { SKILLMAP_BUDGET: 'lots' };
  assert.equal(t.run('map').code, 2);
});

test('SKILLMAP_BUDGET sets the budget, and --budget wins over it', () => {
  const t = env();
  bigTree(t);
  assert.doesNotMatch(t.run('map').out, /→/, 'the default budget prints this tree whole');
  t.env = { SKILLMAP_BUDGET: '1400' };
  const tight = t.run('map').out;
  assert.ok(tight.length <= 1400, `length ${tight.length}`);
  assert.match(tight, /→ skillmap map /);
  assert.doesNotMatch(t.run('map', '--budget', '100000').out, /→/);
});

test('formatTree round-trips parseTree, and a flat map is a depth-1 tree', () => {
  const text = '## A — first\nx, y\n\n## B — second\n### B1 — inner\nz\n#### B1a\nw\n';
  const tree = parseTree(text);
  assert.equal(formatTree(tree), '## A — first\nx, y\n\n## B — second\n### B1 — inner\n#### Other\nz\n#### B1a\nw\n', 'ids on a branch move to Other');
  assert.deepEqual(parseTree(formatTree(tree)), tree);
  assert.deepEqual(findNode(tree, 'b/b1/b1a').ids, ['w']);
  assert.deepEqual(leafPaths(parseTree('## A — first\nx, y\n')), [{ path: 'a', when: 'first', count: 2 }]);
});

test('a section named in CJK opens by path, and a name with no letters still gets a path', () => {
  const t = env();
  base(t);
  writeMap(t, '## 前端 — 页面\ngsap-scroll\n## ???\nocean-water\n');
  assert.equal(slug('前端'), '前端');
  const cjk = t.run('map', '前端');
  assert.equal(cjk.code, 0, cjk.err);
  assert.match(cjk.out, /^## 前端 — 页面\ngsap-scroll\n$/);
  const odd = t.run('map', 'section-2');
  assert.equal(odd.code, 0, odd.err);
  assert.match(odd.out, /^## \?\?\?\nocean-water\n$/);
});

test('renderTree treats an empty path as no path and keeps to the budget', () => {
  const skills = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: `s${i}`, clients: ['claude'], hash: `h${i}`, description: `d${i}` }));
  const tree = parseTree(`## Only — one section\n${skills.map((s) => s.id).join(', ')}\n`);
  for (const path of [undefined, '']) {
    const out = renderTree(tree, { skills, path, budget: 100 });
    assert.ok(out.length <= 100, `path ${JSON.stringify(path)} gave ${out.length} characters`);
  }
});

test('a skill filed in two leaves of one branch counts once in the branch heading', () => {
  const t = env();
  base(t);
  writeMap(t, '## Web\n### A\nocean-water, gsap-scroll\n### B\ngsap-scroll, railway-deploy, secret-tool, design-taste-frontend\n');
  assert.match(t.run('map', '--budget', '60').out, /^## Web \(5 skills\) → skillmap map web\n/);
});
