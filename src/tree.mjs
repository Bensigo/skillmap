import { representatives } from './twins.mjs';

export const UNSORTED = 'New, not yet sorted';
export const UNSORTED_LIMIT = 40;
export const DEFAULT_BUDGET = 48000;
const SEP = ' — ';
export const OTHER = 'Other';

export const slug = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
const segOf = (name, i) => slug(name) || `section-${i + 1}`;
export const newNode = (name, when = '', ids = []) => ({ name, when, ids, children: [] });
export const splitPath = (path) => String(path ?? '').split('/').map(slug).filter(Boolean);

export class UnknownPath extends Error {
  constructor(path, nearby) {
    super(`unknown path: ${path}`);
    this.nearby = nearby;
  }
}

export function addChild(parent, node) {
  if (parent.ids.length) {
    parent.children.push(newNode(OTHER, '', parent.ids));
    parent.ids = [];
  }
  const taken = new Set(parent.children.map((c, i) => segOf(c.name, i)));
  const base = node.name;
  for (let n = 2; taken.has(segOf(node.name, parent.children.length)); n++) node.name = `${base} ${n}`;
  parent.children.push(node);
  return node;
}

export function parseTree(text) {
  const root = { name: '', when: '', ids: [], children: [] };
  const openByDepth = [root];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^(#{2,})\s*(.*)$/);
    if (h) {
      const depth = Math.min(h[1].length - 1, openByDepth.length);
      const i = h[2].indexOf(SEP);
      const name = (i < 0 ? h[2] : h[2].slice(0, i)).trim() || 'Untitled';
      const when = i < 0 ? '' : h[2].slice(i + SEP.length).trim();
      openByDepth.length = depth;
      openByDepth.push(addChild(openByDepth[depth - 1], newNode(name, when)));
    } else if (openByDepth.length > 1 && !line.startsWith('#')) {
      const ids = line.replace(/`|\*\*/g, '').replace(/^[-*]\s+/, '').split(',').map((s) => s.trim()).filter(Boolean);
      const cur = openByDepth[openByDepth.length - 1];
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
    node = kids.find((c, i) => segOf(c.name, i) === s);
    if (!node) return null;
    kids = node.children;
  }
  return node;
}

export function allPaths(tree) {
  const out = [];
  const walk = (n, i, prefix) => {
    const path = prefix ? `${prefix}/${segOf(n.name, i)}` : segOf(n.name, i);
    out.push({ path, node: n });
    n.children.forEach((c, j) => walk(c, j, path));
  };
  tree.children.forEach((n, i) => walk(n, i, ''));
  return out;
}

export function leafPaths(tree) {
  return allPaths(tree).filter((p) => !p.node.children.length).map((p) => ({ path: p.path, when: p.node.when, count: p.node.ids.length }));
}

const collectIds = (n, into) => (n.children.length ? n.children.forEach((c) => collectIds(c, into)) : n.ids.forEach((id) => into.add(id)));
export const countIds = (n) => {
  const ids = new Set();
  collectIds(n, ids);
  return ids.size;
};

export function viewTree(tree, skills, groups, score = new Map()) {
  const installed = new Set(skills.map((s) => s.id));
  const { repOf } = representatives(skills, groups, score);
  const firstIdForRep = new Map();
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
      if (firstIdForRep.has(r) && firstIdForRep.get(r) !== id) continue;
      firstIdForRep.set(r, id);
      if (!ids.includes(r)) ids.push(r);
    }
    return ids.length ? { ...n, ids } : null;
  };
  const view = { children: tree.children.map(walk).filter(Boolean) };
  const unfiled = [];
  const seen = new Set();
  for (const s of skills) {
    const r = repOf(s.id);
    if (mapped.has(r) || seen.has(r)) continue;
    seen.add(r);
    unfiled.push(r);
  }
  return { tree: view, unfiled };
}

const headingLine = (n, depth, withCount) => `${'#'.repeat(depth + 2)} ${n.name}${n.when ? SEP + n.when : ''}${withCount ? ` (${n.count} skill${n.count === 1 ? '' : 's'})` : ''}`;
const hint = (path) => `→ skillmap map ${path}`;

function drawNode(n, depth, shown) {
  const leaf = !n.children.length;
  const idsShown = leaf && shown.leavesWithIds.has(n);
  const kidsShown = !leaf && depth + 1 < shown.headingLevels;
  const needsHint = leaf ? !idsShown : !kidsShown;
  const lines = [headingLine(n, depth, needsHint) + (needsHint ? ` ${hint(n.path)}` : '')];
  if (idsShown) lines.push(n.ids.join(', '));
  if (kidsShown) for (const c of n.children) lines.push(...drawNode(c, depth + 1, shown));
  return lines;
}

const drawTops = (tops, shown) => tops.map((n) => drawNode(n, 0, shown).join('\n') + '\n').join('\n');

function decorate(nodes, prefix) {
  return nodes.map((n, i) => {
    const path = prefix ? `${prefix}/${segOf(n.name, i)}` : segOf(n.name, i);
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
  return (ranked.length ? ranked.map((x) => x.p) : tree.children.map((c, i) => segOf(c.name, i))).slice(0, 8);
}

const unsortedPath = (path) => ['new', slug(UNSORTED)].includes(splitPath(path).join('-'));

export function renderTree(tree, { skills, groups = [], score = new Map(), path, budget = DEFAULT_BUDGET }) {
  const { tree: view, unfiled } = viewTree(tree, skills, groups, score);
  const n = unfiled.length;
  const trailer = `\n${n} skill${n === 1 ? ' is' : 's are'} not sorted yet. Run \`skillmap sort\` to file ${n === 1 ? 'it' : 'them'}.\n`;
  const unsortedHead = `## ${UNSORTED}`;

  const segs = splitPath(path);
  let tops;
  let extra = '';
  if (segs.length) {
    const node = findNode(view, path);
    if (!node) {
      if (n && unsortedPath(path)) return `${unsortedHead} (${n} skill${n === 1 ? '' : 's'})\n${unfiled.join(', ')}\n`;
      throw new UnknownPath(path, nearby(view, path));
    }
    tops = decorate([node], segs.slice(0, -1).join('/'));
  } else {
    tops = decorate(view.children, '');
    if (n) {
      extra = n <= UNSORTED_LIMIT ? `${unsortedHead}\n${unfiled.join(', ')}\n` : `${unsortedHead} (${n} skills)\n${hint('new')}\n`;
      extra = (tops.length ? '\n' : '') + extra + trailer;
    }
  }

  const avail = budget - extra.length;
  const shown = { headingLevels: 1, leavesWithIds: new Set() };
  const byLevel = [tops];
  while (byLevel[byLevel.length - 1].some((x) => x.children.length)) byLevel.push(byLevel[byLevel.length - 1].flatMap((x) => x.children));
  const fits = () => drawTops(tops, shown).length <= avail;
  if (segs.length && tops.length === 1 && !tops[0].children.length) shown.leavesWithIds.add(tops[0]);
  while (shown.headingLevels < byLevel.length) {
    shown.headingLevels++;
    if (!fits()) {
      shown.headingLevels--;
      break;
    }
  }
  scan: for (let d = 0; d < shown.headingLevels; d++) {
    for (const leaf of byLevel[d].filter((x) => !x.children.length)) {
      if (shown.leavesWithIds.has(leaf)) continue;
      shown.leavesWithIds.add(leaf);
      if (!fits()) {
        shown.leavesWithIds.delete(leaf);
        break scan;
      }
    }
  }
  return drawTops(tops, shown) + extra;
}
