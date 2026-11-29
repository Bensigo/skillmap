// E1: index the whole SKILL.md body, with name/description fields weighted more.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIndex } from '../src/bm25.mjs';
export function withBody(catalog, maxBody = 4000) {
  return catalog.map((s) => {
    const body = readFileSync(join(s.path, 'SKILL.md'), 'utf8').replace(/^---[\s\S]*?---/, '').replace(/```[\s\S]*?```/g, ' ');
    return { ...s, headings: `${s.description} ${s.headings} ${body.slice(0, maxBody)}` };
  });
}
