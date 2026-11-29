# How to find the right skill among 708

Measured 2026-11-29 on the owner's real skills (708 across Claude Code and Codex) and real past messages.

## Result

The agent should read a one-page map of the skills, gather about ten candidates from the map and a keyword search, read their full descriptions, and keep at most two. On 200 held-out messages, rated blind by an Opus judge, this flow:

- showed a useful skill on 72 of the 97 messages where any method found one;
- showed 0.62 skills per message, 70% of them useful, 27% acceptable, and 0.01 noise per message;
- showed nothing on 82 of the 103 messages where no suggestion was useful.

Keyword search on the raw message, the obvious baseline, found a useful skill on 44 of 97, showed 3 skills every time, and 2.25 of them were noise.

| Method | Found useful | Shown / msg | Noise / msg | Useful / ok share | Quiet when nothing helps |
|---|---|---|---|---|---|
| Keywords on the message | 44/97 | 3.00 | 2.25 | 8% / 17% | 0/103 |
| Model writes 1-3 queries, keywords rank | 44/97 | 2.12 | 1.32 | 12% / 26% | 42/103 |
| Model names skills from the map | 82/97 | 1.65 | 0.21 | 36% / 51% | 64/103 |
| **Map + keywords, then choose at most 2** | **72/97** | **0.62** | **0.01** | **70% / 27%** | **82/103** |

Naming skills straight from the map finds more (82 vs 72) at twenty times the noise. Use it when you want options; use the choose-at-most-two flow by default.

## What did not help

Measured on a 120-message tuning set against an Opus judge's answer key:

- **Indexing the full SKILL.md body.** Recall fell as more body text went in. Long bodies add words that match everything.
- **Model-written capability cards** (example requests and synonyms per skill, added to the index). No gain over name plus description.
- **A model rewriting the message into one query.** Top-3 recall rose from 32% to 36%. Writing two or three short queries, one per need, did better (top 8: 49% to 64%), but still far below reading the map.
- **Embeddings.** Not tested. The local Ollama server runs without embeddings, and the alternative is a model download.

## Why keyword search fails here

Most messages are mid-conversation ("Start PR 4", "use my writing style for it") and name the need in words no skill description uses. A model that reads the map understands the need and recognizes the skill by name and section, which no index does. The keyword search still earns its place as a second source of candidates for skills the map's grouping hides.

## The split with workflow skills

Process skills (brainstorming, debugging, planning, review) are chosen by pstack and superpowers playbooks. Their descriptions say when to use them, not what they are about, so search reaches them badly, and the playbooks already route them. skillmap handles domain skills: the Three.js water skill, the GSAP scroll skill, the Railway deploy skill.

## How it was measured

- `proto/mine.py`, `proto/prompts.py`: sample real messages from Claude Code transcripts; key-shaped strings are dropped or redacted. These files stay local (`*.local.*` is ignored).
- Two answer keys, labeled by Opus judges from the full catalog: 120 messages for tuning, 200 held out. No method or prompt was changed after looking at held-out results.
- `proto/judge.mjs`: pools every method's suggestions per held-out message, shuffled and unlabeled, for blind rating as useful, ok or noise, then maps ratings back to methods.
- Sonnet stands in for the main agent in every model step. The real agent also sees the conversation, so these numbers should be a floor.

## Limits

- One judge, from the same model family as the stand-in agent, rated everything in one pass.
- "Found useful" counts only skills some method suggested; a useful skill no method found is invisible to it.
- Reading the map costs about 5k tokens per task that looks for a skill.
