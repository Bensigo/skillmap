import json, sys, collections
import os; d = os.path.dirname(os.path.abspath(__file__)) + "/"
gold = json.load(open(d + "gold.local.json"))
ids = {s["id"] for s in json.load(open(d + "catalog.json"))}
n = len(json.load(open(d + "candidates.local.json")))
errs = []
if len(gold) != n: errs.append(f"entries {len(gold)} != candidates {n}")
if sorted(g["i"] for g in gold) != list(range(n)): errs.append("indices not 0..n-1")
for g in gold:
    if not 0 <= len(g["gold"]) <= 3: errs.append(f"i={g['i']} has {len(g['gold'])} ids")
    if len(set(g["gold"])) != len(g["gold"]): errs.append(f"i={g['i']} duplicate ids")
    for s in g["gold"]:
        if s not in ids: errs.append(f"i={g['i']} unknown id {s}")
c = collections.Counter(s for g in gold for s in g["gold"])
print(f"entries={len(gold)} labeled={sum(1 for g in gold if g['gold'])} none={sum(1 for g in gold if not g['gold'])}")
print("top10:", c.most_common(10))
print("ERRORS:" if errs else "OK: all ids exist in catalog", *errs, sep="\n")
sys.exit(1 if errs else 0)
