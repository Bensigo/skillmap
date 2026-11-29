import { tokens } from './bm25.mjs';

const jaccard = (a, b) => {
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter || 1);
};

export const MIN_SIMILARITY = 0.15;

// Empty taskText weighs every event 1; `find` must not use that path (see cmdFind).
export function feedbackFor(events, taskText = '') {
  const q = new Set(tokens(taskText));
  const out = new Map();
  const add = (id, delta) => {
    const cur = out.get(id) ?? { score: 0, n: 0 };
    out.set(id, { score: cur.score + delta, n: cur.n + 1 });
  };
  for (const e of events) {
    const w = q.size ? jaccard(new Set(tokens(e.task)), q) : 1;
    if (w < MIN_SIMILARITY) continue;
    if (e.verdict === 'good') {
      add(e.skill, w);
      if (e.over) add(e.over, -w);
    } else if (e.verdict === 'bad') {
      add(e.skill, -w);
    }
  }
  return out;
}

export function parseEvents(jsonl) {
  const events = [];
  for (const line of jsonl.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e.skill === 'string' && (e.verdict === 'good' || e.verdict === 'bad') && typeof e.task === 'string' && (e.over === undefined || typeof e.over === 'string')) events.push(e);
    } catch {
      // A torn or foreign line must not break lookups.
    }
  }
  return events;
}

export const formatNote = ({ score, n }) => `feedback: ${score >= 0 ? '+' : '-'}${Math.abs(score).toFixed(1)} over ${n} similar task${n === 1 ? '' : 's'}`;
