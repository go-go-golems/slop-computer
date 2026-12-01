# pi-toolgrep.py SESSION.jsonl REGEX: tool calls (name + args) in a Pi session whose arguments match REGEX; prints turn index and first 160 chars
import json,re,sys
rx=re.compile(sys.argv[2]); n=0; i=0
for line in open(sys.argv[1]):
    try: e=json.loads(line)
    except: continue
    m=e.get('message') or {}
    if e.get('type')!='message' or m.get('role')!='assistant': continue
    i+=1
    for c in m.get('content',[]):
        if isinstance(c,dict) and c.get('type')=='toolCall':
            a=json.dumps(c.get('arguments'))
            if rx.search(a): n+=1; print(f'  #{i} {c.get("name")}: {a[:160]}')
print(f'  {n} matching calls')
