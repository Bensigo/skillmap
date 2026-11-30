import { representatives } from './twins.mjs';

export const UNSORTED = 'New, not yet sorted';
const SEP = ' — ';

export function parseMap(text) {
  const sections = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^##(?!#)\s*(.*)$/);
    if (h) {
      const i = h[1].indexOf(SEP);
      cur = { name: (i < 0 ? h[1] : h[1].slice(0, i)).trim(), when: i < 0 ? '' : h[1].slice(i + SEP.length).trim(), ids: [] };
      sections.push(cur);
    } else if (cur && !line.startsWith('#')) {
      cur.ids.push(...line.replace(/`|\*\*/g, '').replace(/^[-*]\s+/, '').split(',').map((s) => s.trim()).filter(Boolean));
    }
  }
  return { sections };
}

export function formatMap(map) {
  return map.sections.map((s) => `## ${s.name}${s.when ? SEP + s.when : ''}\n${s.ids.join(', ')}\n`).join('\n');
}

export function viewMap(map, skills, groups, score = new Map()) {
  const installed = new Set(skills.map((s) => s.id));
  const { repOf } = representatives(skills, groups, score);
  const seen = new Set();
  const sections = [];
  for (const s of map.sections) {
    const ids = [];
    for (const id of s.ids) {
      if (!installed.has(id)) continue;
      const r = repOf(id);
      if (seen.has(r)) continue;
      seen.add(r);
      ids.push(r);
    }
    if (ids.length) sections.push({ ...s, ids });
  }
  // A twin group counts as filed when any member is in the map.
  const mapped = new Set(map.sections.flatMap((s) => s.ids).map(repOf));
  const fresh = [];
  for (const s of skills) {
    const r = repOf(s.id);
    if (seen.has(r) || mapped.has(r) || fresh.includes(r)) continue;
    fresh.push(r);
  }
  if (fresh.length) sections.push({ name: UNSORTED, when: '', ids: fresh });
  return { sections };
}

export const unsortedIds = (view) => view.sections.find((s) => s.name === UNSORTED)?.ids ?? [];

export function mergeSort(map, assignments) {
  const sections = map.sections.map((s) => ({ ...s, ids: [...s.ids] }));
  const have = new Set(sections.flatMap((s) => s.ids));
  const find = (name) => {
    const key = name.split(SEP)[0].trim().toLowerCase();
    return sections.find((s) => s.name.toLowerCase() === key);
  };
  for (const [id, name] of Object.entries(assignments)) {
    if (have.has(id) || typeof name !== 'string' || !name.trim() || name.trim() === UNSORTED) continue;
    let s = find(name);
    if (!s) sections.push((s = { name: name.split(SEP)[0].trim(), when: '', ids: [] }));
    s.ids.push(id);
    have.add(id);
  }
  return { sections };
}
