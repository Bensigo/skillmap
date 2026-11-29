import json, glob, os, random, re
seen=set(); out=[]
for f in glob.glob(os.path.expanduser('~/.claude/projects/*/*.jsonl')):
    for line in open(f, errors='ignore'):
        try: e=json.loads(line)
        except: continue
        if e.get('type')!='user' or e.get('isMeta'): continue
        c=e.get('message',{}).get('content')
        t = c if isinstance(c,str) else None
        if not t or t.startswith('<') or t.startswith('/') or 'tool_result' in t: continue
        t=t.strip()
        if not (60 <= len(t) <= 700): continue
        if re.search(r'(token|password|api[_ -]?key|secret)', t, re.I) or re.search(r'(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|[A-Za-z0-9_-]{32,})', t): continue
        k=t[:80]
        if k in seen: continue
        seen.add(k); out.append({'prompt':t,'project':os.path.basename(os.path.dirname(f))})
random.seed(7); random.shuffle(out)
json.dump(out[:120], open('candidates.local.json','w'), indent=1)
print(len(out),'unique prompts; sampled 120')
