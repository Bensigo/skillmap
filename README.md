# skillmap

Before a task, your coding agent looks through your installed skills and finds the one or two that clearly help. skillmap gives it a one-page map of the skills, a keyword search that returns described candidates, and a record of which suggestions turned out right. It scans Claude Code and Codex skill folders, has no dependencies, and needs Node 22.

On 200 held-out real messages, with 708 installed skills, this flow showed a useful skill on 72 of the 97 messages where any method found one, and 0.01 noise skills per message (keyword search on the raw message: 44 of 97, 2.25 noise per message). Method, numbers and limits are in [docs/findings.md](docs/findings.md).

## Install

```sh
git clone <this repo> && cd skillmap
npm link
skillmap sort     # builds the map once; needs the `claude` CLI, or set SKILLMAP_LLM
```

If `npm link` puts the command in a folder that is not on your PATH, link it yourself: `ln -s "$PWD/bin/skillmap.mjs" ~/.local/bin/skillmap`.

Run `skillmap sort` again after installing new skills.

Data lives in `~/.skillmap` (`SKILLMAP_HOME` to change it): `map.md` and `feedback.jsonl`.

## Commands

**`skillmap map`** prints the map: sections of skill ids, installed skills only, near-duplicates collapsed to one id. Skills not yet in the map sit under "New, not yet sorted".

```sh
skillmap map
```

**`skillmap find [--id ID]... [FACET]...`** prints candidates: the ids you name plus the top 4 keyword hits per facet query, at most 12, each with its path, description and past feedback.

```sh
skillmap find --id 3d-ultra-realistic-water --id threejs-shaders "ocean water shader reflections"
```

**`skillmap feedback ID good|bad [--over OTHER] --task "TEXT"`** records that a suggestion helped or did not. `--over` means "I preferred ID to OTHER". Feedback changes the order of later candidates for similar tasks only.

```sh
skillmap feedback gsap-scrolltrigger good --over cinematic-scroll-storytelling --task "scroll-driven product story with GSAP"
```

**`skillmap sort`** files skills missing from the map into sections with one model call, and does nothing (no call) when none are missing. The model command comes from `SKILLMAP_LLM` (reads the prompt on stdin, prints the reply), default `claude -p --model sonnet --tools "" ...`.

```sh
skillmap sort
```

## Agent instructions

Paste this into `CLAUDE.md` or `AGENTS.md`:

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
node proto/parity.mjs   # CLI candidates vs the measured prototype, on the held-out set (needs the local proto data)
```
