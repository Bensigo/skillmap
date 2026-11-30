// Grow the skill tree for a catalog with sortTree. 708 starts from toc.local.md; each larger size starts from the
// previous size's tree. Resumable: an existing data/tree-<n>.md is the starting point.
// usage: N=<catalog size> node build-tree.mjs      -> data/tree-<n>.md   (needs src/tree.mjs and sortTree in src/sort.mjs)
// TREE_MODULE / SORT_MODULE override the module paths.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { data, priv, loadCatalog, ask, toolkit, REPO } from './lib.mjs';

const n = process.env.N;
const load = (env, rel) => import(pathToFileURL(process.env[env] ?? join(REPO, rel)).href);
const { parseTree, formatTree } = await load('TREE_MODULE', 'src/tree.mjs');
const { sortTree } = await load('SORT_MODULE', 'src/sort.mjs');

const skills = loadCatalog(n);
const { groups } = await toolkit(skills);
const out = data(`tree-${n}.md`);
const prev = readdirSync(data('.')).map((f) => f.match(/^tree-(\d+)\.md$/)).filter(Boolean).map((m) => Number(m[1])).filter((m) => m < n).sort((a, b) => b - a)[0];
const from = existsSync(out) ? out : prev ? data(`tree-${prev}.md`) : priv('toc.local.md');
console.log(`growing tree for ${skills.length} skills from ${from.split('/').pop()}`);

const stats = { calls: 0, errors: 0, timeouts: 0 };
async function askModel(prompt) {
  stats.calls++;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await ask(prompt, { model: 'sonnet', timeout: 600000 });
    if (!r.err) return r.text;
    stats[r.err === 'timeout' ? 'timeouts' : 'errors']++;
  }
  return '';
}

const t0 = Date.now();
const res = await sortTree(parseTree(readFileSync(from, 'utf8')), skills, askModel, {
  groups,
  onStep: (info) => {
    console.log(`step ${typeof info === 'string' ? info : JSON.stringify(info)}`);
    if (info?.tree) writeFileSync(out, formatTree(info.tree));
  },
});
writeFileSync(out, formatTree(res.tree));
console.log(`wrote data/tree-${n}.md in ${Math.round((Date.now() - t0) / 1000)}s: sortTree calls ${res.calls}, unfiled ${Array.isArray(res.unfiled) ? res.unfiled.length : res.unfiled}, our calls ${JSON.stringify(stats)}`);
