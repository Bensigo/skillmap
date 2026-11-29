// One scorer for every retrieval method, on a fixed tune/test split of the gold key.
// A method is (query, k) => [{id, score}]. Gold excludes process skills (pstack, superpowers, ...),
// which playbooks route; skillmap's job is domain skills. "None" messages check abstention.
import { readFileSync, existsSync } from 'node:fs';
import { duplicateGroups } from '../src/dupes.mjs';

const here = (f) => new URL(f, import.meta.url);
export const catalog = JSON.parse(readFileSync(here('./catalog.json')));
export const cands = JSON.parse(readFileSync(here('./candidates.local.json')));
export const rewrites = JSON.parse(readFileSync(here('./rewrites.local.json')));
const gold = JSON.parse(readFileSync(here('./gold.local.json')));

export const isProcess = (id) =>
  /^(superpowers|pstack|feature-dev|code-review|claude-md-management):/.test(id) ||
  ['brainstorming', 'grill-me', 'diagnose', 'to-issues', 'code-review', 'security-review', 'deep-research', 'anthropic-skills:deep-research', 'tdd', 'bensigo-ai-workflow'].includes(id);

const twin = new Map();
for (const g of duplicateGroups(catalog)) for (const id of g) twin.set(id, g);
const expand = (ids) => new Set(ids.flatMap((id) => twin.get(id) ?? [id]));

// tune = the first 120-message key (all of it). test = the second, 200-message key, held out:
// no method choice or threshold is made by looking at it.
const load = (f) => (existsSync(here(f)) ? JSON.parse(readFileSync(here(f))) : null);
export function split(name) {
  if (name === 'tune') {
    return gold.map((g) => {
      const domain = g.gold.filter((id) => !isProcess(id));
      const q = rewrites[g.i] ?? '';
      return { i: g.i, raw: cands[g.i].prompt, query: /^NONE\b/i.test(q) ? '' : q, want: expand(domain), none: g.gold.length === 0 };
    });
  }
  const g2 = load('./gold2.local.json'), c2 = load('./candidates2.local.json'), r2 = load('./rewrites2.local.json') ?? {};
  return g2.map((g) => {
    const q = r2[g.i] ?? '';
    return { i: g.i, raw: c2[g.i].prompt, query: /^NONE\b/i.test(q) ? '' : q, want: expand(g.domain), none: !g.domain.length && !g.process.length };
  });
}

// recall@k on messages with a domain gold skill; abstain = share of "none" messages with an empty result.
export function score(rows, method, { ks = [1, 3, 5, 8], useRaw = false } = {}) {
  const lab = rows.filter((r) => r.want.size);
  const nones = rows.filter((r) => r.none);
  const out = {};
  for (const k of ks) {
    let hit = 0;
    for (const r of lab) if (method(useRaw ? r.raw : r.query, k).some((x) => r.want.has(x.id))) hit++;
    out[`r@${k}`] = Math.round((100 * hit) / lab.length);
  }
  out.abstain = `${nones.filter((r) => !(useRaw ? r.raw : r.query) || method(useRaw ? r.raw : r.query, 8).length === 0).length}/${nones.length}`;
  out.n = lab.length;
  return out;
}

// For a method that decides its own list length: hit = a gold skill is shown, noise = non-gold skills shown.
export function scoreCut(rows, method) {
  const lab = rows.filter((r) => r.want.size);
  const nones = rows.filter((r) => r.none);
  let hit = 0, noise = 0, shown = 0, noneShown = 0;
  for (const r of lab) {
    const res = r.query ? method(r.query) : [];
    shown += res.length;
    if (res.some((x) => r.want.has(x.id))) hit++;
    noise += res.filter((x) => !r.want.has(x.id)).length;
  }
  for (const r of nones) noneShown += r.query ? method(r.query).length : 0;
  return {
    hit: Math.round((100 * hit) / lab.length),
    shown: +(shown / lab.length).toFixed(1),
    noise: +(noise / lab.length).toFixed(1),
    noneShown: +(noneShown / nones.length).toFixed(1),
    n: lab.length,
  };
}
