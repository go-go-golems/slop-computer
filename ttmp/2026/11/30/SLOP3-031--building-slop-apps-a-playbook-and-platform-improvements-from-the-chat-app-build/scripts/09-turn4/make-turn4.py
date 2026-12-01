#!/usr/bin/env python3
# make-turn4.py RESULTS_DIR OUT_DIR: writes turn4-<L>.txt for each agent, the
# turn-4 message (SLOP3-031 design doc 02 §7): the agent's own hidden-suite
# results, every failing subtest with the test's output, a diagnosis without
# code changes, and a closing friction summary in the diary.
import json, os, re, sys
res, out = sys.argv[1:3]
TOTAL = {'poll': 28, 'board': 26, 'qa': 29}
for L in 'ABCD':
    r = json.load(open(os.path.join(res, L, 'results.json')))
    md = open(os.path.join(res, L, 'results.md')).read()
    sections = dict(re.findall(r'^### (\w+: [^\n]+)\n\n```\n(.*?)```', md, re.S | re.M))
    lines = []
    score = ', '.join(f"{a} {r['apps'][a]['passed']}/{r['apps'][a]['total']}" for a in ('poll', 'board', 'qa'))
    fails = []
    for a in ('poll', 'board', 'qa'):
        app = r['apps'][a]
        if app['passed'] == 0 and app['total'] and all(v != 'PASS' for v in app['subtests'].values()):
            fails.append(f"- {a}: no subtest ran. {sections.get(a + ': setup', '').strip() or 'The test found no `apps/' + a + '` in your committed work.'}")
            continue
        for name, st in app['subtests'].items():
            if st == 'PASS': continue
            pretty = name.replace('_', ' ')
            body = sections.get(f'{a}: {pretty}', '').strip()
            fails.append(f"- {a}, \"{pretty}\" ({st}):\n```\n{body}\n```" if body else f"- {a}, \"{pretty}\" ({st})")
    head = f"""Task 4 of 4: what an acceptance suite found, and your friction summary. Do not change or commit any app code in this task.

Your three apps were checked by an acceptance suite you have not seen: one Go test per app in `pkg/host`, with one subtest per rule in the briefs, run on your committed work (commit {r['head'][:8]}) on a fresh server. Uncommitted files were not part of it. Result: {score}."""
    if fails:
        body = """

The failing subtests, each with the test's own output:

""" + '\n'.join(fails) + """

For each failing subtest:
1. Find the cause in your code and give it as file:line.
2. Say whether your brief stated the rule (quote the sentence) or whether the test expected something the brief did not say.
3. Say what, in slop's help pages, the playbook or the tools, would have prevented it, if anything (name the page and what it is missing or says wrongly)."""
    else:
        body = """

Every subtest passed: there is nothing to diagnose."""
    tail = """

Then write a closing step in your diary (in this task's ticket or the last one you used) with a friction summary over all three apps:
- the help pages you used, and which ones were missing something, wrong, or hard to find (name each page and what);
- the commands, APIs or error messages that surprised you, with the exact text;
- where you lost the most time and why, and what you would read first if you started again.

Commit the diary only, and end with your report."""
    open(os.path.join(out, f'turn4-{L}.txt'), 'w').write(head + body + tail + '\n')
    print(L, score, len(fails), 'failures')
