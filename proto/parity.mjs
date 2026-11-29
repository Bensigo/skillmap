// Parity: the CLI's candidates() vs proto/hybrid.mjs candidates() on the 200 held-out messages.
// Uses the stored picks and facets, no feedback, twins not collapsed, index built from catalog.json.
// usage: SET=2 node proto/parity.mjs
process.env.SET ??= '2';
const { candidates: legacy } = await import('./hybrid.mjs');
const { candidates } = await import('../src/find.mjs');
const { buildIndex } = await import('../src/bm25.mjs');
const { readFileSync } = await import('node:fs');
const here = (f) => new URL(f, import.meta.url);
const SET = process.env.SET;
const catalog = JSON.parse(readFileSync(here('./catalog.json')));
const gold = JSON.parse(readFileSync(here(`./gold${SET}.local.json`)));
const picks = JSON.parse(readFileSync(here(`./picks${SET}-sonnet.local.json`)));
const facets = JSON.parse(readFileSync(here(`./facets${SET}-sonnet-toc0.local.json`)));
const search = buildIndex(catalog);
const known = new Set(catalog.map((s) => s.id));

let exact = 0;
const bad = [];
for (const g of gold) {
  const a = legacy(g.i);
  const { rows } = candidates({ skills: catalog, search, groups: [], ids: (picks[g.i]?.skills ?? []).filter((id) => known.has(id)), facets: facets[g.i] ?? [] });
  const b = rows.map((r) => r.id);
  if (a.length === b.length && a.every((id, k) => id === b[k])) exact++;
  else bad.push({ i: g.i, legacy: a, cli: b });
}
console.log(`${exact} of ${gold.length} match exactly (same ids, same order)`);
for (const m of bad.slice(0, 10)) {
  const only = (x, y) => x.filter((id) => !y.includes(id));
  console.log(`  #${m.i}: legacy-only [${only(m.legacy, m.cli)}] cli-only [${only(m.cli, m.legacy)}]`);
}
if (bad.length > 10) console.log(`  ...and ${bad.length - 10} more`);
