# skillmap

skillmap helps a coding agent find the one or two installed skills that would improve the task in front of it, when you have hundreds or thousands of skills. It works with Claude Code and Codex, has no dependencies, and needs Node 22.

## The problem with many skills

Claude Code and Codex tell the model which skills exist by putting a list of them in its context. That list has a size limit.

- Claude Code gives the list 1% of the model's context window. When it overflows, Claude Code keeps every name and drops descriptions, starting with the skills you use least ([Claude Code docs](https://code.claude.com/docs/en/skills#skill-descriptions-are-cut-short)).
- Codex, on a machine with 708 skills, removed every description and left 247 skills out of the list entirely (its own startup warning, 2026-11-29).

So with many skills the model chooses from bare names, or does not know a skill exists. On that machine, real Claude Code was given 200 real messages. It used one of the installed skills on 12. With 1,628 skills installed, it used one on 21.

## What skillmap does

skillmap moves skill choice out of the fixed list and into a short lookup the agent runs before a task:

1. The agent writes 1 to 3 search queries from your message.
2. It reads `skillmap map`, a map of your skills grouped by domain and section, and names up to 3 skills that might help.
3. `skillmap find` returns at most 12 candidates with their descriptions: the skills it named, plus keyword matches over every installed skill.
4. The agent keeps the 0 to 2 that clearly help and opens their `SKILL.md` files.
5. When you say a result was wrong, or you prefer another skill, `skillmap feedback` records it, and later searches for similar tasks change order.

## Results

The same 200 held-out messages went through each method, with Sonnet as the agent. One Opus rater labelled every chosen skill without knowing which method chose it. "Found useful" counts messages with at least one useful pick, out of the 134 where some method found one. The larger catalog is a 708-skill installation plus 920 more real skills found on the same machine.

| Method | 708 skills | 1,628 skills | Tokens read per lookup at 1,628 |
|---|---|---|---|
| Claude Code's own skill list, unprompted | 7 | 15 | 25,200 (whole first prompt) |
| Keyword search only | 55 | 75 | 771 |
| skillmap flat map, before this change | 68 | 93 and 94 (two runs) | 10,720 |
| skillmap tree, whole map shown | | 94 | 12,186 |
| skillmap tree, 34% of the map shown | | 93 | 4,941 |
| skillmap tree, 8,000-character view: domain names only | 72 | 85 and 86 (two runs) | 2,148 |

- The tree finds no more skills than the flat map. Printed whole, it holds the same skills and tied. What it saves is tokens: once the map is larger than the budget, the agent reads part of it and opens only what it needs. Below the budget it reads about 14% more than the flat map at 1,628 skills, because of its headings.
- Claude Code's row is a different task. It gets the message with no instruction to look for a skill, which is what happens today without skillmap.
- Two runs of the same method differed by 1 to 3 messages. Separate rating passes moved every count by up to 8 but kept the gaps between methods.
- The rule written before the runs said a cheap 8,000-character tree view would become the default only if it matched the flat map. At 1,628 skills it found about 8 fewer, so it did not. `skillmap map` adds a level of headings only when the whole level fits, and the section level needs about 13,100 characters, so that view showed just the 11 domain names: about 4% of the map at 1,628 skills and 9% at 708.
- The shipped default prints the whole map up to 48,000 characters, about 1,700 skills at this density, and a partial view past that. Views showing 86% and 34% of the map, which is what the default shows at about 2,000 and 5,000 skills, found 90 and 93 against the flat map's 93 and 94. Those runs were added after the rule was applied, and they simulate the larger catalogs on the 1,628-skill one.
- The default shows every section heading only while all of them fit in 48,000 characters. If `sort` keeps adding about one section per 20 skills, that stops near 6,000 skills. Past that point the default shows domain names only, like the 8,000-character view. That point is projected, not measured.

[docs/tree.md](docs/tree.md) has the plan written before the runs, every run, the noise, and where the tree lost. [docs/findings.md](docs/findings.md) covers the earlier comparison of methods at 708 skills.

## Architecture

```mermaid
flowchart LR
	A[Your message] --> Q[Agent writes 1-3 queries]
	Q --> M[skillmap map]
	M -->|names up to 3 ids| F[skillmap find]
	Q --> F
	F -->|up to 12 candidates| K[Agent keeps 0-2]
	K --> S[Opens SKILL.md]
	K -.->|"you: wrong, or prefer X"| FB[skillmap feedback]
	FB -.-> F
```

- **The map is a tree.** Skills sit in sections, and sections sit in domains, stored as Markdown in `~/.skillmap/map.md`. A skill can sit in two sections.
- **The budget decides how much of the map the agent reads.** `skillmap map` prints the whole map up to 48,000 characters, about 12,000 tokens. Past that, it prints every top-level heading, then each lower level of headings only if the whole level fits, then section ids until the budget is used. It marks each hidden part with `→ skillmap map <path>`. The agent opens up to 2 of those. The cost of a lookup stops growing.
- **Search covers every skill.** `skillmap find` ranks all installed skills by keyword match, whatever the agent opened. A wrong branch in the map does not hide a skill from search.
- **Twins collapse.** Skills that are copies or versions of each other show as one entry.
- **New skills work right away.** A skill not in the map yet shows under "New, not yet sorted". `skillmap sort` files it with a model call, splits sections that grow past 40 skills, and groups the top level under domains when it passes 15 entries. It makes no model call when there is nothing to do.
- **Feedback is local.** `~/.skillmap/feedback.jsonl` holds one line per verdict. It reorders candidates only for searches that share words with the recorded task.

[docs/architecture.md](docs/architecture.md) explains each part and why it is built that way.

## Install

```sh
git clone https://github.com/Bensigo/skillmap && cd skillmap
npm link
skillmap sort
```

The first `skillmap sort` builds the map. It needs the `claude` CLI, or a command in `SKILLMAP_LLM` that reads a prompt on stdin and prints the reply. Run `skillmap sort` again after you install new skills.

If `npm link` puts the command in a folder that is not on your `PATH`, link it yourself:

```sh
ln -s "$PWD/bin/skillmap.mjs" ~/.local/bin/skillmap
```

## Commands

| Command | What it does |
|---|---|
| `skillmap map [PATH] [--budget N]` | Prints the map, or the part at `PATH`. `--budget` or `SKILLMAP_BUDGET` sets the character limit (default 48,000). |
| `skillmap find [--id ID]... [QUERY]...` | Prints up to 12 candidates: the ids you name, the top 4 keyword matches per query, and up to 2 skills you preferred on similar tasks. |
| `skillmap feedback ID good\|bad [--over OTHER] --task "TEXT"` | Records a verdict. `good --over OTHER` means you preferred `ID` to `OTHER`. |
| `skillmap sort` | Files new skills into the map, splits large sections, and groups a long top level, with model calls. Makes no call when there is nothing to do. |

Examples:

```sh
skillmap map web-animation-and-effects
skillmap find --id 3d-ultra-realistic-water --id threejs-shaders "ocean water shader reflections"
skillmap feedback gsap-scrolltrigger good --over cinematic-scroll-storytelling --task "scroll-driven product story with GSAP"
```

Data lives in `~/.skillmap`. Set `SKILLMAP_HOME` to move it.

## Agent instructions

Paste this into `CLAUDE.md` or `AGENTS.md`. If you pasted an earlier version, replace it: step 2 now opens the sections marked with →, which a map larger than the budget needs.

```markdown
## Finding skills

For tasks about making or changing something in a domain (a library, platform, file type, visual style), look for a skill before starting:
1. From the user's message alone, before reading anything, write 1-3 short search queries (3-8 words, one per distinct need) in the words a skill description would use.
2. Run `skillmap map`, then `skillmap map <path>` for up to 2 sections marked with →, before naming up to 3 ids that might help. Skills under "New, not yet sorted" are usable as they are; do not run `skillmap sort` (the user runs it after installing skills).
3. Run `skillmap find --id A --id B "query one" "query two"` (one --id per skill).
4. Keep 0-2 skills that clearly improve the work and open their SKILL.md. Merely related is noise; none is a good answer. For a "(manual only)" skill, suggest it to the user instead of opening it.
5. If the user says the output was wrong, run `skillmap feedback ID bad --task "<your queries>"`. If they prefer another skill, run `skillmap feedback PREFERRED good --over REJECTED --task "<your queries>"`.
Skip this for chit-chat, yes/no replies and status checks. Process skills (planning, debugging, review) come from their own playbooks.
```

## Development

```sh
npm test
node proto/parity.mjs
```

`proto/parity.mjs` checks that `find` still returns the candidates of the method measured in `docs/findings.md`. It and the scripts in `proto/scale/` need private message data that stays on the machine that made it.
