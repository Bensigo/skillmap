# Scale bench

Reruns the question in docs/tree.md ("How the tree gets judged"): does the tree find the right skills better than Claude Code's own listing (native), today's flat map, and search only, as the catalog grows. Everything is written to `data/` (gitignored). Private inputs are read from the repository's `proto/` folder (override with `PRIV_PROTO`). `SET=tune` writes to `data/tune/`.

Every model script is resumable (results cached per message, failed items retried on the next run), runs 8 at a time (`WIDTH`), and prints counts of errors, timeouts and unparseable replies. `LIMIT=k` runs the first k messages.

| Step | Command | Output |
|---|---|---|
| 1 catalogs | `node catalog.mjs [extraRoot...]` | `catalog-708.json`, `catalog-<n>.json` (708 + uninstalled skills found on disk and under extra roots) |
| 2 flat maps | `N=<n> node flat-baseline.mjs` | `flat-<n>.md` (grows from the largest smaller flat map, else toc.local.md; 120 new skills per call) |
| 3 trees | `N=<n> node build-tree.mjs` (708 first, then larger sizes) | `tree-<n>.md` (needs src/tree.mjs and sortTree) |
| 4 native | `N=<n> node native.mjs` | `native-<n>/` skill folder, `arm-native-<n>.json` |
| 5 arms | `ARM=flat\|tree\|search N=<n> node arms.mjs` | `arm-<arm>-<n>.json` |
| 6 judge | `node judge.mjs prep`, `node judge.mjs run`, `node judge.mjs score` | `judge-input.json`, `ratings.json`, table on stdout |

The native skill folder is a copy of untrusted SKILL.md files, so the copy drops the `hooks` and `allowed-tools` frontmatter keys and every body line that starts with !` , and the folder's `.claude/settings.json` sets `disableAllHooks`. An existing folder is not rewritten; `FORCE=1` rebuilds it.

Each script prints a usage paragraph and exits 2 when a required variable is missing or the subcommand is unknown. The variables each one reads (required ones marked):

| Script | Variables |
|---|---|
| `catalog.mjs` | none (extra roots are arguments) |
| `flat-baseline.mjs` | `N` (required) |
| `build-tree.mjs` | `N` (required), `TREE_MODULE`, `SORT_MODULE` |
| `native.mjs` | `N` (required), `MODEL`, `FORCE`, `LIMIT`, `SET`, `WIDTH` |
| `arms.mjs` | `ARM` (required), `N` (required), `MODEL`, `VARIANT`, `BUDGET`, `TREE_MODULE`, `LIMIT`, `SET`, `WIDTH` |
| `judge.mjs` | subcommand `prep`, `run` or `score` (required), `JUDGE_MODEL`, `SET`, `WIDTH` |

`SET=tune` switches from the held-out test messages to the tune set, `WIDTH` is the number of parallel calls (default 8), `LIMIT` runs the first k messages, `MODEL` and `JUDGE_MODEL` default to sonnet and opus, `VARIANT` renames the arm output to `arm-<VARIANT>-<N>.json`, `BUDGET` is the tree arm's map budget in characters, and `FORCE` rebuilds an existing native skill folder.

`frozen/` holds the 3a7ac32 copies of the src modules the flat and search arms and the flat growth use, so they do not move when src/ changes. `LIVE_SRC=1` switches only the bm25, dupes and find modules to src/; the tree arm always imports src/tree.mjs. The tree arm imports src/tree.mjs (override: `TREE_MODULE=/path/tree.mjs`). Run order for a size: catalog, flat map, tree, then the four arms, then judge for all of them together.
