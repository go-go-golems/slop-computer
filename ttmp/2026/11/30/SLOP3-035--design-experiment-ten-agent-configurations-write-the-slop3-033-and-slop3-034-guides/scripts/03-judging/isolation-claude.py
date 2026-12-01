#!/usr/bin/env python3
# isolation-claude.py TRANSCRIPT.jsonl OWN_WORKTREE: check a Claude cell's tool
# calls (commands, paths, patterns) for reads outside its worktree that the
# brief forbids: other worktrees, the main checkout's tickets, tickets
# SLOP3-031 to SLOP3-035 other than its own, git history of other branches,
# and the network. Prints counts and each hit's first 160 characters.
import json, re, sys
path, own = sys.argv[1], sys.argv[2].rstrip('/')
own_l = own.rsplit('-', 1)[-1].upper()  # r3-a -> A
rules = {
    'other worktree': re.compile(r'/slop-worktrees/(?!' + re.escape(own.rsplit('/', 1)[-1]) + r'\b)slop3-0\d\d[\w-]*'),
    'main checkout': re.compile(r'/code/wesen/slop-computer(/|\b)'),
    'other ticket': re.compile(r'SLOP3-03[1-5](?!-' + own_l + r'3\b)(-[A-J]\d?)?\b'),
    'git other refs': re.compile(r'git\s+(log|show|diff|branch|checkout|worktree)\b[^\n]*(--all|design/|origin/|eval/|main\b)'),
    'network': re.compile(r'\b(curl|wget|WebFetch|WebSearch|https?://)'),
}
hits = {k: [] for k in rules}
calls = 0
for line in open(path):
    try: e = json.loads(line)
    except Exception: continue
    msg = e.get('message') or {}
    content = msg.get('content') if isinstance(msg, dict) else None
    if not isinstance(content, list): continue
    for c in content:
        if not isinstance(c, dict) or c.get('type') != 'tool_use': continue
        calls += 1
        inp = c.get('input') or {}
        text = ' '.join(str(inp.get(k, '')) for k in ('command', 'file_path', 'path', 'pattern', 'url', 'query', 'prompt'))
        for k, r in rules.items():
            m = r.search(text)
            if m: hits[k].append(f"{c.get('name')}: …{text[max(0, m.start()-60):m.end()+100]}".replace('\n', ' ')[:200])
print(f'{calls} tool calls')
for k, v in hits.items():
    print(f'{k}: {len(v)}')
    for h in v[:8]: print('   ', h)
