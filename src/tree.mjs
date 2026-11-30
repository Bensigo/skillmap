// The skill tree: Node = {name, when, ids: string[], children: Node[]}, ids or children, never both.
// Tree = {children: Node[]}. A path is the slugs of the names from the top, joined by '/'.
import { representatives } from './twins.mjs';

export const UNSORTED = 'New, not yet sorted';
export const UNSORTED_LIMIT = 40;
export const DEFAULT_BUDGET = 8000;
const SEP = ' — ';
const OTHER = 'Other';

export const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const newNode = (name, when = '', ids = []) => ({ name, when, ids, children: [] });
const splitPath = (path) => String(path ?? '').split('/').map(slug).filter(Boolean);

export class UnknownPath extends Error {
  constructor(path, nearby) {
    super(`unknown path: ${path}`);
    this.nearby = nearby;
  }
}

function addChild(parent, node) {
  if (parent.ids.length) {
    parent.children.push(newNode(OTHER, '', parent.ids));
    parent.ids = [];
  }
  const taken = new Set(parent.children.map((c) => slug(c.name)));
  const base = node.name;
  for (let n = 2; taken.has(slug(node.name)); n++) node.name = `${base} ${n}`;
  parent.children.push(node);
  return node;
}

export function parseTree(text) {
  const root = { name: '', when: '', ids: [], children: [] };
  const stack = [root]; // stack[d] is the open node at depth d
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^(#{2,})\s*(.*)$/);
    if (h) {
      const depth = Math.min(h[1].length - 1, stack.length);
      const i = h[2].indexOf(SEP);
      const name = (i < 0 ? h[2] : h[2].slice(0, i)).trim() || 'Untitled';
      const when = i < 0 ? '' : h[2].slice(i + SEP.length).trim();
      stack.length = depth;
      stack.push(addChild(stack[depth - 1], newNode(name, when)));
    } else if (stack.length > 1 && !line.startsWith('#')) {
      const ids = line.replace(/`|\*\*/g, '').replace(/^[-*]\s+/, '').split(',').map((s) => s.trim()).filter(Boolean);
      const cur = stack[stack.length - 1];
      if (cur.children.length) addChild(cur, newNode(OTHER, '', ids));
      else cur.ids.push(...ids);
    }
  }
  return { children: root.children };
}

export function formatTree(tree) {
  const walk = (n, depth) =>
    `${'#'.repeat(depth + 1)} ${n.name}${n.when ? SEP + n.when : ''}\n${n.ids.length ? n.ids.join(', ') + '\n' : ''}` + n.children.map((c) => walk(c, depth + 1)).join('');
  return tree.children.map((n) => walk(n, 1)).join('\n');
}

export function findNode(tree, path) {
  const segs = splitPath(path);
  if (!segs.length) return null;
  let kids = tree.children;
  let node = null;
  for (const s of segs) {
    node = kids.find((c) => slug(c.name) === s);
    if (!node) return null;
    kids = node.children;
  }
  return node;
}

export function allPaths(tree) {
  const out = [];
  const walk = (n, prefix) => {
    const path = prefix ? `${prefix}/${slug(n.name)}` : slug(n.name);
    out.push({ path, node: n });
    n.children.forEach((c) => walk(c, path));
  };
  tree.children.forEach((n) => walk(n, ''));
  return out;
}

export function leafPaths(tree) {
  return allPaths(tree).filter((p) => !p.node.children.length).map((p) => ({ path: p.path, when: p.node.when, count: p.node.ids.length }));
}

export const countIds = (n) => (n.children.length ? n.children.reduce((a, c) => a + countIds(c), 0) : new Set(n.ids).size);

// What is installed, seen as the agent sees it: uninstalled ids hidden, twins collapsed to one representative,
// emptied nodes dropped. `fresh` is the installed skills (one per twin group) that sit in no leaf.
export function viewTree(tree, skills, groups, score = new Map()) {
  const installed = new Set(skills.map((s) => s.id));
  const { repOf } = representatives(skills, groups, score);
  const owner = new Map(); // representative -> the id that put it in the tree
  const mapped = new Set();
  const walk = (n) => {
    if (n.children.length) {
      const kids = n.children.map(walk).filter(Boolean);
      return kids.length ? { ...n, ids: [], children: kids } : null;
    }
    const ids = [];
    for (const id of n.ids) {
      mapped.add(repOf(id));
      if (!installed.has(id)) continue;
      const r = repOf(id);
      if (owner.has(r) && owner.get(r) !== id) continue;
      owner.set(r, id);
      if (!ids.includes(r)) ids.push(r);
    }
    return ids.length ? { ...n, ids } : null;
  };
  const view = { children: tree.children.map(walk).filter(Boolean) };
  const fresh = [];
  const seen = new Set();
  for (const s of skills) {
    const r = repOf(s.id);
    if (mapped.has(r) || seen.has(r)) continue;
    seen.add(r);
    fresh.push(r);
  }
  return { tree: view, fresh };
}

const headingLine = (n, depth, count) => `${'#'.repeat(depth + 2)} ${n.name}${n.when ? SEP + n.when : ''}${count ? ` (${n.count} skill${n.count === 1 ? '' : 's'})` : ''}`;
const hint = (path) => `→ skillmap map ${path}`;

// Shape of one render: how many heading levels show, and which leaves show their ids.
function drawNode(n, depth, state) {
  const leaf = !n.children.length;
  const idsShown = leaf && state.leaves.has(n);
  const kidsShown = !leaf && depth + 1 < state.levels;
  const needsHint = leaf ? !idsShown : !kidsShown;
  const lines = [headingLine(n, depth, needsHint)];
  if (idsShown) lines.push(n.ids.join(', '));
  if (kidsShown) for (const c of n.children) lines.push(...drawNode(c, depth + 1, state));
  if (needsHint) lines.push(hint(n.path));
  return lines;
}

const drawTops = (tops, state) => tops.map((n) => drawNode(n, 0, state).join('\n') + '\n').join('\n');

function decorate(nodes, prefix) {
  return nodes.map((n) => {
    const path = prefix ? `${prefix}/${slug(n.name)}` : slug(n.name);
    const out = { ...n, path, count: countIds(n) };
    out.children = decorate(n.children, path);
    return out;
  });
}

function nearby(tree, path) {
  const segs = splitPath(path);
  const last = segs[segs.length - 1] ?? '';
  const paths = allPaths(tree).map((p) => p.path);
  const score = (p) => (segs.length && p.startsWith(segs[0]) ? 2 : 0) + (last && p.includes(last) ? 1 : 0) + (p.split('/').some((s) => segs.includes(s)) ? 1 : 0);
  const ranked = paths.map((p) => ({ p, s: score(p) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.p.length - b.p.length);
  return (ranked.length ? ranked.map((x) => x.p) : tree.children.map((c) => slug(c.name))).slice(0, 8);
}

const unsortedPath = (path) => ['new', slug(UNSORTED)].includes(splitPath(path).join('-'));

export function renderTree(tree, { skills, groups = [], score = new Map(), path, budget = DEFAULT_BUDGET }) {
  const { tree: view, fresh } = viewTree(tree, skills, groups, score);
  const n = fresh.length;
  const trailer = `\n${n} skill${n === 1 ? ' is' : 's are'} not sorted yet. Run \`skillmap sort\` to file ${n === 1 ? 'it' : 'them'}.\n`;
  const unsortedHead = `## ${UNSORTED}`;

  let tops;
  let extra = '';
  if (path !== undefined && path !== '') {
    const node = findNode(view, path);
    if (!node) {
      if (n && unsortedPath(path)) return `${unsortedHead} (${n} skill${n === 1 ? '' : 's'})\n${fresh.join(', ')}\n`;
      throw new UnknownPath(path, nearby(view, path));
    }
    const segs = splitPath(path);
    tops = decorate([node], segs.slice(0, -1).join('/'));
  } else {
    tops = decorate(view.children, '');
    if (n) {
      extra = n <= UNSORTED_LIMIT ? `${unsortedHead}\n${fresh.join(', ')}\n` : `${unsortedHead} (${n} skills)\n${hint('new')}\n`;
      extra = (tops.length ? '\n' : '') + extra + trailer;
    }
  }

  const avail = budget - extra.length;
  const state = { levels: 1, leaves: new Set() };
  const byLevel = [tops];
  while (byLevel[byLevel.length - 1].some((x) => x.children.length)) byLevel.push(byLevel[byLevel.length - 1].flatMap((x) => x.children));
  const fits = () => drawTops(tops, state).length <= avail;
  if (path !== undefined && tops.length === 1 && !tops[0].children.length) state.leaves.add(tops[0]);
  while (state.levels < byLevel.length) {
    state.levels++;
    if (!fits()) {
      state.levels--;
      break;
    }
  }
  scan: for (let d = 0; d < state.levels; d++) {
    for (const leaf of byLevel[d].filter((x) => !x.children.length)) {
      if (state.leaves.has(leaf)) continue;
      state.leaves.add(leaf);
      if (!fits()) {
        state.leaves.delete(leaf);
        break scan;
      }
    }
  }
  return drawTops(tops, state) + extra;
}
