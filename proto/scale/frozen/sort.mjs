import { parseMap } from './map.mjs';

export const DEFAULT_LLM = 'claude -p --model sonnet --tools "" --no-session-persistence --setting-sources "" --strict-mcp-config';

const line = (s, n) => `${s.id} :: ${s.description.replace(/\s+/g, ' ').slice(0, n)}`;

export const fullPrompt = (skills) =>
  `Group these agent skills into a table of contents a coding agent will read before searching the catalog. 30 to 45 sections. Each section: one line \`## <section name> — <when to look here, 6-14 words>\` then one line listing the skill ids in it, comma-separated, most broadly useful first. Every id appears exactly once. Section names use the plain words a user would use for that kind of work. Reply with only the table of contents in Markdown.\n\n${skills.map((s) => line(s, 170)).join('\n')}\n`;

export const incrementalPrompt = (map, fresh) =>
  `A table of contents groups agent skills into sections. File each new skill below into the best existing section. Only if none fits, name a new section in the same plain words. Reply with only JSON: {"<skill id>": "<section name>"}, one entry per new skill, using the section name exactly as written.\n\nSECTIONS:\n${map.sections.map((s) => `- ${s.name}${s.when ? ` — ${s.when}` : ''}`).join('\n')}\n\nNEW SKILLS:\n${fresh.map((s) => line(s, 170)).join('\n')}\n`;

export function parseFullReply(reply, installedIds) {
  const text = reply.replace(/```[a-z]*\n?/gi, '');
  const seen = new Set();
  const sections = [];
  for (const s of parseMap(text).sections) {
    const ids = s.ids.filter((id) => installedIds.has(id) && !seen.has(id) && seen.add(id));
    if (ids.length) sections.push({ ...s, ids });
  }
  return sections.length ? { sections } : null;
}

export function parseAssignments(reply, askedIds) {
  const a = reply.indexOf('{');
  const b = reply.lastIndexOf('}');
  if (a < 0 || b <= a) return {};
  let obj;
  try {
    obj = JSON.parse(reply.slice(a, b + 1));
  } catch {
    return {};
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  const out = {};
  for (const [id, name] of Object.entries(obj)) if (askedIds.has(id) && typeof name === 'string' && name.trim()) out[id] = name.trim();
  return out;
}
