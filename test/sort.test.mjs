import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { env, base } from './helpers.mjs';

function setup() {
  const t = env();
  base(t);
  const llm = join(t.root, 'llm.mjs');
  const log = join(t.root, 'calls.log');
  const reply = join(t.root, 'reply.txt');
  writeFileSync(llm, `import {appendFileSync,readFileSync} from 'node:fs';\nlet p='';for await(const c of process.stdin)p+=c;\nappendFileSync(${JSON.stringify(log)},p.length+'\\n');\nprocess.stdout.write(readFileSync(${JSON.stringify(reply)},'utf8'));\n`);
  t.env = { SKILLMAP_LLM: `node ${llm}` };
  t.reply = (s) => writeFileSync(reply, s);
  t.calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0);
  return t;
}

const FULL = `\`\`\`markdown
## Water and 3D — oceans, shaders
ocean-water, invented-skill

## Web motion — scroll and animation
gsap-scroll

## Deploying — hosting
railway-deploy, secret-tool, design-taste-frontend
\`\`\``;

test('sort builds the map, then is a no-op without a model call', () => {
  const t = setup();
  t.reply(FULL);
  const a = t.run('sort');
  assert.equal(a.code, 0, a.err);
  assert.equal(t.calls(), 1);
  const map = t.readMap();
  assert.match(map, /## Water and 3D — oceans, shaders\nocean-water\n/);
  assert.doesNotMatch(map, /invented-skill/);
  const view = t.run('map').out;
  assert.doesNotMatch(view, /not yet sorted/);
  assert.doesNotMatch(view, /design-taste-frontend-v1/);

  const b = t.run('sort');
  assert.equal(b.code, 0);
  assert.match(b.out, /Nothing to sort/);
  assert.equal(t.calls(), 1);
});

test('sort files only the new skills into existing sections', () => {
  const t = setup();
  t.reply(FULL);
  t.run('sort');
  const before = t.readMap();
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  t.addSkill('mystery', 'Unrelated thing nobody sorts');
  t.reply('Sure! ```json\n{"pdf-forms": "Web motion", "ocean-water": "Deploying", "ghost": "Web motion"}\n``` done');
  const r = t.run('sort');
  assert.equal(r.code, 0, r.err);
  assert.equal(t.calls(), 2);
  const map = t.readMap();
  assert.match(map, /## Web motion — scroll and animation\ngsap-scroll, pdf-forms\n/);
  assert.match(map, /## Water and 3D — oceans, shaders\nocean-water\n/);
  assert.doesNotMatch(map, /ghost/);
  assert.ok(map.length > before.length);
  const view = t.run('map').out;
  assert.match(view.split('## New, not yet sorted')[1], /mystery/);
  assert.doesNotMatch(view.split('## New, not yet sorted')[1], /pdf-forms/);
});

test('sort creates a new section when the model names one', () => {
  const t = setup();
  t.reply(FULL);
  t.run('sort');
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  t.reply('{"pdf-forms": "Documents"}');
  t.run('sort');
  assert.match(t.readMap(), /## Documents\npdf-forms\n/);
});

test('a garbage reply leaves map.md untouched and exits nonzero', () => {
  const t = setup();
  t.reply(FULL);
  t.run('sort');
  const before = t.readMap();
  t.addSkill('pdf-forms', 'Fill and extract PDF form fields');
  for (const junk of ['I cannot help with that.', '{"pdf-forms": ', '[1,2,3]', '{"ghost":"Web motion"}']) {
    t.reply(junk);
    const r = t.run('sort');
    assert.notEqual(r.code, 0, junk);
    assert.equal(t.readMap(), before, junk);
  }
  assert.match(t.run('map').out, /pdf-forms/);
});

test('a garbage full-build reply writes no map', () => {
  const t = setup();
  t.reply('no headings here');
  assert.notEqual(t.run('sort').code, 0);
  assert.equal(t.readMap(), null);
});

test('a failing model command reports the failure', () => {
  const t = setup();
  t.env = { SKILLMAP_LLM: 'exit 3' };
  const r = t.run('sort');
  assert.equal(r.code, 1);
  assert.match(r.err, /model command failed/);
});

test('a full-build reply with backticked, bulleted ids and tight headers still builds the map', () => {
  const t = setup();
  t.reply('##Water and 3D — oceans\n- `ocean-water`, **gsap-scroll**\n## Deploying — hosting\n* railway-deploy, `secret-tool`\n');
  const r = t.run('sort');
  assert.equal(r.code, 0, r.err);
  assert.equal(t.readMap(), '## Water and 3D — oceans\nocean-water, gsap-scroll\n\n## Deploying — hosting\nrailway-deploy, secret-tool\n');
});
