# Mine (user prompt -> skill invoked) pairs from Claude Code transcripts.
import json, glob, os, sys
out = []
for f in glob.glob(os.path.expanduser('~/.claude/projects/*/*.jsonl')):
    last_user = None
    try:
        for line in open(f):
            try: e = json.loads(line)
            except: continue
            if e.get('type') == 'user' and not e.get('isMeta'):
                c = e.get('message', {}).get('content')
                if isinstance(c, str): text = c
                elif isinstance(c, list):
                    ts = [b.get('text','') for b in c if isinstance(b, dict) and b.get('type') == 'text']
                    text = '\n'.join(ts) if ts else None
                else: text = None
                if text and not text.startswith('<') and len(text) > 15:
                    last_user = text
            if e.get('type') == 'assistant':
                for b in e.get('message', {}).get('content', []) or []:
                    if isinstance(b, dict) and b.get('type') == 'tool_use' and b.get('name') == 'Skill':
                        sk = b.get('input', {}).get('skill')
                        if sk and last_user:
                            out.append({'prompt': last_user[:1500], 'skill': sk, 'file': os.path.basename(f)})
    except Exception as ex: pass
json.dump(out, open('pairs.json', 'w'), indent=1)
from collections import Counter
print(len(out), 'pairs from', len(set(p['file'] for p in out)), 'sessions')
for s, n in Counter(p['skill'] for p in out).most_common(40): print(n, s)
