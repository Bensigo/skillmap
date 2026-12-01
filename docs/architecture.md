# How skillmap works

skillmap helps a coding agent find the one or two installed skills that would improve the task in front of it. It works the same way for 50 skills and for 2,000. This document explains the design and the reasons behind it. [README.md](../README.md) covers installation and use. [findings.md](findings.md) and [tree.md](tree.md) hold the measurements.

## The flow an agent follows

1. The agent writes 1 to 3 short search queries from the user's message, before it reads anything else.
2. It runs `skillmap map` and reads the top of the skill tree. A heading that ends in `→ skillmap map <path>` hides more, and the agent opens up to 2 of those paths.
3. It names up to 3 skill ids it saw and runs `skillmap find --id A --id B "query one" "query two"`.
4. `find` returns at most 12 candidates, each with its path and description. The agent keeps the 0 to 2 that clearly help and opens their `SKILL.md` files.
5. When the user says a result was wrong, or prefers another skill, the agent runs `skillmap feedback`.

The order matters. Queries written from the message alone stay independent of the map, so keyword search can return skills the map hides or the agent did not open.

## Why a tree, and why search over everything

Reading a list of skills works well, but its cost grows with every skill. The flat map that skillmap used before the tree cost about 7 tokens per skill on every lookup: 19,452 characters at 708 skills and 38,935 at 1,628.

The tree does not find more skills than the flat map. It caps the cost of a lookup. When the map is larger than the budget, the agent reads the top of the tree, then opens the one or two parts it needs. With an 8,000-character budget a lookup read about 1,700 characters of map at the top and a few thousand more for each opened path, at both 708 and 1,628 skills.

A tree has one known weakness: when the agent opens the wrong branch, the right skill is out of sight. skillmap answers that with `find`, which searches every installed skill whatever the agent opened. A skill the agent never saw can still come back through its queries.

Three shapes were weighed before building:

| | Walk a tree only | Tree for reading, search for finding (built) | Search only, no map |
|---|---|---|---|
| What the agent reads | One branch per level | The top level and up to 2 opened paths | Only the candidates |
| When the agent opens the wrong branch | The skill is lost | Search can still return it | No branches exist |

## Data

- **Skill.** `scan()` in `src/scan.mjs` reads every `SKILL.md` under `~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`, and the `skills/` folder of each enabled Claude Code plugin. Each record is `{id, name, clients[], path, hash, description, triggers, manualOnly, headings, bodyChars, mtime}`. A plugin skill's id is `<plugin>:<name>`. The same skill installed for both Claude Code and Codex is one record with two clients.
- **Tree.** `Node = {name, when, ids, children}`. A node holds skill ids (a leaf) or children (a branch), never both. A path is the slugs of the names from the top, joined by `/`. One skill id can sit in at most 2 leaves, so a GSAP scroll skill can live under both animation and landing pages.
- **map.md.** The tree is stored as Markdown at `$SKILLMAP_HOME/map.md` (default `~/.skillmap`). Heading depth is tree depth (`##`, `###`, `####`), and a leaf's comma-separated ids sit on the line after its heading. A flat map from before the tree is a valid tree of depth 1, so old maps load unchanged.
- **Feedback.** `feedback.jsonl` in the same folder holds one event per line: `{ts, skill, verdict: "good" | "bad", over?, task}`. `good --over OTHER` means the user preferred `skill` to `OTHER`. It also counts as `bad` for `OTHER`.

## Rendering the map

`renderTree()` in `src/tree.mjs` prints what `skillmap map [PATH]` shows, within a character budget. The default is 48,000 characters, about 12,000 tokens. Set it with `--budget` or `SKILLMAP_BUDGET`.

1. Headings first, one whole level at a time, while the level fits.
2. Then leaf id lists, in the same order, each list whole or not at all, while they fit.
3. Every heading whose contents stay hidden ends with its skill count and `→ skillmap map <path>`.

Up to the budget, the agent reads the whole map. At 1,628 skills a whole read found useful skills as often as the flat map, a view showing a third of the map came within 1 at under half the tokens, and a view showing a sixth found about 8 fewer ([tree.md](tree.md)). The default favours finding; a smaller budget favours cost.

Skills in no leaf appear under `## New, not yet sorted`, so a newly installed skill is usable before anyone sorts it. Uninstalled ids are hidden. A small catalog fits the budget and prints every section and id, exactly like the flat map did.

## Candidates

`candidates()` in `src/find.mjs` takes the named ids, then the top 4 keyword hits for each query, then up to 2 skills that got good feedback on similar tasks, and stops at 12. Keyword ranking is BM25, a standard word-matching score, over each skill's name, description, triggers, and headings (`src/bm25.mjs`). Candidates are ordered by feedback score, then by that input order. Each row carries the description cut to 500 characters, the path to `SKILL.md`, any twins, and a feedback note.

## Twins

Two skills are twins when their names differ only by a version suffix (`design-taste-frontend` and `design-taste-frontend-v1`), their files are identical, or their text shares at least 60% of its terms. `duplicateGroups()` in `src/dupes.mjs` compares only pairs that share an uncommon term, which keeps it fast at thousands of skills. Each twin group shows as one id, chosen by feedback, then by the number of clients, then by order. The others are listed as its twins.

## Sorting

`skillmap sort` is the only command that calls a model. `sortTree()` in `src/sort.mjs` runs four steps. Each step reads the current tree and changes only what differs, and the shell saves `map.md` after every step, so a second run, or a run after a crash, ends in the same place.

1. **Bootstrap.** With no tree at all, one call names 8 to 15 domains with 2 to 6 sections each, from the skill names alone.
2. **File.** Unfiled skills go in batches of 120. One call per batch puts each skill in one or two leaves, and it may add a new section under an existing domain.
3. **Split.** A leaf with more than 40 skills becomes a branch of 2 to 6 sections.
4. **Regroup.** A top level with more than 15 nodes is grouped under 8 to 12 domains. This turns an old 44-section flat map into a tree on its first `sort`.

The model command is `SKILLMAP_LLM`. It reads the prompt on stdin and prints the reply. The default is `claude -p --model sonnet` with tools, settings, and MCP servers turned off. Replies are parsed defensively: invented ids and unknown paths are ignored, and a reply with nothing usable leaves `map.md` untouched.

## Feedback

`feedbackFor()` in `src/feedback.mjs` scores each skill for the current queries. Each past event adds +1 for good or -1 for bad, weighted by how many words its task shares with the current queries (Jaccard similarity). Events below 0.15 similarity are ignored. A query with no searchable words uses no feedback, so an unrelated verdict cannot reorder it.

## State and concurrency

- Several agent sessions can append feedback at once. Each event is one append of one line, which the operating system writes whole on a local disk.
- `map.md` is written to a temporary file and renamed into place.
- Every call rescans the skill folders. At 3,000 skills `map` takes about 0.4 s and `find` about 0.5 s, so there is no cache and no install hook.

## Out of scope

- Process skills, such as planning, debugging, and review, are chosen by workflow playbooks like pstack and superpowers. skillmap is for domain skills.
- When two different skills share an id, `scan()` keeps the first one it finds.
