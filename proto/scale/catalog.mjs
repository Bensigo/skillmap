// Build the catalogs the bench runs on.
//   data/catalog-708.json   copy of the installed 708 the answer keys use
//   data/catalog-<n>.json   708 + unique uninstalled real skills found under the roots (n = total)
// usage: node catalog.mjs [extraRoot...]     (extra roots are searched too, e.g. a folder of public skills)
// SKILL.md files are only parsed as text, never executed.
import { readFileSync, writeFileSync, statSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { data, priv, readJson, writeJson } from './lib.mjs';

const HOME = homedir();
export const DEFAULT_ROOTS = ['.claude/plugins', '.codex', '.agents', 'Library/Application Support/Claude', 'work', 'Downloads', '.cursor', '.config'].map((r) => join(HOME, r));
const sha = (s) => createHash('sha1').update(s).digest('hex');
const base = (name) => name.replace(/[-_]v\d+$/, '');
const NAME = /^[a-z0-9][a-z0-9._-]{1,63}$/;

function frontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const out = {};
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) {
      key = kv[1];
      out[key] = kv[2].replace(/^[|>][-+]?$/, '').replace(/^["']|["']$/g, '');
    } else if (key && /^\s+\S/.test(line)) {
      out[key] = `${out[key]} ${line.trim().replace(/^-\s+/, '').replace(/^["']|["']$/g, '')}`.trim();
    }
  }
  return out;
}

export function findSkillFiles(roots) {
  const files = [];
  for (const r of roots) {
    try { statSync(r); } catch { continue; }
    try {
      const out = execFileSync('find', [r, '(', '-name', 'node_modules', '-o', '-name', '.git', ')', '-prune', '-o', '-name', 'SKILL.md', '-print'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
      files.push(...out.split('\n').filter(Boolean));
    } catch (e) {
      if (e.stdout) files.push(...String(e.stdout).split('\n').filter(Boolean));
    }
  }
  return [...new Set(files)].filter((f) => !f.includes('/proto/scale/data/')).sort();
}

export function record(file) {
  const text = readFileSync(file, 'utf8');
  const fm = frontmatter(text);
  if (!fm || !fm.name) return null;
  const dir = dirname(file);
  const body = text.replace(/^---[\s\S]*?---/, '');
  return {
    id: fm.name, name: fm.name, clients: ['claude'], path: realpathSync(dir),
    hash: sha(text).slice(0, 12),
    description: [fm.description, fm.when_to_use].filter(Boolean).join(' '),
    triggers: fm.triggers ?? '',
    manualOnly: fm['disable-model-invocation'] === 'true',
    headings: [...body.matchAll(/^#{1,3}\s+(.+)$/gm)].map((h) => h[1]).slice(0, 20).join(' | '),
    bodyChars: body.length,
  };
}

export function distractors(installed, roots) {
  const taken = new Set();
  for (const s of installed) { taken.add(s.id); taken.add(s.name); }
  const seenName = new Set(), seenDesc = new Set();
  const kept = [];
  const why = {};
  const drop = (k) => (why[k] = (why[k] ?? 0) + 1);
  for (const f of findSkillFiles(roots)) {
    let r;
    try { r = record(f); } catch { drop('unreadable'); continue; }
    if (!r) { drop('no frontmatter or name'); continue; }
    if (!NAME.test(r.name)) { drop('bad name'); continue; }
    if (r.description.trim().length < 30) { drop('short description'); continue; }
    if (taken.has(r.name) || taken.has(base(r.name))) { drop('installed'); continue; }
    if (r.name.startsWith('principle-')) { drop('hidden principle'); continue; }
    const nk = sha(r.name.toLowerCase()), dk = sha(r.description.toLowerCase());
    if (seenName.has(nk) || seenDesc.has(dk)) { drop('duplicate'); continue; }
    seenName.add(nk); seenDesc.add(dk);
    kept.push(r);
  }
  return { kept, why };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const installed = readJson(priv('catalog.json'));
  writeJson(data('catalog-708.json'), installed);
  const roots = [...DEFAULT_ROOTS, ...process.argv.slice(2).map((r) => resolve(r))];
  const { kept, why } = distractors(installed, roots);
  const all = [...installed, ...kept];
  writeJson(data(`catalog-${all.length}.json`), all);
  console.log(`installed ${installed.length}, distractors ${kept.length}, total ${all.length} -> data/catalog-${all.length}.json`);
  console.log('dropped:', JSON.stringify(why));
  console.log('examples:', kept.filter((_, i) => i % Math.max(1, Math.floor(kept.length / 5)) === 0).slice(0, 5).map((s) => s.id).join(', '));
}
