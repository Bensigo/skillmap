import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const BIN = new URL('../bin/skillmap.mjs', import.meta.url).pathname;

export function addSkill(home, name, description, extra = '', root = '.claude/skills') {
  const dir = join(home, root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n${extra}---\n# ${name}\nBody.\n`);
}

export function env(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'skillmap-test-'));
  const home = join(root, 'home');
  const data = join(root, 'data');
  mkdirSync(home, { recursive: true });
  const e = { ...process.env, HOME: home, SKILLMAP_HOME: data, ...extra };
  delete e.SKILLMAP_LLM;
  const t = {
    root, home, data, mapFile: join(data, 'map.md'),
    addSkill: (n, d, x, root) => addSkill(home, n, d, x, root),
    fbFile: join(data, 'feedback.jsonl'),
    run: (...args) => {
      const r = spawnSync('node', [BIN, ...args], { env: { ...e, ...(t.env ?? {}) }, encoding: 'utf8' });
      return { code: r.status, out: r.stdout, err: r.stderr };
    },
    readMap: () => (existsSync(join(data, 'map.md')) ? readFileSync(join(data, 'map.md'), 'utf8') : null),
    env: {},
  };
  return t;
}

export const base = (t) => {
  t.addSkill('ocean-water', 'Build realistic ocean water shaders with waves and reflections in Three.js');
  t.addSkill('gsap-scroll', 'Animate scroll driven storytelling with GSAP ScrollTrigger timelines');
  t.addSkill('railway-deploy', 'Deploy services and databases to Railway infrastructure');
  t.addSkill('secret-tool', 'Rotate vault credentials safely', 'disable-model-invocation: true\n');
  t.addSkill('design-taste-frontend', 'Distinctive typography and layout taste for frontend pages');
  t.addSkill('design-taste-frontend-v1', 'Distinctive typography and layout taste for frontend pages');
};

export const headings = (out) => [...out.matchAll(/^### (\S+)/gm)].map((m) => m[1]);
