# pi-helptopics.py SESSION.jsonl: every `slop help <topic>` (any form) and pkg/doc file read, in order, first occurrence with the assistant-message index
import json,re,sys
i=0; seen={}
rh=re.compile(r'slop help ([\w-]+)'); rf=re.compile(r'pkg/doc/(?:topics|applications|tutorials)/\d+-([\w-]+)\.md')
for line in open(sys.argv[1]):
    try: e=json.loads(line)
    except: continue
    m=e.get('message') or {}
    if e.get('type')!='message' or m.get('role')!='assistant': continue
    i+=1
    for c in m.get('content',[]):
        if isinstance(c,dict) and c.get('type')=='toolCall':
            a=json.dumps(c.get('arguments'))
            if c.get('name') in ('write','edit'): continue
            for t in rh.findall(a)+rf.findall(a):
                seen.setdefault(t,i)
print(', '.join(f'{t}@{n}' for t,n in seen.items()))
