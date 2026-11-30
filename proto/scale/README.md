# Scale bench

Reruns the question in docs/tree.md ("How the tree gets judged"): does the tree find the right skills better than Claude Code's own listing (native), today's flat map, and search only, as the catalog grows. Everything is written to `data/` (gitignored). Private inputs are read from `/Users/macbook/work/skillmap/proto/` (override with `PRIV_PROTO`).

Every model script is resumable (results cached per message, failed items retried on the next run), runs 8 at a time (`WIDTH`), and prints counts of errors, timeouts and unparseable replies. `LIMIT=k` runs the first k messages.

| Step | Command | Output |
|---|---|---|
| 1 catalogs | `node catalog.mjs [extraRoot...]` | `catalog-708.json`, `catalog-<n>.json` (708 + uninstalled skills found on disk and under extra roots) |
| 2 flat maps | `N=<n> node flat-baseline.mjs` | `flat-<n>.md` (grows from the largest smaller flat map, else toc.local.md; 120 new skills per call) |
| 3 trees | `N=<n> node build-tree.mjs` (708 first, then larger sizes) | `tree-<n>.md` (needs src/tree.mjs and sortTree) |
| 4 native | `N=<n> node native.mjs` | `native-<n>/` skill folder, `arm-native-<n>.json` |
| 5 arms | `ARM=flat\|tree\|search N=<n> node arms.mjs` | `arm-<arm>-<n>.json` |
| 6 judge | `node judge.mjs prep`, `node judge.mjs run`, `node judge.mjs score` | `judge-input.json`, `ratings.json`, table on stdout |

`frozen/` holds the 3a7ac32 copies of the src modules the flat and search arms and the flat growth use, so they do not move when src/ changes. `LIVE_SRC=1` uses src/ instead. The tree arm imports src/tree.mjs (override: `TREE_MODULE=/path/tree.mjs`). Run order for a size: catalog, flat map, tree, then the four arms, then judge for all of them together.
