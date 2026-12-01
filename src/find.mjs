import { join } from 'node:path';
import { representatives } from './twins.mjs';
import { formatNote } from './feedback.mjs';

export const CAP = 12;
export const PER_FACET = 4;
export const DESC_CHARS = 500;
const MAX_LIKED = 2;

export function candidates({ skills, search, groups = [], score = new Map(), ids = [], facets = [] }) {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const { repOf, twinsOf } = representatives(skills, groups, score);
  const unknown = ids.filter((id) => !byId.has(id));
  const order = new Set();
  for (const id of ids) if (byId.has(id)) order.add(repOf(id));
  const qs = facets.map((f) => f.trim()).filter(Boolean);
  if (qs.length && !/^NONE\b/i.test(qs[0])) for (const q of qs) for (const r of search(q, PER_FACET)) order.add(repOf(r.id));
  const liked = [...score].filter(([id, f]) => f.score > 0 && byId.has(id)).sort((a, b) => b[1].score - a[1].score);
  const extraLiked = [...new Set(liked.map(([id]) => repOf(id)))].filter((id) => !order.has(id)).slice(0, MAX_LIKED);
  const rows = [...[...order].slice(0, CAP - extraLiked.length), ...extraLiked].map((id) => {
    const s = byId.get(id);
    const fb = score.get(id);
    return {
      id,
      path: join(s.path, 'SKILL.md'),
      description: s.description.replace(/\s+/g, ' ').trim().slice(0, DESC_CHARS),
      twins: twinsOf(id),
      feedback: fb ? { ...fb } : null,
      manualOnly: !!s.manualOnly,
      clients: s.clients,
    };
  });
  const rank = (r) => r.feedback?.score ?? 0;
  const sorted = rows.map((r, i) => ({ r, i })).sort((a, b) => rank(b.r) - rank(a.r) || a.i - b.i).map((x) => x.r);
  return { rows: sorted, unknown };
}

export const formatCandidates = (rows) =>
  rows
    .map((r) => {
      const tags = [r.twins.length && `twins: ${r.twins.join(', ')}`, r.manualOnly && 'manual only', r.clients.length < 2 && `clients: ${r.clients.join(', ')}`].filter(Boolean);
      const head = `### ${r.id}${tags.length ? ` (${tags.join('; ')})` : ''}`;
      return [head, r.path, r.description, r.feedback?.n > 0 && formatNote(r.feedback)].filter(Boolean).join('\n');
    })
    .join('\n\n') + '\n';
