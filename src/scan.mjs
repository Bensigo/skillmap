import { readFileSync, readdirSync, existsSync, statSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createHash } from 'node:crypto';

const HOME = homedir();

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1];
      out[key] = kv[2].replace(/^[|>][-+]?$/, '').replace(/^["']|["']$/g, '');
    } else if (key && /^\s+\S/.test(line)) {
      const item = line.trim().replace(/^-\s+/, '').replace(/^["']|["']$/g, '');
      out[key] = `${out[key]} ${item}`.trim();
    }
  }
  return out;
}

function skillDirs(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .map((d) => join(root, d))
    .filter((p) => existsSync(join(p, 'SKILL.md')));
}

function pluginRoots() {
  const file = join(HOME, '.claude/plugins/installed_plugins.json');
  const settings = join(HOME, '.claude/settings.json');
  if (!existsSync(file)) return [];
  const enabled = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).enabledPlugins ?? {} : {};
  const { plugins = {} } = JSON.parse(readFileSync(file, 'utf8'));
  return Object.entries(plugins)
    .filter(([id]) => enabled[id] !== false)
    .flatMap(([id, installs]) => installs.map((i) => ({ prefix: id.split('@')[0], root: join(i.installPath, 'skills') })));
}

export function sources() {
  return [
    { client: 'claude', prefix: '', root: join(HOME, '.claude/skills') },
    { client: 'codex', prefix: '', root: join(HOME, '.codex/skills') },
    { client: 'codex', prefix: '', root: join(HOME, '.agents/skills') },
    ...pluginRoots().map((p) => ({ client: 'claude', ...p })),
  ];
}

export function scan() {
  const byId = new Map();
  for (const src of sources()) {
    for (const dir of skillDirs(src.root)) {
      const text = readFileSync(join(dir, 'SKILL.md'), 'utf8');
      const fm = parseFrontmatter(text);
      const name = fm.name || dir.split('/').pop();
      if (fm['user-invocable'] === 'false' && name.startsWith('principle-')) continue;
      const id = src.prefix ? `${src.prefix}:${name}` : name;
      const hash = createHash('sha1').update(text).digest('hex').slice(0, 12);
      const prev = byId.get(id);
      if (prev) {
        if (!prev.clients.includes(src.client)) prev.clients.push(src.client);
        continue;
      }
      const body = text.replace(/^---[\s\S]*?---/, '');
      byId.set(id, {
        id,
        name,
        clients: [src.client],
        path: realpathSync(dir),
        hash,
        description: [fm.description, fm.when_to_use].filter(Boolean).join(' '),
        triggers: fm.triggers ?? '',
        manualOnly: fm['disable-model-invocation'] === 'true',
        headings: [...body.matchAll(/^#{1,3}\s+(.+)$/gm)].map((h) => h[1]).slice(0, 20).join(' | '),
        bodyChars: body.length,
        mtime: statSync(join(dir, 'SKILL.md')).mtimeMs,
      });
    }
  }
  return [...byId.values()];
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const skills = scan();
  const both = skills.filter((s) => s.clients.length > 1).length;
  console.log(`${skills.length} skills (${both} in both clients)`);
  console.log(`description chars: ${skills.reduce((n, s) => n + s.description.length, 0)}`);
}
