// Grow the skill tree with a model: bootstrap, file, split, regroup (see docs/tree.md).
// Every step reads the current tree and applies only the difference, so a rerun converges.
import { parseTree, slug, newNode, findNode, leafPaths, viewTree } from './tree.mjs';

export const DEFAULT_LLM = 'claude -p --model sonnet --tools "" --no-session-persistence --setting-sources "" --strict-mcp-config';
export const DEFAULT_LIMITS = { batch: 120, maxLeaf: 40, maxRoot: 15 };
const OTHER = 'Other';

const line = (s) => `${s.id} :: ${s.description.replace(/\s+/g, ' ').slice(0, 170)}`;

// ---- prompts: the first line names the step ----

export const bootstrapPrompt = (skills) =>
  `TASK: bootstrap\nGroup these agent skills into a table of contents a coding agent will read before searching the catalog. Make 8 to 15 domains, each with 2 to 6 sections. Reply with only Markdown: a line \`## <domain> — <when to look here, 6-14 words>\` for each domain, and under it a line \`### <section> — <when to look here, 6-14 words>\` for each section. No skill ids. Names use the plain words a user would use for that kind of work.\n\nSKILLS:\n${skills.map((s) => s.id).join('\n')}\n`;

export const filePrompt = (leaves, batch) =>
  `TASK: file\nA table of contents groups agent skills into sections. File each skill below into the best section, or into two sections when it clearly belongs to both. Reply with only JSON: {"<skill id>": ["<section path>"]} or {"<skill id>": ["<section path>", "<section path>"]}, using paths exactly as written. If no section fits, you may name a new section one level under an existing domain path, in the same plain words, as <domain path>/<new section>.\n\nSECTIONS:\n${leaves.map((l) => `- ${l.path}${l.when ? ` — ${l.when}` : ''}`).join('\n')}\n\nSKILLS:\n${batch.map(line).join('\n')}\n`;

export const splitPrompt = (leaf, skills) =>
  `TASK: split\nThe section "${leaf.name}"${leaf.when ? ` (${leaf.when})` : ''} holds ${skills.length} skills, too many to read at once. Split it into 2 to 6 sub-sections and assign every skill to one. Reply with only JSON: {"sections": [{"name": "<sub-section name>", "when": "<when to look here, 6-14 words>", "ids": ["<skill id>"]}]}.\n\nSKILLS:\n${skills.map(line).join('\n')}\n`;

export const regroupPrompt = (nodes) =>
  `TASK: regroup\nA table of contents has ${nodes.length} top-level sections, too many to read at once. Group them under 8 to 12 domains. Reply with only JSON: {"domains": [{"name": "<domain name>", "when": "<when to look here, 6-14 words>", "sections": ["<section name>"]}]}. Every section appears in exactly one domain; use section names exactly as written.\n\nSECTIONS:\n${nodes.map((n) => `- ${n.name}${n.when ? ` — ${n.when}` : ''}`).join('\n')}\n`;

// ---- reply parsers: defensive, never throw ----

function parseJson(reply) {
  const text = String(reply ?? '');
  const starts = [text.indexOf('{'), text.indexOf('[')].filter((i) => i >= 0).sort((a, b) => a - b);
  for (const a of starts) {
    const b = text.lastIndexOf(text[a] === '{' ? '}' : ']');
    if (b <= a) continue;
    try {
      return JSON.parse(text.slice(a, b + 1));
    } catch {}
  }
  return null;
}

const isObject = (x) => x && typeof x === 'object' && !Array.isArray(x);
const str = (x) => (typeof x === 'string' ? x.trim() : '');

// -> Tree of empty leaves, or null
export function parseBootstrapReply(reply) {
  const tree = parseTree(String(reply ?? '').replace(/```[a-z]*\n?/gi, ''));
  const clear = (n) => ((n.ids = []), n.children.forEach(clear));
  tree.children.forEach(clear);
  return leafPaths(tree).length ? tree : null;
}

// -> Map<id, string[]>: at most 2 paths per asked id
export function parseFileReply(reply, askedIds) {
  const obj = parseJson(reply);
  const out = new Map();
  if (!isObject(obj)) return out;
  for (const [id, v] of Object.entries(obj)) {
    if (!askedIds.has(id)) continue;
    const paths = [...new Set((Array.isArray(v) ? v : [v]).map(str).filter(Boolean))].slice(0, 2);
    if (paths.length) out.set(id, paths);
  }
  return out;
}

// -> [{name, when, ids}] with at least 2 sections, or null
export function parseSplitReply(reply, leafIds) {
  const obj = parseJson(reply);
  const list = Array.isArray(obj) ? obj : obj?.sections;
  if (!Array.isArray(list)) return null;
  const known = new Set(leafIds);
  const taken = new Set();
  const out = [];
  for (const s of list.slice(0, 8)) {
    const name = str(s?.name);
    if (!name || !Array.isArray(s.ids)) continue;
    const ids = s.ids.filter((id) => known.has(id) && !taken.has(id));
    ids.forEach((id) => taken.add(id));
    const same = out.find((o) => slug(o.name) === slug(name));
    if (same) same.ids.push(...ids);
    else out.push({ name, when: str(s.when), ids });
  }
  return out.filter((s) => s.ids.length).length >= 2 ? out : null;
}

// -> [{name, when, sections: string[]}] with at least 2 domains, or null
export function parseRegroupReply(reply, sectionNames) {
  const obj = parseJson(reply);
  const list = Array.isArray(obj) ? obj : obj?.domains;
  if (!Array.isArray(list)) return null;
  const bySlug = new Map(sectionNames.map((n) => [slug(n), n]));
  const taken = new Set();
  const out = [];
  for (const d of list) {
    const name = str(d?.name);
    if (!name || !Array.isArray(d.sections)) continue;
    const sections = d.sections.map((x) => bySlug.get(slug(str(x)))).filter((n) => n && !taken.has(n));
    sections.forEach((n) => taken.add(n));
    if (sections.length) out.push({ name, when: str(d.when), sections });
  }
  return out.length >= 2 ? out : null;
}

// ---- steps ----

const titleCase = (seg) => seg.replace(/-+/g, ' ').replace(/^./, (c) => c.toUpperCase());

// The leaf a model-named path points at; a new leaf one level under an existing branch is created.
function leafFor(tree, rawPath) {
  const segs = String(rawPath).split('/').map(slug).filter(Boolean);
  const node = findNode(tree, segs.join('/'));
  if (node) return node.children.length ? null : node;
  if (segs.length < 2) return null;
  const parent = findNode(tree, segs.slice(0, -1).join('/'));
  if (!parent || !parent.children.length) return null;
  const leaf = newNode(titleCase(segs[segs.length - 1]));
  parent.children.push(leaf);
  return leaf;
}

function applyFiling(tree, assignments) {
  let changed = false;
  for (const [id, paths] of assignments) {
    for (const leaf of new Set(paths.map((p) => leafFor(tree, p)).filter(Boolean))) {
      if (leaf.ids.includes(id)) continue;
      leaf.ids.push(id);
      changed = true;
    }
  }
  return changed;
}

// `live` are the leaf's installed ids; uninstalled ones ride along in Other.
function applySplit(leaf, sections, live, ghosts) {
  const placed = new Set(sections.flatMap((s) => s.ids));
  const rest = [...live.filter((id) => !placed.has(id)), ...ghosts];
  const kids = sections.map((s) => newNode(s.name, s.when, s.ids));
  if (rest.length) {
    const other = kids.find((k) => slug(k.name) === slug(OTHER));
    if (other) other.ids.push(...rest);
    else kids.push(newNode(OTHER, '', rest));
  }
  leaf.ids = [];
  leaf.children = kids.filter((k) => k.ids.length);
  return leaf.children;
}

function pruneEmpty(nodes) {
  return nodes.filter((n) => ((n.children = pruneEmpty(n.children)), n.ids.length || n.children.length));
}

export async function sortTree(tree, skills, ask, { groups = [], limits = {}, onStep = () => {} } = {}) {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const byId = new Map(skills.map((s) => [s.id, s]));
  const work = structuredClone({ children: tree.children });
  let calls = 0;
  const step = () => onStep(structuredClone(work));
  const call = async (prompt) => (calls++, String((await ask(prompt)) ?? ''));
  const fresh = () => viewTree(work, skills, groups).fresh;

  // 1. bootstrap
  if (!work.children.length && skills.length) {
    const next = parseBootstrapReply(await call(bootstrapPrompt(skills)));
    if (next) {
      work.children = next.children;
      step();
    }
  }

  // 2. file
  if (work.children.length) {
    const todo = fresh();
    for (let i = 0; i < todo.length; i += lim.batch) {
      const batch = todo.slice(i, i + lim.batch).map((id) => byId.get(id));
      const reply = await call(filePrompt(leafPaths(work), batch));
      if (applyFiling(work, parseFileReply(reply, new Set(batch.map((s) => s.id))))) step();
    }
  }

  // 3. split
  const queue = [];
  const collect = (nodes) => nodes.forEach((n) => (n.children.length ? collect(n.children) : queue.push(n)));
  collect(work.children);
  while (queue.length) {
    const leaf = queue.shift();
    const live = viewTree({ children: [leaf] }, skills, groups).tree.children[0]?.ids ?? [];
    if (live.length <= lim.maxLeaf) continue;
    const sections = parseSplitReply(await call(splitPrompt(leaf, live.map((id) => byId.get(id)))), live);
    if (!sections) continue;
    const size = live.length;
    const ghosts = leaf.ids.filter((id) => !byId.has(id));
    const kids = applySplit(leaf, sections, live, ghosts);
    step();
    queue.push(...kids.filter((k) => k.ids.length < size));
  }

  // 4. regroup
  if (work.children.length > lim.maxRoot) {
    const domains = parseRegroupReply(await call(regroupPrompt(work.children)), work.children.map((n) => n.name));
    if (domains) {
      const byName = new Map(work.children.map((n) => [n.name, n]));
      const grouped = new Set(domains.flatMap((d) => d.sections));
      const next = domains.map((d) => ({ ...newNode(d.name, d.when), children: d.sections.map((n) => byName.get(n)) }));
      const left = work.children.filter((n) => !grouped.has(n.name));
      if (left.length) next.push({ ...newNode(OTHER), children: left });
      if (next.length < work.children.length) {
        work.children = next;
        step();
      }
    }
  }

  // 5. drop empty leaves, once nothing is left to file into them
  const unfiled = fresh();
  const count = (nodes) => nodes.reduce((a, n) => a + 1 + count(n.children), 0);
  const nodesBefore = count(work.children);
  if (!unfiled.length) work.children = pruneEmpty(work.children);
  if (count(work.children) !== nodesBefore) step();

  return { tree: work, calls, unfiled };
}
