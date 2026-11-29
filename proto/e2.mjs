import { catalog, split, score } from './bench.mjs';
import { buildIndex } from '../src/bm25.mjs';
import { readFileSync } from 'node:fs';
const cards = JSON.parse(readFileSync(new URL('./cards-haiku.local.json', import.meta.url)));
const card = (s) => cards[s.id] ?? { requests: [], terms: '' };
const variants = {
  base: (s) => s,
  cardsOnly: (s) => ({ ...s, description: `${card(s).requests.join('. ')} ${card(s).terms}`, triggers: '', headings: '' }),
  descPlusCards: (s) => ({ ...s, headings: `${card(s).requests.join('. ')} ${card(s).terms}` }),
  descPlusCards2x: (s) => ({ ...s, headings: `${card(s).requests.join('. ')} ${card(s).terms} ${card(s).requests.join('. ')} ${card(s).terms}` }),
};
const sp = process.argv[2] ?? 'tune';
for (const [name, f] of Object.entries(variants)) {
  for (const noProc of [false, true]) {
    const cat = catalog.filter((s) => !noProc || card(s).kind !== 'process').map(f);
    const s = buildIndex(cat);
    const m = (q, k) => (q ? s(q, k) : []);
    console.log(sp, name.padEnd(16), noProc ? 'no-process' : 'all       ', JSON.stringify(score(split(sp), m)));
  }
}
