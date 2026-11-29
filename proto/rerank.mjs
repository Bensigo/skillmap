// Prototype rerankers: take BM25's shortlist and ask a model to pick the best 0-3 skills.
import { execFileSync } from 'node:child_process';

function prompt(task, shortlist, byId) {
  const lines = shortlist.map((c) => `${c.id} :: ${byId.get(c.id).description.slice(0, Number(process.env.DESC ?? 300))}`).join('\n');
  return `You route a coding agent's task to installed skills. Pick the 0-3 skills that would materially improve the work, best first. Pick none for chit-chat, yes/no answers, status questions or trivial edits. Reply with only a JSON array of ids from the list, e.g. ["a","b"] or [].

TASK:
${task.slice(0, 1500)}

SKILLS:
${lines}`;
}

function parseIds(out, shortlist) {
  const m = out.match(/\[[\s\S]*?\]/);
  if (!m) return [];
  try {
    const ok = new Set(shortlist.map((c) => c.id));
    return JSON.parse(m[0]).filter((id) => ok.has(id)).slice(0, 3);
  } catch {
    return [];
  }
}

export function claudeRerank(model) {
  return (task, shortlist, byId) => {
    const out = execFileSync('claude', ['-p', '--model', model, '--tools', '', '--no-session-persistence'], {
      input: prompt(task, shortlist, byId),
      encoding: 'utf8',
      timeout: 60000,
    });
    return parseIds(out, shortlist);
  };
}

export function ollamaRerank(model) {
  return (task, shortlist, byId) => {
    const body = JSON.stringify({ model, prompt: prompt(task, shortlist, byId) + '\n/no_think', stream: false, options: { temperature: 0 } });
    const out = execFileSync('curl', ['-s', '-m', '120', 'http://localhost:11434/api/generate', '-d', '@-'], { input: body, encoding: 'utf8' });
    return parseIds(JSON.parse(out).response.replace(/<think>[\s\S]*?<\/think>/, ''), shortlist);
  };
}
