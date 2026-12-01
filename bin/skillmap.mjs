#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync, appendFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { scan } from '../src/scan.mjs';
import { buildIndex, tokens } from '../src/bm25.mjs';
import { duplicateGroups } from '../src/dupes.mjs';
import { parseTree, formatTree, renderTree, viewTree, UnknownPath, DEFAULT_BUDGET, leafPaths } from '../src/tree.mjs';
import { candidates } from '../src/find.mjs';
import { feedbackFor, parseEvents, formatNote } from '../src/feedback.mjs';
import { DEFAULT_LLM, sortTree } from '../src/sort.mjs';

const HELP = `skillmap: find the one or two installed agent skills that clearly help with a task

usage:
  skillmap map [PATH] [--budget N]               print the skill map; PATH opens one section (default budget ${DEFAULT_BUDGET} characters)
  skillmap find [--id ID]... [FACET]...          print candidates: named ids plus keyword hits per facet query
  skillmap feedback ID good|bad [--over OTHER] --task "TEXT"
                                                 record that a suggestion helped or did not
  skillmap sort                                  build or grow the map with model calls; no calls when nothing is new

environment:
  SKILLMAP_HOME   data directory (default ~/.skillmap)
  SKILLMAP_BUDGET characters that map prints before it shows only headings (default ${DEFAULT_BUDGET})
  SKILLMAP_LLM    shell command that reads a prompt on stdin and prints the reply (used by sort)
`;

class Usage extends Error {}
class ShowHelp extends Error {}
const home = () => process.env.SKILLMAP_HOME || join(homedir(), '.skillmap');
const mapFile = () => join(home(), 'map.md');
const fbFile = () => join(home(), 'feedback.jsonl');
const readOr = (f, d = '') => (existsSync(f) ? readFileSync(f, 'utf8') : d);
const events = () => parseEvents(readOr(fbFile()));
const load = () => {
  const skills = scan();
  return { skills, groups: duplicateGroups(skills) };
};

function writeAtomic(file, text) {
  mkdirSync(home(), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, file);
}

function parse(argv, options, positionals = true) {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: { ...options, help: { type: 'boolean', short: 'h' } }, allowPositionals: positionals, strict: true });
  } catch (e) {
    throw new Usage(e.message);
  }
  if (parsed.values.help) throw new ShowHelp();
  return parsed;
}

function cmdMap(argv) {
  const { values, positionals } = parse(argv, { budget: { type: 'string' } });
  if (positionals.length > 1) throw new Usage('map takes at most one PATH');
  const raw = values.budget ?? process.env.SKILLMAP_BUDGET;
  const budget = raw === undefined || raw === '' ? DEFAULT_BUDGET : Number(raw);
  if (!Number.isInteger(budget) || budget < 1) throw new Usage(`--budget and SKILLMAP_BUDGET need a positive whole number, got "${raw}"`);
  const { skills, groups } = load();
  const tree = parseTree(readOr(mapFile()));
  try {
    process.stdout.write(renderTree(tree, { skills, groups, score: feedbackFor(events(), ''), path: positionals[0], budget }));
  } catch (e) {
    if (!(e instanceof UnknownPath)) throw e;
    throw new Usage(`${e.message}\nnearby paths:\n${e.nearby.map((p) => `  ${p}`).join('\n')}`);
  }
}

function cmdFind(argv) {
  const { values, positionals } = parse(argv, { id: { type: 'string', multiple: true } });
  const ids = values.id ?? [];
  if (!ids.length && !positionals.length) throw new Usage('find needs at least one --id or one facet query');
  const { skills, groups } = load();
  const task = positionals.join(' ');
  const score = tokens(task).length ? feedbackFor(events(), task) : new Map();
  const { rows, unknown } = candidates({ skills, search: buildIndex(skills), groups, score, ids, facets: positionals });
  for (const id of unknown) process.stderr.write(`unknown id, skipped: ${id}\n`);
  if (!rows.length) return void process.stdout.write('No candidates.\n');
  process.stdout.write(
    rows
      .map((r) => {
        const tags = [r.twins.length && `twins: ${r.twins.join(', ')}`, r.manualOnly && 'manual only', r.clients.length < 2 && `clients: ${r.clients.join(', ')}`].filter(Boolean);
        const head = `### ${r.id}${tags.length ? ` (${tags.join('; ')})` : ''}`;
        return [head, r.path, r.description, r.feedback?.n > 0 && formatNote(r.feedback)].filter(Boolean).join('\n');
      })
      .join('\n\n') + '\n',
  );
}

function cmdFeedback(argv) {
  const { values, positionals } = parse(argv, { over: { type: 'string' }, task: { type: 'string' } });
  const [id, verdict, ...extra] = positionals;
  if (!id || !verdict || extra.length) throw new Usage('usage: skillmap feedback ID good|bad [--over OTHER] --task "TEXT"');
  if (verdict !== 'good' && verdict !== 'bad') throw new Usage(`verdict must be good or bad, got "${verdict}"`);
  if (!values.task?.trim()) throw new Usage('feedback needs --task "TEXT" describing the task');
  if (values.over !== undefined && !values.over.trim()) throw new Usage('--over needs a skill id');
  if (values.over === id) throw new Usage('--over must differ from the skill id');
  if (values.over !== undefined && verdict !== 'good') throw new Usage('--over only goes with good ("preferred ID over OTHER")');
  const known = new Set(scan().map((s) => s.id));
  for (const x of [id, values.over]) if (x && !known.has(x)) throw new Usage(`unknown skill id: ${x}`);
  const over = values.over;
  const event = { ts: new Date().toISOString(), skill: id, verdict, ...(over ? { over } : {}), task: values.task.trim() };
  mkdirSync(home(), { recursive: true });
  const prior = readOr(fbFile());
  appendFileSync(fbFile(), (prior && !prior.endsWith('\n') ? '\n' : '') + JSON.stringify(event) + '\n');
  console.log(`recorded: ${id} ${verdict}${values.over ? ` over ${values.over}` : ''}`);
}

function askModel(prompt) {
  const r = spawnSync('sh', ['-c', process.env.SKILLMAP_LLM || DEFAULT_LLM], { input: prompt, encoding: 'utf8', timeout: 600000, maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`model command failed${r.error ? `: ${r.error.message}` : ` (exit ${r.status}): ${(r.stderr || '').trim().slice(0, 300)}`}`);
  return r.stdout;
}

async function cmdSort(argv) {
  parse(argv, {}, false);
  const { skills, groups } = load();
  const before = parseTree(readOr(mapFile()));
  const sections = (t) => leafPaths(t).length;
  let steps = 0;
  const onStep = (t) => (steps++, writeAtomic(mapFile(), formatTree(t)));
  const { tree, calls, unfiled } = await sortTree(before, skills, askModel, { groups, onStep });
  if (!calls && !steps) return void console.log('Nothing to sort: every installed skill is in the map.');
  if (!steps) throw new Error('model replies held nothing usable; map unchanged');
  const wasUnfiled = viewTree(before, skills, groups).unfiled.length;
  console.log(`Sorted with ${calls} model call${calls === 1 ? '' : 's'}: ${wasUnfiled - unfiled.length} skills filed, ${sections(before)} -> ${sections(tree)} sections, ${tree.children.length} top-level.${unfiled.length ? ` ${unfiled.length} skills left unsorted; run \`skillmap sort\` again.` : ''}`);
}

const COMMANDS = { map: cmdMap, find: cmdFind, feedback: cmdFeedback, sort: cmdSort };
const [cmd, ...rest] = process.argv.slice(2);
try {
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') process.stdout.write(HELP);
  else if (!COMMANDS[cmd]) throw new Usage(`unknown command: ${cmd}`);
  else await COMMANDS[cmd](rest);
} catch (e) {
  if (e instanceof ShowHelp) {
    process.stdout.write(HELP);
  } else {
    process.stderr.write(`skillmap: ${e.message}\n`);
    if (e instanceof Usage) process.stderr.write('Run `skillmap --help` for usage.\n');
    process.exitCode = e instanceof Usage ? 2 : 1;
  }
}
