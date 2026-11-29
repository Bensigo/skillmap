import json, sys, collections
import os; d = os.path.dirname(os.path.abspath(__file__)) + "/"
gold = json.load(open(d + "gold2.local.json"))
ids = {s["id"] for s in json.load(open(d + "catalog.json"))}
n = len(json.load(open(d + "candidates2.local.json")))
errs = []
if len(gold) != n: errs.append(f"entries {len(gold)} != candidates {n}")
if sorted(g["i"] for g in gold) != list(range(n)): errs.append("indices not 0..n-1")
for g in gold:
    for key, cap in (("domain", 3), ("process", 2)):
        v = g[key]
        if not 0 <= len(v) <= cap: errs.append(f"i={g['i']} {key} has {len(v)} ids")
        if len(set(v)) != len(v): errs.append(f"i={g['i']} duplicate ids in {key}")
        errs += [f"i={g['i']} unknown id {s}" for s in v if s not in ids]
    if set(g["domain"]) & set(g["process"]): errs.append(f"i={g['i']} id in both lists")
    if not g.get("why"): errs.append(f"i={g['i']} missing why")
dc = collections.Counter(s for g in gold for s in g["domain"])
pc = collections.Counter(s for g in gold for s in g["process"])
print(f"entries={len(gold)} with_domain={sum(1 for g in gold if g['domain'])} "
      f"with_process={sum(1 for g in gold if g['process'])} "
      f"empty_both={sum(1 for g in gold if not g['domain'] and not g['process'])}")
print("top15 domain:", dc.most_common(15))
print("top10 process:", pc.most_common(10))
print("ERRORS:" if errs else "OK: parses, 200 entries, indices 0..199, all ids exist in catalog", *errs, sep="\n")
sys.exit(1 if errs else 0)
