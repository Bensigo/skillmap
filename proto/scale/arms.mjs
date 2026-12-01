// The three skillmap arms, with Sonnet as the agent: flat map, tree map, search only.
// usage: ARM=flat|tree|search N=<catalog size> [LIMIT=k] [MODEL=sonnet] node arms.mjs   -> data/arm-<arm>-<n>.json
// VARIANT=<name> writes arm-<name>-<n>.json instead. SET=tune uses the tuning set and writes to data-tune/.
// Same stored queries (facets) for every arm. TREE_MODULE=<path> overrides src/tree.mjs (tree arm only).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { data, out, loadCatalog, loadMessages, limited, ask, parseObj, organic, runCached, toolkit, findText, REPO } from './lib.mjs';
import { flatText } from './flat-baseline.mjs';

const ARM = process.env.ARM;
const N = process.env.N;
const MODEL = process.env.MODEL ?? 'sonnet';

// proto/picks.mjs ASK, unchanged.
const FLAT_ASK = (task, map) => `A coding agent received the message below from its user. It has the installed skills listed in this map, grouped by section. Pick the skills that would materially help with WHAT is being made or changed (a domain, artifact, tool or platform). Process skills (planning, debugging, review, brainstorming) are chosen separately; ignore them.

SKILL MAP:
${map}

Reply with only JSON: {"sections": ["up to 2 section names worth opening"], "skills": ["0 to 3 skill ids, best first"]}. Use {"sections": [], "skills": []} for chit-chat, a yes/no, a status check, or a message that needs no domain help.

MESSAGE:
${task.slice(0, 1500)}`;

const TREE_ASK1 = (task, map) => `A coding agent received the message below from its user. It has a large set of installed skills. The map below shows them grouped; a heading that ends with "→ skillmap map <path>" has more inside, which can be opened by that path. A line "→ skillmap map <path>/<slug>: a, b, c" names the parts inside that section: put one of the names where <slug> is, to open that part. Pick the skills that would materially help with WHAT is being made or changed (a domain, artifact, tool or platform). Process skills (planning, debugging, review, brainstorming) are chosen separately; ignore them.

SKILL MAP:
${map}

Reply with only JSON: {"open": ["up to 2 paths taken from the → lines worth opening"], "skills": ["0 to 3 skill ids you can already see, best first"]}. Use {"open": [], "skills": []} for chit-chat, a yes/no, a status check, or a message that needs no domain help.

MESSAGE:
${task.slice(0, 1500)}`;

const TREE_ASK2 = (task, views, named) => `A coding agent received the message below from its user. It looked in the skill map and opened these parts of it.

${views}

${named.length ? `Skills it already picked from the first view: ${named.join(', ')}.\n\n` : ''}Pick the skills that would materially help with WHAT is being made or changed (a domain, artifact, tool or platform). Reply with only JSON: {"skills": ["0 to 3 skill ids, best first"]}. Use {"skills": []} if nothing here helps.

MESSAGE:
${task.slice(0, 1500)}`;

// proto/hybrid.mjs ASK, with the heading reworded.
const CHOOSE_ASK = (task, rows) => `A coding agent received the message below. These installed skills might help with WHAT is being made or changed. Keep only the ones that would clearly improve the work; most messages need 0 or 1, never more than 2. A skill that is merely related is noise. Reply with only a JSON array of ids, best first, or [].

MESSAGE:
${task.slice(0, 1500)}

INSTALLED SKILLS:
${rows.map((r) => `- ${r.id}: ${r.description}`).join('\n')}`;

for (const t of [FLAT_ASK('', ''), TREE_ASK1('', ''), TREE_ASK2('', '', []), CHOOSE_ASK('', [])]) organic(t);

async function main() {
  if (!['flat', 'tree', 'search'].includes(ARM) || !N) throw new Error('set ARM=flat|tree|search and N=<catalog size>');
  const skills = loadCatalog(N);
  const tk = await toolkit(skills);
  const { cands, gold, facets } = loadMessages();
  const keys = limited(gold).map((g) => String(g.i));

  let treeMod, tree, treeText;
  if (ARM === 'tree') {
    treeMod = await import(process.env.TREE_MODULE ? pathToFileURL(process.env.TREE_MODULE).href : pathToFileURL(join(REPO, 'src/tree.mjs')).href);
    tree = treeMod.parseTree(readFileSync(data(`tree-${N}.md`), 'utf8'));
  }
  const view = (path) => {
    const r = treeMod.renderTree(tree, { skills, groups: tk.groups, score: new Map(), ...(path ? { path } : {}) });
    return typeof r === 'string' ? r : r.text;
  };
  const flatMap = ARM === 'flat' ? flatText(N, skills) : null;
  if (ARM === 'tree') treeText = view();

  const lookup = async (k) => {
    const task = cands[k].prompt;
    const rec = { picks: [], opened: [], shown: [], kept: [], chars: { map: 0, find: 0 }, calls: 0, ms: 0, err: null };
    const call = async (prompt) => {
      const r = await ask(prompt, { model: MODEL });
      rec.calls++; rec.ms += r.ms;
      if (r.err) rec.err = r.err;
      return r;
    };
    const valid = (ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string' && tk.byId.has(id)) : []);
    let picks = [];
    if (ARM === 'flat') {
      rec.chars.map = flatMap.length;
      const r = await call(FLAT_ASK(task, flatMap));
      if (r.err) return rec;
      const o = parseObj(r.text);
      if (!o) return { ...rec, err: 'unparseable' };
      picks = valid(o.skills).slice(0, 3);
    } else if (ARM === 'tree') {
      rec.chars.map = treeText.length;
      const r = await call(TREE_ASK1(task, treeText));
      if (r.err) return rec;
      const o = parseObj(r.text);
      if (!o) return { ...rec, err: 'unparseable' };
      picks = valid(o.skills).slice(0, 3);
      const paths = (Array.isArray(o.open) ? o.open : []).filter((p) => typeof p === 'string').map((p) => p.replace(/^.*skillmap map\s+/, '').replace(/^→\s*/, '').replace(/:.*$/, '').trim()).filter((p) => p && treeMod.findNode(tree, p)).slice(0, 2);
      rec.opened = paths;
      if (paths.length) {
        const views = paths.map((p) => { const v = view(p); rec.chars.map += v.length; return `### skillmap map ${p}\n${v}`; }).join('\n\n');
        const r2 = await call(TREE_ASK2(task, views, picks));
        if (r2.err) return rec;
        const o2 = parseObj(r2.text);
        if (!o2) return { ...rec, err: 'unparseable' };
        picks = valid(o2.skills).slice(0, 3);
      }
    }
    rec.picks = picks;
    const f = facets[k] ?? [];
    const { rows } = tk.candidates({ skills, search: tk.search, groups: tk.groups, ids: picks, facets: f });
    rec.shown = rows.map((r) => r.id);
    rec.chars.find = rows.length ? findText(rows).length : 0;
    if (rows.length) {
      const r = await call(CHOOSE_ASK(task, rows));
      if (r.err) return rec;
      const arr = parseObj(r.text, '[', ']');
      if (!arr) return { ...rec, err: 'unparseable' };
      const ok = new Set(rec.shown);
      rec.kept = arr.filter((id) => ok.has(id)).slice(0, 2);
    }
    return rec;
  };
  await runCached(out(`arm-${process.env.VARIANT || ARM}-${N}.json`), keys, lookup, { label: `${ARM}-${N}` });
}

main();
