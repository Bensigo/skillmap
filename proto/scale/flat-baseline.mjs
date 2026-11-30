// Grow today's flat map (the 44-section toc) to a larger catalog the way `skillmap sort` does it now:
// file unfiled skills into existing sections (new section only when none fits), 120 new skills per model call.
// usage: N=<catalog size> node flat-baseline.mjs     -> data/flat-<n>.md (built from the largest smaller flat-<m>.md, else toc.local.md)
// Uses the frozen 3a7ac32 copies of sort/map/twins/dupes, so it never changes with src/.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { data, priv, loadCatalog, ask } from './lib.mjs';
import { parseMap, formatMap, viewMap, mergeSort, unsortedIds } from './frozen/map.mjs';
import { incrementalPrompt, parseAssignments } from './frozen/sort.mjs';
import { duplicateGroups } from './frozen/dupes.mjs';

const BATCH = 120;
const mapFile = (n) => data(`flat-${n}.md`);

export function startingMap(n) {
  const prev = readdirSync(data('.')).map((f) => f.match(/^flat-(\d+)\.md$/)).filter(Boolean).map((m) => Number(m[1])).filter((m) => m < n).sort((a, b) => b - a)[0];
  return prev ? { text: readFileSync(mapFile(prev), 'utf8'), from: `flat-${prev}.md` } : { text: readFileSync(priv('toc.local.md'), 'utf8'), from: 'toc.local.md' };
}

// The map text an agent reads: the file plus, for skills not filed yet, the "New, not yet sorted" section.
export function flatText(n, skills) {
  const text = readFileSync(mapFile(n), 'utf8');
  const filed = new Set(parseMap(text).sections.flatMap((s) => s.ids));
  const left = skills.map((s) => s.id).filter((id) => !filed.has(id));
  return left.length ? `${text.trimEnd()}\n\n## New, not yet sorted\n${left.join(', ')}\n` : text;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = process.env.N;
  const skills = loadCatalog(n);
  const byId = new Map(skills.map((s) => [s.id, s]));
  const groups = duplicateGroups(skills);
  const start = startingMap(n);
  let map = parseMap(start.text);
  const stats = { calls: 0, errors: 0, unparseable: 0, timeouts: 0 };
  let stalled = 0;
  if (!unsortedIds(viewMap(map, skills, groups)).length) {
    writeFileSync(mapFile(n), start.text);
    console.log(`nothing to file; copied ${start.from} to data/flat-${n}.md`);
    process.exit(0);
  }
  console.log(`growing flat map from ${start.from} to ${n} skills`);
  while (stalled < 2) {
    const fresh = unsortedIds(viewMap(map, skills, groups));
    if (!fresh.length) break;
    console.log(`${fresh.length} unfiled, ${map.sections.length} sections`);
    let progressed = 0;
    for (let i = 0; i < fresh.length; i += BATCH) {
      const batch = fresh.slice(i, i + BATCH);
      const r = await ask(incrementalPrompt(map, batch.map((id) => byId.get(id))), { model: 'sonnet', timeout: 600000 });
      stats.calls++;
      if (r.err) { stats[r.err === 'timeout' ? 'timeouts' : 'errors']++; continue; }
      const a = parseAssignments(r.text, new Set(batch));
      if (!Object.keys(a).length) { stats.unparseable++; continue; }
      map = mergeSort(map, a);
      progressed += Object.keys(a).length;
      writeFileSync(mapFile(n), formatMap(map));
    }
    stalled = progressed ? 0 : stalled + 1;
  }
  writeFileSync(mapFile(n), formatMap(map));
  console.log(`wrote data/flat-${n}.md: ${map.sections.length} sections, ${unsortedIds(viewMap(map, skills, groups)).length} left unfiled, ${JSON.stringify(stats)}`);
}
