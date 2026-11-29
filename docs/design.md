# skillmap CLI design

Goal: before a task, the agent (Claude Code or Codex) finds the one or two installed domain skills that would clearly improve the work, with almost no noise. The CLI reproduces the flow measured in `findings.md`: the agent reads the map, names skills and writes 1-3 facet queries, the CLI returns about ten described candidates, and the agent keeps at most two.

## Two shapes considered

| | A: map / find / show / feedback | B: map / find / feedback / sort (chosen) |
|---|---|---|
| Agent calls per task | 3 (map, find for ids, show for descriptions) | 2 (map, find with picks and facets) |
| Matches the measured flow | Only if the agent unions picks and hits itself | Exactly: picks ∪ BM25 top 4 per facet, cap 12, descriptions cut at 500 |
| What callers must know | How to merge two lists | Nothing past "names and queries in, candidates out" |

`show` is dropped: `find --id X` with no facets shows X.

## Commands

```
skillmap map                       # the skill map, twins collapsed, unsorted skills in their own section
skillmap find [--id ID]... [FACET]...   # candidates with id, path, description, feedback note
skillmap feedback ID good|bad [--over OTHER] --task "TEXT"
skillmap sort                      # file unsorted skills into sections with one model call; no-op when none
```

## Data shapes

- `Skill` (from `scan()`): `{id, name, clients[], path, hash, description, triggers, manualOnly, headings, bodyChars, mtime}`.
- `SkillMap`: `{sections: [{name, when, ids: string[]}]}`. Stored as Markdown at `$SKILLMAP_HOME/map.md` (default `~/.skillmap`), one `## name — when` line and one comma-separated id line per section, the format of `proto/toc.local.md`.
- `FeedbackEvent`: `{ts, skill, verdict: 'good'|'bad', over?: string, task}`. Append-only JSONL at `$SKILLMAP_HOME/feedback.jsonl`. `--over OTHER` with `good` means "preferred skill over OTHER": it also counts as `bad` for OTHER on that task.
- `FeedbackScore`: `Map<id, {score, n}>` from `feedbackFor(events, taskText)`: each event adds `+1` (good) or `-1` (bad) times the token Jaccard of its task and the current task text, ignoring events under 0.15 similarity. With empty task text (the map view), every event counts at weight 1.

## Pure functions, thin shell

- `viewMap(map, skills, groups, score)`: drops ids no longer installed, replaces each twin group with its representative (highest feedback score, then more clients, then first seen), appends `## New, not yet sorted` holding installed ids absent from the map.
- `candidates({skills, search, groups, score, ids, facets})`: skills with positive feedback on similar tasks ∪ `ids` (unknown ones reported, not fatal) ∪ BM25 top 4 per facet, twins collapsed to the representative, cap 12, sorted by feedback score desc with input order as tie-break. Each row: `{id, path, description[:500], twins[], feedback: {score, n} | null, manualOnly}`.
- `mergeSort(map, assignments)`: `{id: sectionName}` from the model; unknown section names become new sections; returns a new map.
- `bin/skillmap.mjs` parses argv, validates at the boundary (unknown command, missing task text, unknown id in `feedback`), reads and writes files, calls the pure functions.

## State and concurrency

- Several agent sessions may append feedback at once. Each event is one `appendFileSync` line, which `O_APPEND` keeps whole on a local disk.
- `map.md` is written to a temp file and renamed into place. `sort` reads the current map and adds only the missing ids, so running it twice, or after a crash, converges.
- Rescanning costs about 300 ms, so every call scans. No install hook, no cache.

## Model calls

Only `sort` calls a model: `SKILLMAP_LLM` (a shell command that reads the prompt on stdin and prints the reply), default `claude -p --model sonnet --tools "" --no-session-persistence --setting-sources "" --strict-mcp-config`. With no map at all, `sort` builds the whole map with the prompt in `proto/toc-ask.local.txt`; otherwise it sends the section list plus only the new skills.

## Changes accepted during the build

Accepted by the lead (this session) on 2026-11-29, after review of the worker's code and a real-skills check:

- A twin group counts as filed when any member is in the map, so `design-taste-frontend-v1` does not reappear as new.
- A skill with positive feedback on similar tasks joins the candidates even when neither the map picks nor the search found it. Without this, preferring a skill the search misses would never surface it. With no feedback the candidates match `proto/hybrid.mjs` on all 200 held-out messages.
- `--over` goes only with `good`. `find` with no id and no facet is a usage error (exit 2).
- The agent records `--task` as the queries it searched with, so feedback similarity compares like with like.
- Candidate order is `--id` picks, then facet hits, then at most 2 skills liked on similar tasks that are not already present; the liked ones survive the cap of 12.
- `find` with an empty query token set (ids only, or stopword-only facets) uses no feedback. The weight-1 path of `feedbackFor` is only for `map`'s twin representative choice.

## Out of scope

- Process skills stay with pstack and superpowers playbooks.
- `scan()` keeps the first of two different skills that share an id. Noted, not fixed here.
