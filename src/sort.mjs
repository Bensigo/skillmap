import { parseTree, slug, newNode, findNode, leafPaths, viewTree, addChild, splitPath, OTHER } from './tree.mjs';
import { representatives } from './twins.mjs';

export const DEFAULT_LLM = 'claude -p --model sonnet --tools "" --no-session-persistence --setting-sources "" --strict-mcp-config';
export const DEFAULT_LIMITS = { batch: 120, maxLeaf: 40, maxRoot: 15 };

const line = (s) => `${s.id} :: ${s.description.replace(/\s+/g, ' ').slice(0, 170)}`;

export const bootstrapPrompt = (skills) =>
  `TASK: bootstrap\nGroup these agent skills into a table of contents a coding agent will read before searching the catalog. Make 8 to 15 domains, each with 2 to 6 sections. Reply with only Markdown: a line \`## <domain> — <when to look here, 6-14 words>\` for each domain, and under it a line \`### <section> — <when to look here, 6-14 words>\` for each section. No skill ids. Names use the plain words a user would use for that kind of work.\n\nSKILLS:\n${skills.map((s) => s.id).join('\n')}\n`;

export const filePrompt = (leaves, batch) =>
  `TASK: file\nA table of contents groups agent skills into sections. File each skill below into the best section, or into two sections when it clearly belongs to both. Reply with only JSON: {"<skill id>": ["<section path>"]} or {"<skill id>": ["<section path>", "<section path>"]}, using paths exactly as written. If no section fits, you may name a new section one level under an existing domain path, in the same plain words, as <domain path>/<new section>.\n\nSECTIONS:\n${leaves.map((l) => `- ${l.path}${l.when ? ` — ${l.when}` : ''}`).join('\n')}\n\nSKILLS:\n${batch.map(line).join('\n')}\n`;

export const splitPrompt = (leaf, skills) =>
  `TASK: split\nThe section "${leaf.name}"${leaf.when ? ` (${leaf.when})` : ''} holds ${skills.length} skills, too many to read at once. Split it into 2 to 6 sub-sections and assign every skill to one. Reply with only JSON: {"sections": [{"name": "<sub-section name>", "when": "<when to look here, 6-14 words>", "ids": ["<skill id>"]}]}.\n\nSKILLS:\n${skills.map(line).join('\n')}\n`;

export const regroupPrompt = (nodes) =>
  `TASK: regroup\nA table of contents has ${nodes.length} top-level sections, too many to read at once. Group them under 8 to 12 domains. Reply with only JSON: {"domains": [{"name": "<domain name>", "when": "<when to look here, 6-14 words>", "sections": ["<section name>"]}]}. Every section appears in exactly one domain; use section names exactly as written.\n\nSECTIONS:\n${nodes.map((n) => `- ${n.name}${n.when ? ` — ${n.when}` : ''}`).join('\n')}\n`;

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
const clean = (x) => str(x).replace(/\s+/g, ' ').replace(/^(["'`\u201c\u2018])(.*)(["'`\u201d\u2019])$/, '$2').replace(/^#+\s*/, '').trim();
const cleanName = (x) => clean(x).replaceAll(' \u2014 ', ' - ');

export function parseBootstrapReply(reply) {
  const tree = parseTree(String(reply ?? '').replace(/```[a-z]*\n?/gi, ''));
  const clear = (n) => ((n.ids = []), n.children.forEach(clear));
  tree.children.forEach(clear);
  return leafPaths(tree).length ? tree : null;
}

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

export function parseSplitReply(reply, leafIds) {
  const obj = parseJson(reply);
  const list = Array.isArray(obj) ? obj : obj?.sections;
  if (!Array.isArray(list)) return null;
  const known = new Set(leafIds);
  const taken = new Set();
  const out = [];
  for (const s of list.slice(0, 8)) {
    const name = cleanName(s?.name);
    if (!name || !Array.isArray(s.ids)) continue;
    const ids = s.ids.filter((id) => known.has(id) && !taken.has(id));
    ids.forEach((id) => taken.add(id));
    const same = out.find((o) => slug(o.name) === slug(name));
    if (same) same.ids.push(...ids);
    else out.push({ name, when: clean(s.when), ids });
  }
  return out.filter((s) => s.ids.length).length >= 2 ? out : null;
}

export function parseRegroupReply(reply, sectionNames) {
  const obj = parseJson(reply);
  const list = Array.isArray(obj) ? obj : obj?.domains;
  if (!Array.isArray(list)) return null;
  const bySlug = new Map(sectionNames.map((n) => [slug(n), n]));
  const taken = new Set();
  const out = [];
  for (const d of list) {
    const name = cleanName(d?.name);
    if (!name || !Array.isArray(d.sections)) continue;
    const sections = d.sections.map((x) => bySlug.get(slug(str(x)))).filter((n) => n && !taken.has(n));
    sections.forEach((n) => taken.add(n));
    if (sections.length) out.push({ name, when: clean(d.when), sections });
  }
  return out.length >= 2 ? out : null;
}

const titleCase = (seg) => seg.replace(/-+/g, ' ').replace(/^./, (c) => c.toUpperCase());

function findOrAddLeaf(tree, rawPath) {
  const segs = splitPath(rawPath);
  const node = findNode(tree, segs.join('/'));
  if (node) return node.children.length ? null : node;
  if (!segs.length) return null;
  const flat = !tree.children.some((c) => c.children.length);
  const parent = segs.length === 1 ? (flat ? tree : null) : findNode(tree, segs.slice(0, -1).join('/'));
  return parent ? addChild(parent, newNode(titleCase(segs[segs.length - 1]))) : null;
}

function applyFiling(tree, assignments) {
  let changed = false;
  for (const [id, paths] of assignments) {
    for (const leaf of new Set(paths.map((p) => findOrAddLeaf(tree, p)).filter(Boolean))) {
      if (leaf.ids.includes(id)) continue;
      leaf.ids.push(id);
      changed = true;
    }
  }
  return changed;
}

function applySplit(leaf, sections, installedIds, uninstalledIds) {
  const placed = new Set(sections.flatMap((s) => s.ids));
  const rest = [...installedIds.filter((id) => !placed.has(id)), ...uninstalledIds];
  leaf.ids = [];
  leaf.children = [];
  for (const s of sections) if (s.ids.length) addChild(leaf, newNode(s.name, s.when, s.ids));
  if (rest.length) {
    const other = leaf.children.find((k) => slug(k.name) === slug(OTHER));
    if (other) other.ids.push(...rest);
    else addChild(leaf, newNode(OTHER, '', rest));
  }
  return leaf.children;
}

function pruneEmpty(nodes) {
  let removed = 0;
  const kept = nodes.filter((n) => {
    const inner = pruneEmpty(n.children);
    n.children = inner.kept;
    removed += inner.removed;
    if (n.ids.length || n.children.length) return true;
    removed++;
    return false;
  });
  return { kept, removed };
}

export async function sortTree(tree, skills, ask, { groups = [], limits = {}, onStep = () => {} } = {}) {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const byId = new Map(skills.map((s) => [s.id, s]));
  const { repOf } = representatives(skills, groups);
  const work = { ids: [], ...structuredClone({ children: tree.children }) };
  let calls = 0;
  let saves = 0;
  const step = () => (saves++, onStep(structuredClone({ children: work.children })));
  const call = async (prompt) => (calls++, String((await ask(prompt)) ?? ''));
  const unfiledNow = () => viewTree(work, skills, groups).unfiled;
  const shownCount = (ids) => new Set(ids.filter((id) => byId.has(id)).map(repOf)).size;

  if (!work.children.length && skills.length) {
    const next = parseBootstrapReply(await call(bootstrapPrompt(skills)));
    if (next) {
      work.children = next.children;
      step();
    }
  }

  if (work.children.length) {
    const todo = unfiledNow();
    for (let i = 0; i < todo.length; i += lim.batch) {
      const batch = todo.slice(i, i + lim.batch).map((id) => byId.get(id));
      const reply = await call(filePrompt(leafPaths(work), batch));
      if (applyFiling(work, parseFileReply(reply, new Set(batch.map((s) => s.id))))) step();
    }
  }

  const queue = [];
  const collect = (nodes) => nodes.forEach((n) => (n.children.length ? collect(n.children) : queue.push(n)));
  collect(work.children);
  while (queue.length) {
    const leaf = queue.shift();
    const members = new Map();
    for (const id of new Set(leaf.ids)) if (byId.has(id)) members.set(repOf(id), [...(members.get(repOf(id)) ?? []), id]);
    const live = [...members.keys()];
    if (live.length <= lim.maxLeaf) continue;
    const sections = parseSplitReply(await call(splitPrompt(leaf, live.map((id) => byId.get(id)))), live);
    if (!sections) continue;
    const stored = [...new Set(leaf.ids)];
    const filed = sections.map((s) => ({ ...s, ids: s.ids.flatMap((r) => members.get(r)) }));
    const kids = applySplit(leaf, filed, stored.filter((id) => byId.has(id)), stored.filter((id) => !byId.has(id)));
    step();
    queue.push(...kids.filter((k) => shownCount(k.ids) < live.length));
  }

  if (work.children.length > lim.maxRoot) {
    const domains = parseRegroupReply(await call(regroupPrompt(work.children)), work.children.map((n) => n.name));
    if (domains) {
      const byName = new Map(work.children.map((n) => [n.name, n]));
      const grouped = new Set(domains.flatMap((d) => d.sections));
      const root = { ids: [], children: [] };
      for (const d of domains) {
        const domain = addChild(root, newNode(d.name, d.when));
        for (const name of d.sections) addChild(domain, byName.get(name));
      }
      const left = work.children.filter((n) => !grouped.has(n.name));
      if (left.length) {
        const other = addChild(root, newNode(OTHER));
        for (const n of left) addChild(other, n);
      }
      if (grouped.size >= 0.75 * work.children.length && root.children.length <= lim.maxRoot && root.children.length < work.children.length) {
        work.children = root.children;
        step();
      }
    }
  }

  const unfiled = unfiledNow();
  if (!unfiled.length) {
    const pruned = pruneEmpty(work.children);
    work.children = pruned.kept;
    if (pruned.removed) step();
  }

  return { tree: { children: work.children }, calls, saves, unfiled };
}
