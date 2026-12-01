import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { env } from './helpers.mjs';

const N = 3000;
const WORDS = Array.from({ length: 400 }, (_, i) => `w${i.toString(36)}x`);

test(`map and find stay under 3 s with ${N} skills`, () => {
  const t = env();
  let seed = 7;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const words = (n) => Array.from({ length: n }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(' ');
  const ids = [];
  for (let i = 0; i < N; i++) {
    const id = `skill-${i}-${WORDS[i % WORDS.length]}`;
    ids.push(id);
    t.addSkill(id, `${words(30)} common shared words for every skill`);
  }
  let map = '';
  for (let d = 0; d < 12; d++) {
    map += `## Domain ${d} — things in domain ${d}\n`;
    for (let s = 0; s < 10; s++) map += `### Section ${d}-${s} — leaf\n${ids.slice((d * 10 + s) * 25, (d * 10 + s + 1) * 25).join(', ')}\n`;
  }
  mkdirSync(t.data, { recursive: true });
  writeFileSync(t.mapFile, map);

  const timed = (args) => {
    t.run(...args);
    const start = performance.now();
    const r = t.run(...args);
    return { r, ms: performance.now() - start };
  };

  for (const args of [['map'], ['map', 'domain-3'], ['find', '--id', ids[5], `${WORDS[3]} ${WORDS[9]} shared words`]]) {
    const { r, ms } = timed(args);
    console.log(`  ${args[0]} (${N} skills): ${Math.round(ms)} ms`);
    assert.equal(r.code, 0, r.err);
    assert.ok(ms < 3000, `${args.join(' ')} took ${Math.round(ms)} ms`);
  }
});
