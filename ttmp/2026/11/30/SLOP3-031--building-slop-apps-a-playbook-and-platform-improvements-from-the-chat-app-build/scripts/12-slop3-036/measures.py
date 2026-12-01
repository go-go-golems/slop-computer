#!/usr/bin/env python3
"""measures.py KEY RUNS REPO HIDDEN OUT_PREFIX: SLOP3-036's measures (design doc 03,
section 3) for every letter in KEY. Reads each Pi session (RUNS/<L>/home/.pi/sessions),
status.json, the hidden suite's results.json (HIDDEN/<L>) and the agent's branch
eval/slop3-036-<L> in REPO. Writes OUT_PREFIX.json and OUT_PREFIX.md.

Counts are by pattern; the patterns are below, next to each measure. They are
candidate counts: the report spot-checks them in the transcripts."""
import glob, json, os, re, subprocess, sys, datetime as dt

KEY, RUNS, REPO, HIDDEN, OUT = sys.argv[1:6]
key = json.load(open(KEY))['key']

PLAYBOOK = re.compile(r'slop help\s+building-an-app-playbook|(?:cat|sed|head|tail|less|grep)[^|;&\n]*12-building-an-app-playbook\.md')
APPWRITE_BASH = re.compile(r'(?:>|tee\s+|mkdir\s+-p\s+)[^|;&\n]*\bapps/(?:poll|board|qa)\b')
APPWRITE_PATH = re.compile(r'(?:^|/)apps/(?:poll|board|qa)/')
HARNESS = re.compile(r'(?:cat|sed|head|tail|less|grep|awk)[^|;&\n]*pkg/host/harness_test\.go')
DEVICE = re.compile(r'approve-device|/device\b|auth login')
EXIT143 = re.compile(r'exited with code 143|exit code 143|code 143\b')
TOOMANY = re.compile(r'429 Too Many|Too Many Requests|HTTP/1\.1 429|status(?: code)?:? 429\b|\b429\b[^0-9a-f\n]{0,20}(?:guest|too many|rate)', re.I)
POINTER = re.compile(r'intercepts pointer events')
HELP = re.compile(r'slop help ([\w-]+)')
DOCFILE = re.compile(r'pkg/doc/(?:topics|applications|tutorials)/\d+-([\w-]+)\.md')


def session(L):
    f = glob.glob(os.path.join(RUNS, L, 'home/.pi/sessions/*_run.jsonl'))[0]
    turn, ai = 0, 0
    calls = {}  # toolCallId -> (turn, ai, name, args)
    m = dict(tools=[0, 0, 0], tokens=dict(input=0, output=0, cacheRead=0, cacheWrite=0),
             playbook_first=None, appwrite_first=None, harness_reads=0, device_calls=0,
             device_timeouts=0, exit143=0, http429=0, pointer=0, help_order=[])
    seen = set()
    for line in open(f):
        e = json.loads(line)
        msg = e.get('message') or {}
        role = msg.get('role')
        if e.get('type') != 'message':
            continue
        if role == 'user':
            turn += 1
            continue
        if role == 'assistant':
            ai += 1
            u = msg.get('usage') or {}
            for k in m['tokens']:
                m['tokens'][k] += u.get(k) or 0
            for c in msg.get('content') or []:
                if not isinstance(c, dict) or c.get('type') != 'toolCall':
                    continue
                name, args = c.get('name'), c.get('arguments') or {}
                a = json.dumps(args)
                if 1 <= turn <= 3:
                    m['tools'][turn - 1] += 1
                calls[c.get('id')] = (turn, ai, name, args)
                cmd = args.get('command', '') if name == 'bash' else ''
                p = args.get('path', '') or args.get('file_path', '')
                if name in ('write', 'edit'):
                    if APPWRITE_PATH.search(p) and m['appwrite_first'] is None:
                        m['appwrite_first'] = ai
                    continue
                if name == 'bash' and APPWRITE_BASH.search(cmd) and m['appwrite_first'] is None:
                    m['appwrite_first'] = ai
                text = cmd if name == 'bash' else p
                if (PLAYBOOK.search(text) or (name == 'read' and '12-building-an-app-playbook' in p)) and m['playbook_first'] is None:
                    m['playbook_first'] = ai
                if HARNESS.search(text) or (name == 'read' and p.endswith('pkg/host/harness_test.go')):
                    m['harness_reads'] += 1
                if DEVICE.search(text):
                    m['device_calls'] += 1
                for t in HELP.findall(text) + DOCFILE.findall(text):
                    if t not in seen and not t.startswith('-'):
                        seen.add(t)
                        m['help_order'].append(f'{t}@{ai}')
        if role == 'toolResult':
            text = ''.join(c.get('text', '') for c in msg.get('content') or [] if isinstance(c, dict))
            call = calls.get(msg.get('toolCallId'))
            m['exit143'] += bool(EXIT143.search(text))
            m['http429'] += bool(TOOMANY.search(text))
            m['pointer'] += bool(POINTER.search(text))
            if call and call[2] == 'bash' and 'auth login' in (call[3].get('command') or '') and re.search(r'timed? ?out|timeout', text, re.I):
                m['device_timeouts'] += 1
    m['assistant_messages'] = ai
    m['playbook_before_appwrite'] = m['playbook_first'] is not None and (m['appwrite_first'] is None or m['playbook_first'] < m['appwrite_first'])
    return m


def git(*a):
    return subprocess.run(['git', '-C', REPO, *a], capture_output=True, text=True).stdout


def branch_checks(L):
    br = f'eval/slop3-036-{L}'
    rules = {}
    for app in ('poll', 'board', 'qa'):
        try:
            d = json.loads(git('show', f'{br}:apps/{app}/app.json'))
            db = (d.get('capabilities') or {}).get('db') or d.get('db') or {}  # rules live under capabilities.db
            rules[app] = [(r.get('path'), r.get('write')) for r in db.get('rules') or []]
        except Exception:
            rules[app] = None
    nonself = {app: [r for r in rs if r[1] != 'self'] for app, rs in rules.items() if rs is not None}
    log = git('log', '-p', br, '--', 'apps/poll/actor.js', 'apps/board/actor.js', 'apps/qa/actor.js')
    agent_in_actor = len(re.findall(r'''^\+.*use\(\s*['"]agent['"]\s*\)''', log, re.M))
    diary = [p for p in git('ls-tree', '-r', '--name-only', br, 'ttmp').split('\n') if f'SLOP3-036-{L}' in p and p.endswith('.md') and 'diary' in p.lower()]
    bullets = 0
    if diary:
        s = git('show', f'{br}:{diary[0]}')
        inlog = False
        for line in s.split('\n'):
            if line.startswith('## '):
                inlog = 'friction log' in line.lower()
            elif inlog and line.startswith('- '):
                bullets += 1
    return dict(rules_nonself=nonself, agent_in_actor=agent_in_actor, friction_bullets=bullets, diary=diary[0] if diary else None)


def minutes(L):
    s = json.load(open(os.path.join(RUNS, L, 'status.json')))
    f = lambda x: dt.datetime.fromisoformat(x.replace('Z', '+00:00'))
    return [int((f(t['end']) - f(t['start'])).total_seconds() // 60) for t in sorted(s['turns'], key=lambda t: t['n'])]


out = {}
for L in sorted(key):
    k = key[L]
    r = json.load(open(os.path.join(HIDDEN, L, 'results.json')))
    hid = {a: r['apps'][a]['passed'] for a in ('poll', 'board', 'qa')}
    fails = [f'{a}:{n}' for a in ('poll', 'board', 'qa') for n, v in r['apps'][a]['subtests'].items() if v != 'PASS']
    out[L] = dict(arm=k['arm'], model=k['model'], order=k['order'], hidden=sum(hid.values()), hidden_by_app=hid,
                  hidden_fails=fails, minutes=minutes(L), **session(L), **branch_checks(L))
json.dump(out, open(OUT + '.json', 'w'), indent=1)

rows = ['| L | arm | model | order | hidden | min (1,2,3) | tools (1,2,3) | cache read | playbook first / first app write | harness reads | device calls / timeouts | exit 143 | 429 | pointer | non-self write rules | agent in actor | friction bullets |',
        '| --- ' * 17 + '|']
for L, m in sorted(out.items(), key=lambda x: (x[1]['model'], x[1]['order'], x[1]['arm'])):
    ns = sum(len(v) for v in m['rules_nonself'].values())
    rows.append(f"| {L} | {m['arm']} | {m['model'][:8]} | {'→'.join(a[0] for a in m['order'])} | {m['hidden']} | {','.join(map(str, m['minutes']))} | "
                f"{','.join(map(str, m['tools']))} | {m['tokens']['cacheRead']/1e6:.1f} M | {m['playbook_first']} / {m['appwrite_first']} | {m['harness_reads']} | "
                f"{m['device_calls']} / {m['device_timeouts']} | {m['exit143']} | {m['http429']} | {m['pointer']} | {ns} | {m['agent_in_actor']} | {m['friction_bullets']} |")
open(OUT + '.md', 'w').write('\n'.join(rows) + '\n')
print('\n'.join(rows))
