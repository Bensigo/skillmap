# Scaling skillmap to thousands of skills

Goal: skillmap must keep finding the one or two skills that help when a person has 2,000 or more installed, not just 708. This document is the design contract for the tree and the plan that decides whether it ships. Written 2026-12-01, before any of it was built or measured.

## Why the flat map stops working

The flat map lists every skill id under about 44 sections, and the agent reads all of it on every lookup. That costs about 7 tokens per skill (measured at 708: 19,452 characters). At 2,000 skills it is about 14k tokens per lookup, at 5,000 about 35k, and past that it crowds out the work it is meant to help.

## Shapes considered

| | Walk a tree only | Tree for reading, search for finding (chosen) | Search only, no map |
|---|---|---|---|
| What the agent reads | Top level, then one branch per level | Top level, then the branches it opens | Nothing: candidates come from keyword search on its queries |
| Tokens per lookup | Lowest that still shows structure | About 2k at any size (estimate) | Lowest |
| A wrong branch | Loses the skill | Search over every skill can still return it | No branches |
| Recall evidence so far | None | Map reading was the strongest finder at 708 (82/97) | Keyword-only was weakest at 708 (44/97) |

The search-only shape is measured as an arm, as the control for whether reading a map earns its tokens at scale.

## Data shapes

- `Node`: `{name, when, ids: string[], children: Node[]}`. A node has ids (a leaf) or children (a branch), never both. `path` is the slugs of the names from the top, joined by `/` (slug: lower case, runs of anything outside `a-z0-9` become `-`). Sibling paths are unique.
- `Tree`: `{children: Node[]}` (the root has no name).
- A skill id may sit in at most 2 leaves (a GSAP scroll skill under both animation and landing pages).
- Storage stays `$SKILLMAP_HOME/map.md`. Heading depth is tree depth: `## Domain — when`, `### Section — when`, `#### …`, and a leaf's comma-separated ids on the line after its heading. Today's flat map is a valid tree of depth 1, so existing maps load unchanged.

## What the agent sees

`skillmap map [PATH]` renders the node at PATH (the root when omitted) with a character budget, default 8,000 (about 2k tokens), set by `--budget N`. After the runs the default was raised to 48,000; see "What the runs showed".

1. Headings first, breadth first, one level at a time, while the whole level fits. Each heading shows `name — when (N skills)`.
2. Then leaf id lists, in the same breadth-first order, each leaf all or nothing, while they fit.
3. A heading whose subtree is not fully shown ends with `→ skillmap map <path>`.
4. Twins collapse to one id as today, and skills not in any leaf go under `## New, not yet sorted`, which is always shown in full when it holds 40 ids or fewer and otherwise as a count with `→ skillmap map new`.

A catalog that fits the budget prints exactly like the flat map does today, so small installs see no change.

`skillmap find` does not change. It searches every installed skill, whatever the agent opened.

## How sort grows the tree

`sortTree(tree, skills, ask, limits)` is pure apart from `ask(prompt) → reply`, and each step reads the current tree and applies only the difference, so a rerun after a crash converges. The shell writes `map.md` atomically after each step.

1. **Bootstrap**, only when there is no tree: one call with every skill name (no descriptions) asks for 8 to 15 domains, each with 2 to 6 sections and a `when` line.
2. **File**: unfiled skills (installed, twin-collapsed, in no leaf) go in batches of 120. Each call lists every leaf path with its `when` and the batch as `id :: description[:170]`, and asks for JSON `{id: [leafPath] | [leafPath, leafPath]}`. A path one level under an existing branch that does not exist yet creates that leaf. Invented ids and unknown branch paths are ignored, and those skills stay unfiled.
3. **Split**: a leaf with more than 40 ids becomes a branch. One call names 2 to 6 sub-sections with `when` lines and assigns every id; ids it leaves out go to a sub-section named `Other`.
4. **Regroup**: when the root has more than 15 children, one call groups them under 8 to 12 domains (names and `when` lines only, no ids). This also turns an existing 44-section flat map into a two-level tree on its first `sort`.
5. Empty leaves are dropped. Merging small leaves is left out until a measurement shows it matters.

## Speed

`map` and `find` must stay under 1.5 s at 3,000 skills. Twin detection compares every pair today, which grows with the square of the skill count, so it must only compare pairs that share an uncommon token.

## How the tree gets judged

Four ways of choosing skills, run on the same 200 held-out messages at each catalog size:

| Arm | What the agent does |
|---|---|
| Native | Real Claude Code, `--setting-sources project`, with the catalog as project skills. Its own skill listing and its own decision. |
| Flat | Today's skillmap: reads the whole flat map, names up to 3 ids, then `find` and keep at most 2. The flat map grows with today's incremental `sort`. |
| Tree | Reads `skillmap map`, opens up to 2 paths, names up to 3 ids, then `find` and keep at most 2. |
| Search only | No map: `find` on its queries alone, then keep at most 2. |

Catalog sizes: 708 (installed) and 1,655 (plus 947 unique uninstalled skills already on this disk). Before the runs, the larger catalog became 1,628: pstack `principle-*` skills, which installed Claude Code hides, were dropped from the filler so they weighed on no arm. That removed 72 files holding 27 distinct skills, which took the filler from 947 to 920. On 2026-12-01 the owner chose to use only skills already on this machine, so no public collections are fetched. Above 1,628, accuracy is not measured; tokens per lookup are projected from the measured tokens per skill. Queries come from the stored file written from each message alone, so they are the same for every arm. Sonnet plays the agent in every arm.

Metrics:
- Found useful: messages where a kept skill was rated useful by one Opus judge, who rates every arm's kept skills per message pooled, shuffled and unlabeled.
- Noise per message, and staying quiet on messages where nothing was useful.
- Gold hit: a kept skill is in the message's answer key (87 messages have one).
- Tokens the agent read per lookup, and model calls per lookup.
- Noise floor: the flat arm at 708 rerun and compared with the stored run from 2026-11-29.

Decision rule, fixed before the run:
- The tree ships as the default if, at the largest size, it finds useful skills no worse than flat minus the noise floor, reads at most half of flat's tokens, and beats native by more than the floor. At 708 it must be no worse than flat minus the floor.
- If search only matches the tree within the floor, it wins, because it is simpler.
- Any other outcome is reported as it is, and the tree does not become the default.

## What the runs showed

Run on 2026-12-01. Sonnet played the agent in every arm. One Opus rater labelled every kept skill for every message, blind to arm and size. The table is the last of four rating passes, which rated all 13 runs together: 155 messages, 0 errors. "Found useful" counts messages where a kept skill was labelled useful, out of the 134 where any run kept a useful one.

| Arm | Skills | Share of the map shown | Found useful | Tokens read per lookup |
|---|---|---|---|---|
| Native Claude Code | 708 | none | 7 | 19,370 (whole first prompt) |
| Search only | 708 | none | 55 | 695 |
| Flat map | 708 | all | 68 | 5,574 |
| Tree, 8,000 characters | 708 | 11 domain names, about 9% | 72 | 1,629 |
| Native Claude Code | 1,628 | none | 15 | 25,200 (whole first prompt) |
| Search only | 1,628 | none | 75 | 771 |
| Flat map, two runs | 1,628 | all | 93, 94 | 10,720 |
| Tree printed whole | 1,628 | all | 94 | 12,186 |
| Tree, 39,000 characters | 1,628 | 86% | 90 | 10,588 |
| Tree, 16,000 characters | 1,628 | 34% | 93 | 4,941 |
| Tree, 8,000 characters, two runs | 1,628 | 11 domain names, about 4% | 85, 86 | 2,148 |

The last four tree rows were added after the rule below was applied. They measure the default, they did not choose it.

The share column is what `skillmap map` printed before the agent opened anything. The 8,000-character rows were first labelled 17% and about 40%, which is the budget's share of the map, not what was printed. `skillmap map` adds a level of headings only when the whole level fits. On the 1,628-skill tree the section level needs about 13,100 characters, so the 8,000-character view printed only the 11 domain names, 1,739 characters. The agent then opened about one path per lookup, and none on 65 of 200. This was corrected on 2026-12-01, after the PR opened.

Noise:
- Two runs of the same arm differed by 1 to 3 messages.
- Separate rating passes moved every arm's count by up to 8 messages, but the gaps between arms held. Across passes 3 and 4 the 8,000-character tree trailed the flat map by 8 to 9 both times, and the whole tree stayed within 1 of it.
- Single runs of the partial views look noisy at about ±4: the 16,000-character view beat the 39,000-character one, which no mechanism explains.

Applying the rule fixed above:
- At 708 the 8,000-character tree finds as many useful skills as the flat map (72 against 68) and reads 29% of its tokens.
- At 1,628 it trails the flat map by about 8, while reading 20% of the tokens. So it did not become the default.
- The floor changed after the first result. The plan named a floor of 7, taken from one rerun pair on answer-key hits. The verdict above uses the two-run spread on the rating scale instead, 1 to 3. Under the original floor of 7, one of the two 8,000-character runs would pass in pass 3 (93 against 99 minus 7) and the other would fail.
- On the 120-message tuning set the 8,000-character tree came within 2 of the flat map (62 against 64 of 75). So the held-out gap may be partly specific to those messages.

Native Claude Code runs a different task. It gets the message with no instruction to look for a skill, and decides for itself whether to use one. That is what happens today without skillmap. It used a catalog skill on 12 of 200 messages at 708 and 21 at 1,628. 186 and 179 of its runs ended on their own, and 178 and 164 of those used no catalog skill. 14 and 21 runs hit the 3-turn cap, 10 and 15 of them without a catalog skill. So even if every capped run had gone on to a useful skill, native would stay far behind.

Where the 8,000-character tree lost at 1,628, using pass 3: of the 18 messages where the flat map kept a useful skill and the tree did not, the agent opened nothing on 8 (it saw only the 11 domain names), needed a deeper section on 5, dropped a found skill at the final step on 4, and saw the skill without naming it on 1. Listing every section name in the top view was tried on the tuning set and did not help (58 against 62 of 75), so it was dropped.

What shipped is the tree, with a default budget of 48,000 characters. That default is the lead's judgment, not a measured optimum:
- Up to 48,000 characters, `skillmap map` prints the whole map, which matched the flat map (94 against 93 and 94). At the measured map density that holds up to about 1,700 skills.
- At about 2,000 skills the default shows about 86% of the map, measured here as the 39,000-character run: 90, about 4 below the flat map.
- At about 5,000 skills it shows about 34%, measured as the 16,000-character run: 93, level with the flat map at under half its tokens.
- The default shows every section heading only while all of them fit in 48,000 characters. The 1,628-skill tree has about one section per 20 skills, and a section heading takes about 149 characters. If `sort` keeps that rate, the section headings pass 48,000 characters near 6,000 skills. Past that the default shows only the domain names, like the 8,000-character runs, which found about 8 fewer. This point is projected from the 1,628-skill tree, not measured.
- `SKILLMAP_BUDGET` or `--budget` sets another budget.

These scale points are simulated by showing the same share of a 1,628-skill map. No catalog above 1,628 was run, because the owner chose to use only skills already on this machine.

Reproduce with the scripts in `proto/scale/` (see `proto/scale/README.md`). The skill catalogs and messages are private and stay on this machine.
