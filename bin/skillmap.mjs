#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { readFileSync, appendFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { scan } from '../src/scan.mjs';
import { buildIndex, tokens } from '../src/bm25.mjs';
import { duplicateGroups } from '../src/dupes.mjs';
import { parseMap, formatMap, viewMap, mergeSort, unsortedIds } from '../src/map.mjs';
import { candidates } from '../src/find.mjs';
import { feedbackFor, parseEvents, formatNote } from '../src/feedback.mjs';
import { DEFAULT_LLM, fullPrompt, incrementalPrompt, parseFullReply, parseAssignments } from '../src/sort.mjs';

const HELP = `skillmap: find the one or two installed agent skills that clearly help with a task

usage:
  skillmap map                                   print the skill map (sections of skill ids)
  skillmap find [--id ID]... [FACET]...          print candidates: named ids plus keyword hits per facet query
  skillmap feedback ID good|bad [--over OTHER] --task "TEXT"
                                                 record that a suggestion helped or did not
  skillmap sort                                  file skills missing from the map into sections (one model call)

environment:
  SKILLMAP_HOME   data directory (default ~/.skillmap)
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
  parse(argv, {}, false);
  const { skills, groups } = load();
  const map = parseMap(readOr(mapFile()));
  const view = viewMap(map, skills, groups, feedbackFor(events(), ''));
  process.stdout.write(formatMap(view));
  const n = unsortedIds(view).length;
  if (n) process.stdout.write(`\n${n} skill${n === 1 ? ' is' : 's are'} not sorted yet. Run \`skillmap sort\` to file ${n === 1 ? 'it' : 'them'}.\n`);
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

function cmdSort(argv) {
  parse(argv, {}, false);
  const { skills, groups } = load();
  const hasMap = existsSync(mapFile());
  const map = parseMap(readOr(mapFile()));
  const byId = new Map(skills.map((s) => [s.id, s]));
  const fresh = unsortedIds(viewMap(map, skills, groups));
  if (!fresh.length) return void console.log('Nothing to sort: every installed skill is in the map.');

  if (!hasMap || !map.sections.length) {
    const next = parseFullReply(askModel(fullPrompt(skills)), new Set(byId.keys()));
    if (!next) throw new Error('model reply held no usable map; nothing written');
    writeAtomic(mapFile(), formatMap(next));
    const left = unsortedIds(viewMap(next, skills, groups)).length;
    return void console.log(`Built the map: ${next.sections.length} sections.${left ? ` ${left} skills left unsorted; run \`skillmap sort\` again.` : ''}`);
  }

  const asked = new Set(fresh);
  const assignments = parseAssignments(askModel(incrementalPrompt(map, fresh.map((id) => byId.get(id)))), asked);
  const filed = Object.keys(assignments).length;
  if (!filed) throw new Error('model reply held no usable assignments; map unchanged');
  writeAtomic(mapFile(), formatMap(mergeSort(map, assignments)));
  console.log(`Filed ${filed} of ${fresh.length} new skills.${filed < fresh.length ? ` ${fresh.length - filed} left unsorted.` : ''}`);
}

const COMMANDS = { map: cmdMap, find: cmdFind, feedback: cmdFeedback, sort: cmdSort };
const [cmd, ...rest] = process.argv.slice(2);
try {
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') process.stdout.write(HELP);
  else if (!COMMANDS[cmd]) throw new Usage(`unknown command: ${cmd}`);
  else COMMANDS[cmd](rest);
} catch (e) {
  if (e instanceof ShowHelp) {
    process.stdout.write(HELP);
  } else {
    process.stderr.write(`skillmap: ${e.message}\n`);
    if (e instanceof Usage) process.stderr.write('Run `skillmap --help` for usage.\n');
    process.exitCode = e instanceof Usage ? 2 : 1;
  }
}
