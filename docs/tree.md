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

`skillmap map [PATH]` renders the node at PATH (the root when omitted) with a character budget, default 8,000 (about 2k tokens), set by `--budget N`:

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

Catalog sizes: 708 (installed) and 1,655 (plus 947 unique uninstalled skills already on this disk). On 2026-12-01 the owner chose to use only skills already on this machine, so no public collections are fetched. Above 1,655, accuracy is not measured; tokens per lookup are projected from the measured tokens per skill. Queries come from the stored file written from each message alone, so they are the same for every arm. Sonnet plays the agent in every arm.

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
