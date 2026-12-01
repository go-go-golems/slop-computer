import json,sys
last=None
for line in open(sys.argv[1]):
    try: e=json.loads(line)
    except: continue
    if e.get('type')=='message_end':
        m=e.get('message') or {}
        if m.get('role')=='assistant':
            t=''.join(c.get('text','') for c in m.get('content',[]) if isinstance(c,dict) and c.get('type')=='text')
            if t.strip(): last=t
print((last or '')[:int(sys.argv[2]) if len(sys.argv)>2 else 6000])
