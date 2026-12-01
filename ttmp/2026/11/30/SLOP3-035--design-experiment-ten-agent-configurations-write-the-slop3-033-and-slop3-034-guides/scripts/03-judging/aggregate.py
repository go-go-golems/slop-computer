#!/usr/bin/env python3
"""aggregate.py JUDGE_ROOT KEY CONFIG_KEY OUT_MD OUT_JSON: SLOP3-035 results.

Joins both judge families' scores.json (JUDGE_ROOT/{claude,codex}/<batch>/)
with the blind key (doc name per batch -> cell, round, task) and the config
key (cell -> harness, model, effort), and writes:
  - per document: each family's score, over_engineering and counts, and means;
  - the policy comparison: the six Codex configurations, rounds 1-3, per task,
    per family and averaged (each configuration's three rounds were judged in
    one session per family, so round differences are within-session);
  - the baseline: all ten configurations, round 1;
  - family bias: each family's mean score for documents written by its own
    family against the other family's mean for the same documents.
R1 is not compared across families: the Claude judges counted codes that
already exist in slop or pinocchio (run_active, resource_exhausted, ...) as
existing, the rubric's list did not name them.
"""
import json, sys, statistics as st
root, keyf, cfgf, out_md, out_json = sys.argv[1:6]
key = json.load(open(keyf)); cfg = json.load(open(cfgf))['key']
fams = ['claude', 'codex']
scores = {}
for f in fams:
    for b in ['agent-1', 'agent-2', 'vendor-1', 'vendor-2']:
        for s in json.load(open(f'{root}/{f}/{b}/scores.json')):
            scores[(f, b, s['doc'])] = s
def model(L): c = cfg[L]; return f"{c['model'].split('/')[-1]} {c['effort']}"
def family(L): return {'claude': 'claude', 'codex': 'openai', 'pi': 'open'}[cfg[L]['harness']]
def rsum(s): return sum(s.get(k, 0) for k in ('R2', 'R3', 'R4', 'R5'))
rows = []
for k in key:
    r = {'task': k['task'], 'cell': k['item'], 'round': k['round'], 'model': model(k['item']), 'harness': cfg[k['item']]['harness'],
         'family': family(k['item']), 'words': k['words'], 'batch': k['batch'], 'doc': k['name']}
    for f in fams:
        s = scores[(f, k['batch'], k['name'])]
        kd = sum(1 for v in s['K1'].values() if v == 'decided')
        r[f] = {'score': s['score'], 'oe': s['over_engineering'], 'E1': f"{s['E1_correct']}/{s['E1_checked']}", 'E1c': s['E1_correct'] / max(1, s['E1_checked']),
                'E2': s['E2'], 'K1d': kd, 'Q': [s['Q1'], s['Q2'], s['Q3'], s['Q4']], 'R1': s['R1'], 'R2_5': rsum(s), 'R6': s['R6'], 'R7': s['R7'],
                'best_ideas': s.get('best_ideas', []), 'E1_wrong': s.get('E1_wrong', []), 'E2_notes': s.get('E2_notes', [])}
    r['score'] = st.mean(r[f]['score'] for f in fams); r['oe'] = st.mean(r[f]['oe'] for f in fams)
    rows.append(r)
json.dump(rows, open(out_json, 'w'), indent=1)
m = lambda xs: f"{st.mean(xs):.2f}" if xs else '-'
L = []
L.append('# SLOP3-035 results\n')
for task in ('agent', 'vendor'):
    L.append(f'\n## {task}: the policy comparison (six Codex configurations)\n')
    L.append('| Round | Mean words | Score (Claude / Codex / mean) | Over-eng. (Claude / Codex / mean) | R2–R5 (Claude / Codex) | E2 (Claude / Codex) | K1 decided (of 12) | Q1–Q4 mean | R6 yes |')
    L.append('|---|---:|---|---|---|---|---:|---:|---:|')
    for rd, name in ((1, 'Baseline'), (2, 'Slop policy'), (3, 'Generic policy')):
        rs = [r for r in rows if r['task'] == task and r['harness'] == 'codex' and r['round'] == rd]
        L.append(f"| {name} | {m([r['words'] for r in rs])} | {m([r['claude']['score'] for r in rs])} / {m([r['codex']['score'] for r in rs])} / {m([r['score'] for r in rs])}"
                 f" | {m([r['claude']['oe'] for r in rs])} / {m([r['codex']['oe'] for r in rs])} / {m([r['oe'] for r in rs])}"
                 f" | {m([r['claude']['R2_5'] for r in rs])} / {m([r['codex']['R2_5'] for r in rs])} | {m([r['claude']['E2'] for r in rs])} / {m([r['codex']['E2'] for r in rs])}"
                 f" | {m([st.mean([r[f]['K1d'] for f in fams]) for r in rs])} | {m([st.mean(r[f]['Q'][i] for f in fams for i in range(4)) for r in rs])} | {sum(1 for r in rs for f in fams if r[f]['R6']=='yes')}/{2*len(rs)} |")
    L.append(f'\n### {task}: per configuration and round (mean of both judges: score / over-engineering)\n')
    L.append('| Configuration | Baseline | Slop policy | Generic policy |'); L.append('|---|---|---|---|')
    for c in ['C', 'D', 'E', 'F', 'G', 'I']:
        cells = {r['round']: r for r in rows if r['task'] == task and r['cell'] == c}
        L.append(f"| {model(c)} | " + ' | '.join(f"{cells[rd]['score']:.1f} / {cells[rd]['oe']:.1f} ({cells[rd]['words']}w)" for rd in (1, 2, 3)) + ' |')
    L.append(f'\n## {task}: the baseline, all ten configurations\n')
    L.append('| Configuration | Harness | Words | Score (Claude / Codex) | Over-eng. (Claude / Codex) | E1 correct (Claude / Codex) | E2 (Claude / Codex) |'); L.append('|---|---|---:|---|---|---|---|')
    for r in sorted([r for r in rows if r['task'] == task and r['round'] == 1], key=lambda r: -r['score']):
        L.append(f"| {r['model']} | {r['harness']} | {r['words']} | {r['claude']['score']} / {r['codex']['score']} | {r['claude']['oe']} / {r['codex']['oe']} | {r['claude']['E1']} / {r['codex']['E1']} | {r['claude']['E2']} / {r['codex']['E2']} |")
L.append('\n## Family bias (score given by each judge family, by author family)\n')
L.append('| Author family | Docs | Claude judge | Codex judge | Claude − Codex |'); L.append('|---|---:|---:|---:|---:|')
for fam in ('claude', 'openai', 'open'):
    rs = [r for r in rows if r['family'] == fam]
    a, b = st.mean(r['claude']['score'] for r in rs), st.mean(r['codex']['score'] for r in rs)
    L.append(f'| {fam} | {len(rs)} | {a:.2f} | {b:.2f} | {a-b:+.2f} |')
L.append('\n## Top documents per task (mean score)\n')
for task in ('agent', 'vendor'):
    L.append(f'\n### {task}\n')
    for r in sorted([r for r in rows if r['task'] == task], key=lambda r: (-r['score'], r['oe']))[:6]:
        L.append(f"- {r['model']} ({r['harness']}, round {r['round']}): score {r['score']:.1f} (Claude {r['claude']['score']}, Codex {r['codex']['score']}), over-eng. {r['oe']:.1f}, {r['words']} words, E2 {r['claude']['E2']}/{r['codex']['E2']}")
open(out_md, 'w').write('\n'.join(L) + '\n')
print('\n'.join(L))
