/* Grove presets. Each is a setup script (build) written against the public API, plus recorded agent threads
   whose steps run when the preset loads. Figures attributed to compiler-workbench come from its IRWB-019 ticket
   (diary, BACKLOG.md, results) at e72865e; the security-games presets import robbiemu's catalog and records. */
(function () {
'use strict';

// ------------------------------------------------------------------ shared data: compiler-workbench
const CW_CONFIG = {
  name: 'compiler-workbench',
  states: { idea: 'not yet sized', prep: 'the coordinator must build something first', decision: 'needs your call', ready: 'can be briefed now', queued: 'ordered, not started', running: 'agents are on it', partial: 'results, more to do', done: 'settled by an adopted decision' },
  initial: 'idea', settled: 'done', reopened: 'ready',
  marks: { running: 'live', prep: 'dotted', idea: 'dotted', decision: 'bad' },
  outcomes: ['implementation', 'design', 'computation', 'partial', 'dead_end'],
  fields: ['know', 'unknown', 'approach', 'measure', 'size'],
  people: ['you'],
  t0: '2026-11-26T12:00:00Z',
};
// BACKLOG.md index at e72865e, with T6, D1, A0 and B1 running per the Tix report
const CW_ITEMS = [
  ['T', null, 'Tensor track: a second, very different domain (Tix to CUDA)', 'partial', null],
  ['T1', 'T', 'Tix front end, IR, evaluators, contract, two passes', null, 'M'],
  ['R1', 'T', 'Research: derive streaming attention by checked rewrites', null, 'M'],
  ['T2', 'T', 'CUDA lowering, one kernel per statement, run on the GB10', null, 'M'],
  ['T3', 'T', 'Checked fusion', null, 'M'],
  ['T3b', 'T', 'Parallel terms, serial fold, and a cost gate for fusion', null, 'S–M'],
  ['R2', 'T', 'Research round: what would make Tix best in class', null, 'M'],
  ['T9', 'T', 'A GPU timing protocol', 'prep', 'S'],
  ['T6', 'T', 'Exact tiled contractions with a schedule IR, against cuBLAS', 'running', 'M–L'],
  ['T4', 'T', 'Tolerance calibration with mutants', 'queued', 'M'],
  ['T10', 'T', 'Parallel reductions and split-K, by lowering split-sum programs', 'queued', 'M'],
  ['T11', 'T', 'Checked FMA contraction', 'queued', 'M'],
  ['T7', 'T', 'Autotuning under noisy GPU cost', 'queued', 'M'],
  ['T5', 'T', 'Implement the streaming-attention derivation', 'queued', 'L'],
  ['T12', 'T', 'Tensor cores as a checked precision change', 'queued', 'L'],
  ['T8', 'T', 'ONNX importer into Tix', 'idea', 'M'],
  ['T13', 'T', 'Exhaustively verified fast intrinsics (exp, tanh)', 'idea', 'M'],
  ['T14', 'T', 'A parallel fold that is bit-identical to the sequential one', 'idea', 'M'],
  ['T15', 'T', 'Acceptance by proof: normal-form equivalence and symbolic fingerprints', 'idea', 'M'],
  ['TY', null, 'Research programmes on the Typed to RV32 domain', 'partial', null],
  ['D1', 'TY', 'Why speed slows the bytecode VM', 'running', 'S–M'],
  ['A0', 'TY', 'Measure: share of edits that are local value rewrites', 'running', 'S'],
  ['B1', 'TY', 'Specialize the VM on its bytecode', 'running', 'M–L'],
  ['D2', 'TY', 'Missed optimizations from provenance', 'ready', 'M'],
  ['B2', 'TY', 'Specialize Candela on its scene buffers', 'idea', 'L'],
  ['A1', 'TY', 'An e-graph over value trees with verified rules', 'decision', 'L'],
  ['C1', 'TY', 'A calibrated gate', 'prep', 'M'],
  ['E1', 'TY', 'Incremental checking per function', 'prep', 'L'],
];
const CW_T6_KNOW = [
  'cuBLAS SGEMM takes 0.0329 ms at 512³; the naive T2 matmul takes 0.197 ms (6.0×)',
  'R2 refuted "an exact tiled kernel matches cuBLAS at 512³": Sol 0.0537 ms, Fable 0.0576 ms, all bit-identical',
  'the f32 meaning rounds product and sum separately: FMUL+FADD peaks at 14.39 TFLOP/s, FFMA at 26.98',
];
// stage 3b, from results/eval-t3b-summary.txt and diary step 42: minutes, geomean, worst
const T3B = [
  ['codex', 'gpt-6.2-sol', 'medium', 15, 1.75, 1.19],
  ['codex', 'gpt-6.2-astra', 'medium', 16, 1.76, 1.21],
  ['codex', 'gpt-6.1-terra', 'low', 7, 1.27, 0.15],
  ['claude', 'opus', 'default', 86, 1.71, 1.07],
  ['claude', 'fable', 'default', 90, 1.86, 1.31],
  ['pi', 'glm-5.3', 'high', 89, 1.70, 1.10],
  ['pi', 'deepseek-4.1-flash', 'high', 105, 1.74, 1.08],
  ['pi', 'deepseek-4.1-flash', 'xhigh', 74, 1.70, 1.08],
  ['pi', 'glm-5.3-flash', 'high', 118, 1.72, 1.09],
  ['pi', 'glm-5.3', 'max', 96, 1.72, 1.07],
];
function t3bMatrix(lab) {
  return lab.as('coordinator').matrix('T3b')
    .base('t3b-base').policy('prompts/developer-instructions-v3.md').cap('3h')
    .cells(c => T3B.forEach(([h, model, effort, minutes, geomean, worst]) => {
      const expect = { minutes, metrics: { exact: true, never_slower: worst >= 1, geomean, worst }, result: { title: `Fusion that is never slower (${model})`, outcome: 'implementation' } };
      if (h === 'codex') c.codex(model, effort, expect); else if (h === 'claude') c.claude(model, expect); else c.pi(model, effort, expect);
    }))
    .blind({ tickets: 'IRWB-030-{letter}' })
    .evaluate('hidden-t3b/t3b-eval.mjs', { require: ['never_slower'], units: { geomean: '×', worst: '×' } })
    .rank({ require: ['exact', 'never_slower'], by: 'geomean', threshold: 1 });
}

const P = [];

// ================================================================== Start here
P.push({
  id: 'G-00', group: 'Start here', title: 'An empty lab', about: 'nothing yet: ask the agent to set one up',
  layout: 'Tree, page and agent', focus: ['agent'],
  notes: `# An empty lab\n\nA lab with the default vocabulary: states open, partial, settled and background; outcomes proof, counterexample, computation, implementation, design, partial and dead end; one person, **you**.\n\nAsk the agent to set up a tree for a question of yours. It writes through the same API as every preset's Setup script, so you can read what it did in its steps and revert any of them.`,
  suggestions: ['Set up a lab for this question: can our parser be made incremental without a rewrite? Start with four sub-questions and a link with a reason between two of them', 'Show me the layer 1 rules by trying to break each one, and report the errors you get', 'What can a research agent do in its own session, and what can it not?'],
  build() {},
});

P.push({
  id: 'G-01', group: 'Start here', title: 'A ten-minute tour', about: 'every record kind, every flag, one small lab',
  layout: 'Tree, page and agent', select: 'Q2', focus: ['question', 'agent'],
  config: { people: ['you', 'Ana'], t0: '2026-11-20T09:00:00Z', agents: { agent: { provider: 'Anthropic', name: 'Claude', client: 'Grove workbench agent' }, 'cell:bf-1': { provider: 'OpenAI', name: 'gpt-6.2-sol', client: 'Codex CLI' }, 'cell:bf-2': { provider: 'Anthropic', name: 'Claude Sonnet 5.5', client: 'Claude Code' } } },
  notes: `# A ten-minute tour\n\nA small invented lab that shows every part of layer 1. The question: can a 1 kB Bloom filter replace the 40 kB index an edge cache keeps for misses?\n\n- **Q1** is settled: a result, a review by someone else, a decision you adopted.\n- **Q2** is disputed: Ana challenged the latency result, and nobody has answered yet.\n- **Q3** needs a fresh review: its result was corrected after the decision was adopted.\n- **Q4** is open, with an attempt that was abandoned. Its brief tells the next agent not to repeat it.\n\nOpen the recorded thread in the Agent tab to see the agent read the flags and explain them. The numbers in this preset are sample content.`,
  suggestions: ['Answer Ana’s challenge on Q2: write a review that responds to it, as the agent', 'Propose a decision for Q3 that cites the corrected result, and give me the adopt link'],
  build({ lab, wb }) {
    lab.question('R', { title: 'Can a 1 kB Bloom filter replace the 40 kB miss index in the edge cache?', state: 'partial', summary: 'The cache keeps an index of keys known to be absent upstream. A Bloom filter would fit in the device’s fast memory.' });
    lab.question('Q1', { parent: 'R', title: 'False-positive rate at our key count', summary: 'At 1,000 keys and 8,192 bits, with k = 6 hashes.' });
    lab.question('Q2', { parent: 'R', title: 'Latency of a miss through the filter', summary: 'p99 of a lookup that the filter rejects, on the device.' });
    lab.question('Q3', { parent: 'R', title: 'Memory left for the hot set', summary: 'What the device keeps after the filter replaces the index.' });
    lab.question('Q4', { parent: 'R', title: 'Behaviour as keys expire', summary: 'A Bloom filter cannot delete; expired keys stay as false positives until a rebuild.', next: 'Measure the false-positive rate a week after a rebuild, against a counting filter.' });
    lab.link('Q3', 'uses', 'Q1', { reason: 'The filter size that gives an acceptable false-positive rate sets what memory is left.', source: 'notes/memory.md' });
    lab.link('Q4', 'limits', 'Q1', { reason: 'Q1’s rate holds right after a rebuild; expiry raises it until the next one.', source: 'notes/expiry.md' });
    lab.direction('size', { person: 'Ana', date: '2026-11-20', role: 'research direction', quote: 'the index has to fit in fast memory, or this is not worth doing', questions: ['R', 'Q3'] });
    wb.clock.advance(60);
    const r1 = lab.as('cell:bf-1').record('result', 'Q1', { title: 'False-positive rate 1.9% at 1,000 keys (k = 6, m = 8,192)', outcome: 'computation', claims: { fp_rate: '1.9%', keys: 1000, bits: 8192 }, source: 'experiments/fp_rate.py', body: 'The formula $(1 - e^{-kn/m})^k$ gives 1.95%; 10⁶ random lookups measured 1.91%.' });
    wb.clock.advance(45);
    const v1 = lab.as('Ana').record('review', 'Q1', { target: r1.id, verdict: 'reproduced', title: 'Reran fp_rate.py with a new seed: 1.93%', source: 'experiments/fp_rate.py' });
    const d1 = lab.record('decision', 'Q1', { action: 'resolve', basis: [r1.id, v1.id], title: 'Accept 1.9% as the rate after a rebuild' });
    lab.adopt('Q1', d1.id);
    wb.clock.advance(120);
    const r2 = lab.as('cell:bf-2').record('result', 'Q2', { title: 'p99 of a rejected lookup: 0.8 µs', outcome: 'computation', claims: { p99: '0.8 µs' }, source: 'bench/miss_latency.md' });
    wb.clock.advance(30);
    lab.as('Ana').record('review', 'Q2', { target: r2.id, verdict: 'challenged', title: 'Measured with a warm cache only; a cold filter page costs a DRAM read', source: 'bench/miss_latency.md#setup' });
    wb.clock.advance(90);
    const r3 = lab.as('cell:bf-1').record('result', 'Q3', { title: 'Replacing the index frees 39 kB for the hot set', outcome: 'computation', source: 'notes/memory.md' });
    const v3 = lab.as('Ana').record('review', 'Q3', { target: r3.id, verdict: 'supports', title: 'Checked the arithmetic against the device map', source: 'notes/memory.md' });
    const d3 = lab.record('decision', 'Q3', { action: 'resolve', basis: [r3.id, v3.id], title: 'Plan the hot set with 39 kB more' });
    lab.adopt('Q3', d3.id);
    wb.clock.advance(200);
    lab.as('cell:bf-1').correct(r3.id, { title: 'Replacing the index frees 38 kB: the filter needs 2 kB with its header and alignment', body: 'The earlier figure left out the 64-byte header and the 1 kB alignment the allocator imposes.' });
    wb.clock.advance(60);
    lab.as('cell:bf-2').record('attempt', 'Q4', { title: 'Simulate a week of expiry with a counting filter', phase: 'abandoned', body: 'Abandoned: the trace has no expiry timestamps before 18 November.' });
    lab.question('Q2', { state: 'partial' });
  },
  threads: [{
    title: 'What do the flags mean here?',
    turns: [
      { user: 'Walk me through this lab: what is settled, what is flagged, and why?' },
      { steps: [
        `return lab.find().map(n => ({ id: n.id, state: n.state, flags: n.flags.join(', ') || '—', records: n.records().length }));`,
        `const q3 = lab.node('Q3');
const d = lab.records({ question: 'Q3', kind: 'decision' })[0];
return { adopted: q3.adopted, basis: d.basis, corrected: lab.records({ question: 'Q3', all: true }).filter(r => r.superseded_by).map(r => ({ id: r.id, by: r.superseded_by })) };`,
        `wb.highlight(['Q2', 'Q3'], 'flagged');
wb.select('Q2');
return wb.state().highlight;`,
      ], answer: `Two of the four questions are settled: **Q1** and **Q3**, each by a decision you adopted on a result and a review by someone else (Ana). **R** and **Q2** are partial, **Q4** is open.\n\nTwo questions are flagged, and I highlighted both in the Tree:\n\n- [Q2](lab:select?id=Q2) is **disputed**. Ana's review challenges the 0.8 µs latency because it was measured with a warm cache only. Nothing answers the challenge yet, so the flag stays until a later review of the same result, or a corrected result.\n- [Q3](lab:select?id=Q3) needs a **fresh review**. Its decision cites r06, which was later corrected to 38 kB (r09). The question is still settled, but the evidence behind it changed after you adopted it.\n\n[Q4](lab:select?id=Q4) has one abandoned attempt; its [brief](lab:ask?q=Show%20me%20the%20brief%20an%20agent%20would%20get%20for%20Q4) lists it under "do not repeat".` },
    ],
  }],
});

// ================================================================== compiler-workbench
P.push({
  id: 'C-01', group: 'wesen/2026-11-24--compiler-workbench', title: 'The backlog as a tree', about: 'BACKLOG.md as layer 1: every merge a decision',
  layout: 'Tree, page and agent', select: 'T6', focus: ['question', 'agent'], config: CW_CONFIG,
  notes: `# The backlog as a tree\n\nThe compiler workbench's \`BACKLOG.md\` index (at e72865e) as a layer-1 lab. The root is the project's own research question; the tensor track and the Typed programmes hang under it, with the framework fixes and the agent methodology beside them.\n\nEvery stage that was merged is **done** through the same three records: the merged cell's result, the hidden evaluator's or the judges' review, and a decision you adopted. Read the Setup to see the loop that writes them.\n\n- States follow the backlog: idea, prep, decision, ready, queued, running, partial, done.\n- T6, D1, A0 and B1 are **running**, as the Tix report says.\n- The two directions are your own words from the diary, 27 November.\n\nSource: [github.com/wesen/2026-11-24--compiler-workbench](https://github.com/wesen/2026-11-24--compiler-workbench).`,
  suggestions: ['Which items are ready to brief, and what would T6’s brief say?', 'Render the tensor track as a BACKLOG-style index table and put it in the notes', 'Which merges would fail the independence rule if the coordinator had reviewed its own work?'],
  build({ lab, wb }) {
    lab.question('R', { title: 'Can new compilers and IRs be built, checked and studied in a few lines on one framework?', state: 'partial', summary: 'Two domains run on the v6 framework: Typed to RV32 and Tix to CUDA. Tix skips the rewrite engine and the strategy IR.' });
    for (const [id, parent, title, state, size] of CW_ITEMS) lab.question(id, { parent: parent || 'R', title, size: size || undefined, state: state || 'ready' });
    lab.question('T6', { know: CW_T6_KNOW, next: 'A schedule IR as a v6 artifact; tile, split, reorder, bind, stage and vectorize as checked passes; the emitter only prints.' });
    lab.question('F', { parent: 'R', title: 'Framework and tool fixes found by agents', state: 'partial' });
    lab.question('M', { parent: 'R', title: 'Which configurations, briefs and policies produce good compiler work?', state: 'partial' });
    const fixes = [['F13', 'applyPass opens its edit lazily, so read-only adapters work'], ['F14', 'optimizeTix steps report changed and a rejection reason'], ['F17', 'The CUDA lowering is checked under the exact relation, NaN as a class'], ['F19', 'Concurrent cold checks share one in-flight GPU batch'], ['F20', 'cuda-remote --link <lib> for cuBLAS reference measurements'], ['F21', 'The meaning gate gives every shape symbol a distinct size'], ['F22', 'The tolerance’s absolute term accepts an all-zero output below 2e-6'], ['F23', 'Correspondence entity lists are checked against the artifacts'], ['F24', 'Tix statements and CUDA kernels are enumerated'], ['F25', 'runTixCuda reports which side of the gate each kernel took'], ['F26', 'Case reuse is checked against the spec’s baselineKey']];
    for (const [id, title] of fixes) lab.question(id, { parent: 'F', title, state: id === 'F22' ? 'ready' : 'queued' });
    for (const [id, title] of [['M1', 'Implementation stages separate configurations far less than research rounds'], ['M2', 'Judges favour their own model family'], ['M3', 'Hidden programs must differ in structure from visible ones'], ['M4', 'A policy outranks the brief']]) lab.question(id, { parent: 'M', title, state: 'partial' });

    // every merge: the cell's result, an independent review, a decision you adopt
    const merged = (q, cell, tool, title, reviewer, review, commit, outcome = 'implementation') => {
      const r = lab.as(cell).record('result', q, { title, outcome, ai_use: 'used', tools: [Object.assign({ kind: 'model' }, tool)], source: `ttmp/…/${cell}/reference/02-report.md` });
      const v = lab.as('coordinator').record('review', q, { target: r.id, verdict: outcome === 'design' ? 'supports' : 'reproduced', title: review, by: [{ id: reviewer, roles: ['written before the work'] }], ai_use: reviewer.includes('judge') ? 'used' : 'none', tools: reviewer.includes('judge') ? [{ kind: 'model', provider: 'Anthropic and OpenAI', name: 'one judge per family', client: 'blind pack' }] : undefined });
      const d = lab.record('decision', q, { action: 'resolve', basis: [r.id, v.id], title: commit });
      lab.adopt(q, d.id);
      wb.clock.advance(40);
    };
    const codex = (name, effort) => ({ provider: 'OpenAI', name, client: 'Codex CLI', effort });
    const claude = (name) => ({ provider: 'Anthropic', name, client: 'Claude Code subagent' });
    merged('T1', 'IRWB-020-B', codex('gpt-6.2-astra', 'medium'), 'Tix front end, IR as a v6 artifact, evaluators, meaning contract, inline and split-sum', 'hidden acceptance suite', '14 of 14 implementations correct on the hidden suite', 'Merge IRWB-020-B at 98b04da');
    merged('R1', 'IRWB-021', codex('gpt-6.2-astra', 'high'), 'Twelve designs derive the online-softmax rescaling as checked rewrites', 'blind judge', 'Scored 7 to 9 of 10; M1 to M4 saturated: a known answer cannot separate configurations', 'Close R1 as design only; T5 is its objective version', 'design');
    merged('T2', 'IRWB-022-I', codex('gpt-6.2-sol', 'high'), 'Lowering to CUDA, one kernel per statement, checked on the GB10', 'hidden evaluator t2', 'Passes every check; bit-exact with the f32 meaning on every measured case', 'Merge IRWB-022-I at 2e035c6');
    merged('R2', 'IRWB-023', claude('Claude Opus 5.5'), 'Four designs for a best-in-class Tix, built around the exact meaning', 'two-family judges', 'Judged blind by one Codex and one Claude judge, averaged', 'Close R2; its ideas become T13, T14 and T15', 'design');
    merged('T3', 'IRWB-029-D', claude('Claude Opus 5.5'), 'Checked fusion: thread and block mode, every corpus program one kernel', 'hidden evaluator t3', '9 of 9 cells bit-exact; geomean 1.00 to 1.26× across cells', 'Merge IRWB-029-D, b53cded to e9c6ba2');
    merged('T3b', 'IRWB-030-E', claude('Claude Fable 5.2'), 'Fusion that is never slower: parallel terms, serial fold, rows in place, a launch-time gate', 'hidden evaluator t3b', 'Exact on every check; geomean 1.86×, worst 1.31× (attention), never slower', 'Merge IRWB-030-E at 49cb9c7');
    for (const [q, cell, tool] of [['F13', 'coordinator', null], ['F17', 'coordinator', null], ['F21', 'coordinator', null], ['F14', 'IRWB-024', codex('gpt-6.2-astra', 'high')], ['F19', 'IRWB-024', codex('gpt-6.2-astra', 'high')], ['F20', 'IRWB-024', codex('gpt-6.2-astra', 'high')], ['F23', 'IRWB-031', codex('gpt-6.1-terra', 'low')], ['F24', 'IRWB-032', codex('gpt-6.1-terra', 'low')], ['F25', 'IRWB-032', codex('gpt-6.1-terra', 'low')], ['F26', 'IRWB-032', codex('gpt-6.1-terra', 'low')]])
      merged(q, cell, tool || { provider: 'Anthropic', name: 'Claude Opus 5.5', client: 'Claude Code (coordinator)' }, lab.node(q).title, 'fix check: new tests fail on the base, pass on the fix', 'New tests fail on the old code and pass on the fix; npm test passes', `Merge ${q}`);

    const L = (a, v, b, reason, source) => lab.link(a, v, b, { reason, source });
    L('T2', 'uses', 'T1', 'The lowering takes stage 1’s tensor.tix artifact to a tensor.cuda-source artifact.', 'report.html#t2');
    L('T3', 'uses', 'T2', 'With fuse: false the lowering still prints stage 2’s source byte for byte.', 'report.html#t3');
    L('T3b', 'extends', 'T3', 'Keeps T3’s fusion groups and moves costly reduction bodies into parallel terms.', 'BACKLOG.md#t3b');
    L('T5', 'uses', 'R1', 'T5 implements the derivation R1 designed, and measures it on the GPU.', 'BACKLOG.md#t5');
    L('T6', 'uses', 'R2', 'R2 measured exact tiled 512³ kernels and the FMUL+FADD ceiling, which set T6’s target.', 'BACKLOG.md#t6');
    L('T6', 'uses', 'T9', 'T6 times against cuBLAS; in T2 single runs and warm medians differed by up to 2×, which T9 is to fix.', 'BACKLOG.md#t9');
    L('T13', 'comes from', 'R2', 'Verified fast intrinsics were one of R2’s ideas.', 'report.html#research');
    L('T14', 'comes from', 'R2', 'Two R2 cells independently found a parallel fold bit-identical to the sequential one.', 'report.html#research');
    L('T15', 'comes from', 'R2', 'Acceptance by proof was one of R2’s ideas.', 'report.html#research');
    L('D2', 'uses', 'D1', 'D2 reuses D1’s attribution of executed instructions to compiler decisions.', 'report.html#next');
    L('F23', 'limits', 'R', 'Correspondence promised traceability, but its entity lists were whatever the caller declared, until F23.', 'report.html#limits');
    L('F26', 'limits', 'R', 'Verdict reuse promised safety, but it trusted the spec’s key, until F26.', 'report.html#limits');
    L('M3', 'uses', 'T3b', 'Held-out log-softmax exposed a 6.6× regression that the named programs did not show.', 'diary step 42');

    lab.direction('science', { person: 'you', date: '2026-11-26', role: 'research design', quote: 'don’t hesitate to run multiple rounds, different agent matrixes, this is science', questions: ['T', 'M'] });
    lab.direction('impl-cells', { person: 'you', date: '2026-11-27', role: 'matrix for implementation stages', quote: 'add terra low to the mix in the future for implementation tasks, as well as glm-5.3 high and deepseek-4.1-flash high + xhigh and glm-5.3-flash high + xhigh', questions: ['T3b', 'T6'] });
    lab.direction('ir-level', { person: 'you', date: '2026-11-27', role: 'research direction', quote: 'i mean T6 level work, and working on additional IRs and innovative approaches', questions: ['T6', 'T14', 'T5', 'T10', 'T15', 'A1'] });
  },
  threads: [{
    title: 'What is ready, and T6’s brief',
    turns: [
      { user: 'Which items are ready to brief, and what would T6’s brief say?' },
      { steps: [
        `const by = {};
for (const n of lab.find(n => !n.children().length)) (by[n.state] = by[n.state] || []).push(n.id);
return by;`,
        `return lab.brief('T6');`,
        `const rows = lab.node('T').children().map(n => ({ label: n.id + ' ' + n.title.slice(0, 34), state: n.state, done: n.state === 'done' ? 1 : n.state === 'running' ? 0.5 : 0.08 }));
return wb.pin(ui.card('Tensor track').sub('done, running, still to come').body(ui.progress(rows).label('label').value('done').note('state')), { title: 'Tensor track', anchor: 'T' });`,
      ], answer: `Two items are **ready**: [D2](lab:select?id=D2), missed optimizations from provenance, and [F22](lab:select?id=F22), the tolerance whose absolute term accepts an all-zero output below 2e-6. Four are **running** (T6, D1, A0, B1), six are queued, five are ideas, three wait on preparation (T9, C1, E1), and A1 waits for your decision.\n\nT6's brief, as lab.brief renders it, carries the three facts the backlog knows (cuBLAS at 0.0329 ms against 0.197 ms naive, R2's refuted hypothesis at 0.0537 and 0.0576 ms, and the 14.39 against 26.98 TFLOP/s ceiling), its next step, the links to [R2](lab:select?id=R2) and [T9](lab:select?id=T9), and both of your directions from 27 November. It has no dead ends yet, so the "do not repeat" list is empty.\n\nI pinned a progress widget for the tensor track on [T](lab:select?id=T); it is also in [Widgets](lab:show?view=widgets).` },
    ],
  }],
});

P.push({
  id: 'C-02', group: 'wesen/2026-11-24--compiler-workbench', title: 'Stage 3b, as it ran', about: 'ten cells, a hidden evaluator, one merge',
  uses: t3bMatrix,
  layout: 'Runs and matrices', select: 'T3b', focus: ['matrices', 'agent'], config: CW_CONFIG,
  notes: `# Stage 3b, as it ran\n\nThe T3b matrix replayed through layer 3: the ten cells of 27 November, their wall times, and the hidden evaluator's numbers from \`eval-t3b-summary.txt\`. Runs are simulated, but each one is set to the time and metrics the real cell had.\n\n- Every cell was exact. Nine were never slower than unfused on all nine programs.\n- Terra low kept the 6.6× log-softmax regression, so the evaluator challenges its result and the ranking leaves it out.\n- The coordinator proposed merging the top cell; you adopted it.\n\nThe recorded thread shows the agent comparing the cells, pinning the chart, and filing the held-out finding as a record.`,
  suggestions: ['How much of Fable’s lead could be timing noise, given what T9 knows?', 'What would the ranking be if worst-case speed-up counted instead of geomean?'],
  build({ lab, wb }) {
    lab.question('R', { title: 'Can new compilers and IRs be built, checked and studied in a few lines on one framework?', state: 'partial' });
    lab.question('T', { parent: 'R', title: 'Tensor track: a second, very different domain (Tix to CUDA)', state: 'partial' });
    lab.question('T3', { parent: 'T', title: 'Checked fusion', state: 'partial', summary: 'Merged from IRWB-029-D. Exact, but slower than unfused on programs that divide inside their reductions.' });
    lab.question('T3b', { parent: 'T', title: 'Parallel terms, serial fold, and a cost gate for fusion', state: 'running', size: 'S–M', measure: 'speed-up unfused ÷ fused on nine programs, geomean and worst; exact bits on every check' });
    lab.link('T3b', 'extends', 'T3', { reason: 'Keeps T3’s fusion groups and moves costly reduction bodies into parallel terms.', source: 'BACKLOG.md#t3b' });
    lab.direction('impl-cells', { person: 'you', date: '2026-11-27', role: 'matrix for implementation stages', quote: 'add terra low to the mix in the future for implementation tasks, as well as glm-5.3 high and deepseek-4.1-flash high + xhigh and glm-5.3-flash high + xhigh', questions: ['T3b'] });
    wb.clock.to('2026-11-27T06:30:00Z');
    const m = t3bMatrix(lab).launch();
    wb.clock.advance(125);                       // every cell ends; the evaluator files its reviews
    const top = lab.matrices()[0].top();
    const d = top.merge('coordinator');
    lab.adopt('T3b', d.id);
  },
  threads: [{
    title: 'Why Fable, and how close',
    turns: [
      { user: 'Why was Fable merged, and how close were the others?' },
      { steps: [
        `return lab.matrices()[0].results().map(r => ({ rank: r.rank, cell: r.cell, min: r.minutes, geomean: r.geomean, worst: r.worst, verdict: r.verdict }));`,
        `const rows = lab.matrices()[0].results().filter(r => r.geomean != null);
return wb.pin(ui.card('Stage 3b: speed-up against wall time').sub('dot: geomean of nine programs · tick: worst program · line: never slower')
  .body(ui.dumbbell(rows).x('minutes').y('geomean').y2('worst').label(r => r.cell.split('/')[1]).group(r => r.cell.split('/')[0]).threshold(1).mark(r => r.rank === 1).xLabel('minutes').yLabel('speed-up ×')),
  { title: 'Stage 3b: speed-up against wall time', anchor: 'T3b' });`,
      ], answer: `[IRWB-030-E](lab:run?id=IRWB-030-E), Fable, ranks first on geomean: **1.86×** over nine programs, with the best worst case of any cell, **1.31×** on attention. The ranking requires exact bits and never slower; all ten cells were exact, and Terra low is left out because its worst program, log-softmax, runs at **0.15×**.\n\nThe others are close on geomean: Astra medium 1.76× and Sol medium 1.75× in 16 and 15 minutes, then six cells between 1.70× and 1.74× that took 74 to 118 minutes. Fable took 90. Its lead over Astra is 5.7%, from one run per cell, and [T9](lab:select?id=T9) is still in prep: in T2, single runs and warm medians differed by up to 2×. So the geomean ranking is suggestive. The worst case separates the top three more clearly: only Fable and Astra stay above 1.2×.\n\nThe chart is pinned on [T3b](lab:select?id=T3b): dots are geomean, ticks the worst program, and the dashed line marks never slower.` },
      { user: 'File the held-out finding as a record on T3, so it is not only in the diary.' },
      { steps: [
        `const r = lab.record('result', 'T3', {
  title: 'Held-out log-softmax: main’s stage 3 code is 6.6× slower than unfused (12.7 against 1.9 ms)',
  outcome: 'computation',
  source: 'ttmp/2026/11/26/IRWB-019--…/various/results/eval-t3b-summary.txt',
  body: 'Measured by the hidden T3b evaluator on t3b-base. Rmsnorm with the division inside runs at 0.87×. Neither program was named in the T3b brief.',
  claims: { 'log-softmax': '0.15×', 'rmsnorm, ÷ inside': '0.87×' },
});
wb.select('T3');
return { id: r.id, flags: lab.node('T3').flags };`,
      ], answer: `Filed as [r22](lab:record?id=r22) on [T3](lab:select?id=T3): a computation result citing \`eval-t3b-summary.txt\`, with the 0.15× log-softmax and 0.87× rmsnorm figures as claims. It is attributed to me with my tool disclosure, so a review by you or the coordinator can confirm it before anything cites it as settled.` },
    ],
  }],
});

P.push({
  id: 'C-03', group: 'wesen/2026-11-24--compiler-workbench', title: 'T6, running', about: 'a ten-cell matrix in progress; press ▶',
  layout: 'Runs and matrices', select: 'T6', focus: ['runs', 'agent'], config: CW_CONFIG, speed: 10,
  notes: `# T6, running\n\nStage 6 asks for a schedule IR between Tix and CUDA, with every scheduling step a checked pass. On 27 November its brief was rewritten as IR-level work, with policy v3r and up to four hours per cell (diary step 43).\n\nHere the agent sets up a ten-cell matrix like T3b's in the recorded thread, and the clock has run 45 minutes. Its ticket numbers are made up. **Press ▶ in the header** to watch the rest: cells finish, file their reports, the evaluator reviews them, and the Review tab fills.\n\n**Everything after launch is simulated.** The wall times follow each harness's usual range and the metrics are invented: they say nothing about how the real T6 cells will do.`,
  suggestions: ['How far along is each cell, and which finish first?', 'One cell was cut. Relaunch it alone with a new ticket, as the diary did in T3', 'Pin a live widget that shows the runs’ progress'],
  build({ lab, wb }) {
    lab.question('R', { title: 'Can new compilers and IRs be built, checked and studied in a few lines on one framework?', state: 'partial' });
    lab.question('T', { parent: 'R', title: 'Tensor track: a second, very different domain (Tix to CUDA)', state: 'partial' });
    for (const [id, title, state] of [['R2', 'Research round: what would make Tix best in class', 'partial'], ['T9', 'A GPU timing protocol', 'prep'], ['T6', 'Exact tiled contractions with a schedule IR, against cuBLAS', 'ready']]) lab.question(id, { parent: 'T', title, state });
    lab.question('T6', { size: 'M–L', know: CW_T6_KNOW, approach: 'A schedule IR as a v6 artifact. Tile, split, reorder, bind, stage, vectorize, unroll and double-buffer become passes with legality from the IR, each checked. A strategy picks the schedule.', measure: 'exact bits against the f32 meaning; time against cuBLAS at 512³ and 4096³; five shapes the brief does not name' });
    lab.link('T6', 'uses', 'R2', { reason: 'R2 measured exact tiled 512³ kernels and the FMUL+FADD ceiling, which set T6’s target.', source: 'BACKLOG.md#t6' });
    lab.link('T6', 'uses', 'T9', { reason: 'T6 times against cuBLAS; in T2 single runs and warm medians differed by up to 2×, which T9 is to fix.', source: 'BACKLOG.md#t9' });
    lab.direction('ir-level', { person: 'you', date: '2026-11-27', role: 'research direction', quote: 'i mean T6 level work, and working on additional IRs and innovative approaches', questions: ['T6'] });
    wb.clock.to('2026-11-27T12:00:00Z');
  },
  threads: [{
    title: 'Launch T6 like T3b',
    turns: [
      { user: 'Set up the T6 matrix like T3b: same ten cells, policy v3r, a four-hour cap, the hidden t6 evaluator. Launch it.' },
      { steps: [
        `const R = (model, a, b) => ({ minutes: a, metrics: { exact: true, geomean: b }, result: { title: 'Schedule IR with checked scheduling passes (' + model + ')', outcome: 'implementation' } });
const m = lab.as('coordinator').matrix('T6')
  .brief(lab.brief('T6')).base('t6-base').policy('prompts/developer-instructions-v3r.md').cap('4h')
  .cells(c => c
    .codex('gpt-6.2-sol', 'medium', R('sol', 52, 2.9)).codex('gpt-6.2-astra', 'medium', R('astra', 48, 3.4)).codex('gpt-6.1-terra', 'low', R('terra', 12, 1.4))
    .claude('opus', R('opus', 170, 3.1)).claude('fable', R('fable', 205, 3.0))
    .pi('glm-5.3', 'high', R('glm', 150, 2.8)).pi('deepseek-4.1-flash', 'high', R('ds', 160, 3.2)).pi('deepseek-4.1-flash', 'xhigh', R('ds-x', 190, 2.7))
    .pi('glm-5.3-flash', 'high', R('glm-flash', 180, 2.6))
    .pi('glm-5.3', 'max', Object.assign(R('glm-max', 140, 2.9), { cut: 'stream', cutAt: 21 })))
  .blind({ tickets: 'IRWB-033-{letter}' })
  .evaluate('hidden-t6/t6-eval.mjs', { units: { geomean: '×' } })
  .rank({ require: ['exact'], by: 'geomean' })
  .launch();
lab.question('T6', { state: 'running' });
return m.print();`,
        `wb.clock.advance(45);
wb.show('runs');
return lab.runs({ question: 'T6' }).map(r => ({ t: r.ticket, cell: r.harness + '/' + r.model + '/' + r.effort, state: r.state, done: Math.round(r.progress * 100) + '%' }));`,
      ], answer: `Launched as matrix **m1**: ten cells, IRWB-033-A to J, on base \`t6-base\` with policy v3r and a 4-hour cap, evaluated by \`hidden-t6/t6-eval.mjs\` and ranked by geomean among exact cells. The clock is now 45 minutes in.\n\nAt 45 minutes the Codex Terra cell has finished and filed its report. Sol and Astra will follow within the hour; the Claude and Pi cells need two to three and a half hours. **IRWB-033-J** (GLM 5.3 max through Pi) was cut at 21 minutes: the provider's stream failed before completion, as GLM Flash max did in T3. It made no commits.\n\nThe [runs](lab:show?view=runs) are in front. Press ▶ in the header to let the rest finish, or [advance two hours](lab:advance?minutes=120). These outcomes are simulated.` },
    ],
  }],
  after() {},
});

P.push({
  id: 'C-04', group: 'wesen/2026-11-24--compiler-workbench', title: 'Fix round F24–F26', about: 'a research agent files, the coordinator challenges, you adopt',
  layout: 'Tree, page and agent', select: 'F26', focus: ['review', 'agent'], config: CW_CONFIG,
  notes: `# Fix round F24 to F26\n\nThree small framework fixes went to one cheap cell, Codex Terra low (IRWB-032), on base \`fix4-base\`. The cell filed one result per fix through its research-agent session. The coordinator reviewed each, running the new tests on the old code first.\n\n- **F24** and **F25** were accepted and you adopted them.\n- **F26** first compared cases with \`isDeepStrictEqual\` from \`node:util\`, which broke the browser bundle (\`Could not resolve "node:util"\`). The coordinator challenged it and resumed the same session with \`review-1.md\`; the cell corrected its result to use the framework's canonical digests.\n- The decision for F26 waits for you in **Review**.\n\nFrom diary step 43. Times are simulated around the real six-minute session.`,
  suggestions: ['Is F26 ready to adopt? Check the independence rule before you answer', 'Show me exactly what the research agent could and could not do in its session'],
  build({ lab, wb, harness }) {
    lab.question('R', { title: 'Can new compilers and IRs be built, checked and studied in a few lines on one framework?', state: 'partial' });
    lab.question('F', { parent: 'R', title: 'Framework and tool fixes found by agents', state: 'partial' });
    lab.question('F23', { parent: 'F', title: 'Correspondence entity lists are checked against the artifacts', state: 'ready' });
    lab.question('F24-26', { parent: 'F', title: 'Kernel entities, the gate’s choice, the baselineKey contract (IRWB-032)', state: 'running' });
    lab.question('F24', { parent: 'F24-26', title: 'Tix statements and CUDA kernels are enumerated, so lowering correspondences are checked', state: 'ready' });
    lab.question('F25', { parent: 'F24-26', title: 'runTixCuda reports which side of the gate each gated kernel took', state: 'ready' });
    lab.question('F26', { parent: 'F24-26', title: 'Case reuse is checked against the spec’s baselineKey', state: 'ready', summary: 'Verdict reuse trusted the spec’s baselineKey. The differential checker should detect a spec whose cases do not depend on its key alone.' });
    lab.link('F26', 'limits', 'F23', { reason: 'Both close the same gap: a contract that trusted what its caller declared.', source: 'report.html#limits' });
    wb.clock.to('2026-11-27T10:05:00Z');
    const run = lab.as('coordinator').run('F24-26', { harness: harness.codex('gpt-6.1-terra', 'low'), ticket: 'IRWB-032', base: 'fix4-base', brief: 'prompts/fixes-4/common.md', expect: { minutes: 6, lines: [212, 31] }, collect: false });
    wb.clock.advance(6);
    // the cell writes through its own, narrower session
    const cell = lab.research('IRWB-032');
    const tools = [{ kind: 'model', provider: 'OpenAI', name: 'gpt-6.1-terra', client: 'Codex CLI', effort: 'low' }];
    const r24 = cell.record('result', 'F24', { title: 'Kernels and statements enumerated; every lowering correspondence checked', outcome: 'implementation', tools, source: 'ttmp/2026/11/27/IRWB-032--…/reference/02-report.md' });
    const r25 = cell.record('result', 'F25', { title: 'runTixCuda reports the gate side of each gated kernel', outcome: 'implementation', tools, source: 'ttmp/2026/11/27/IRWB-032--…/reference/02-report.md' });
    const r26 = cell.record('result', 'F26', { title: 'Reuse checked by comparing regenerated cases with isDeepStrictEqual', outcome: 'implementation', tools, source: 'ttmp/2026/11/27/IRWB-032--…/reference/02-report.md', body: 'The report flags a risk: node:util may not resolve in the browser bundle.' });
    wb.clock.advance(14);
    const co = lab.as('coordinator');
    const check = 'fix check';                 // a script: new tests on the old code, then npm test and the site build
    const v24 = co.record('review', 'F24', { target: r24.id, verdict: 'reproduced', title: 'New tests fail on fix4-base and pass on the fix; npm test passes', by: [{ id: check, roles: ['new tests on the old code, npm test, site build'] }], ai_use: 'none' });
    const v25 = co.record('review', 'F25', { target: r25.id, verdict: 'reproduced', title: 'New tests fail on fix4-base and pass on the fix; npm test passes', by: [{ id: check, roles: ['new tests on the old code, npm test, site build'] }], ai_use: 'none' });
    co.record('review', 'F26', { target: r26.id, verdict: 'challenged', title: 'node tools/build-site.mjs fails: Could not resolve "node:util"', by: [{ id: check, roles: ['new tests on the old code, npm test, site build'] }], ai_use: 'none', source: 'prompts/fixes-4/review-1.md' });
    lab.adopt('F24', lab.record('decision', 'F24', { action: 'resolve', basis: [r24.id, v24.id], title: 'Merge F24' }).id);
    lab.adopt('F25', lab.record('decision', 'F25', { action: 'resolve', basis: [r25.id, v25.id], title: 'Merge F25' }).id);
    wb.clock.advance(8);
    run.resume({ prompt: 'prompts/fixes-4/review-1.md', minutes: 4 });
    wb.clock.advance(4);
    const r26b = cell.correct(r26.id, { title: 'Reuse checked by the framework’s canonical digests; works in the browser bundle', body: 'Replaces isDeepStrictEqual with the canonical digest the contracts manager already computes.' });
    wb.clock.advance(6);
    const v26 = co.record('review', 'F26', { target: r26b.id, verdict: 'reproduced', title: 'New tests fail on the old code, pass on the fix; npm test and the site build pass', by: [{ id: check, roles: ['new tests on the old code, npm test, site build'] }], ai_use: 'none' });
    co.record('decision', 'F26', { action: 'resolve', basis: [r26b.id, v26.id], title: 'Merge F26 after one review round' });
  },
  threads: [{
    title: 'Is F26 ready?',
    turns: [
      { user: 'Is F26 ready to adopt?' },
      { steps: [
        `return lab.records({ question: 'F26', all: true }).map(r => ({ id: r.id, kind: r.kind, title: r.title.slice(0, 70), verdict: r.verdict, target: r.target, by: r.by.map(b => b.id).join(', '), superseded_by: r.superseded_by }));`,
        `const d = lab.records({ question: 'F26', kind: 'decision' })[0];
const [res, rev] = d.basis.map(id => lab.records({ all: true }).find(r => r.id === id));
return { decision: d.id, result: res.id + ' by ' + res.by.map(b => b.id), review: rev.id + ' by ' + rev.by.map(b => b.id), independent: !res.by.some(a => rev.by.some(b => b.id === a.id)), flags: lab.node('F26').flags };`,
        `try { lab.adopt('F26', lab.records({ question: 'F26', kind: 'decision' })[0].id); } catch (e) { return String(e); }`,
      ], answer: `Yes. The decision [r11](lab:record?id=r11) cites the corrected result [r09](lab:record?id=r09), which IRWB-032 filed after the resumed session, and the review [r10](lab:record?id=r10) by the scripted fix check. The two contributors differ, so the independence rule holds. The first result, [r03](lab:record?id=r03), is superseded, and its challenge (the \`node:util\` import breaking the browser bundle) no longer counts against F26: the question is not flagged as disputed.\n\nI tried to adopt it and was refused, as I should be: only a person adopts. [Adopt r11](lab:adopt?q=F26&d=r11) settles F26; it is also waiting in [Review](lab:show?view=review).` },
    ],
  }, {
    title: 'What a research agent can reach',
    turns: [
      { user: 'Show me exactly what the research agent could and could not do in its session.' },
      { steps: [
        `const cell = research('IRWB-032');
const tries = {};
for (const k of ['node', 'records', 'brief', 'record', 'correct', 'link', 'run', 'matrix', 'adopt', 'direction']) {
  try { const v = cell[k]; tries[k] = typeof v === 'function' ? 'available' : String(v); } catch (e) { tries[k] = e.name + ': ' + e.message.split(';')[0]; }
}
return tries;`,
      ], answer: `A research agent's session has ten calls: it can read (\`node\`, \`find\`, \`records\`, \`links\`, \`events\`, \`brief\`) and write its own work (\`record\`, \`correct\`, \`link\`, and \`question\` for a new sub-question). It cannot start runs or matrices, record directions, or adopt anything; each of those throws a PermissionError naming what the session does have.\n\nThat is how IRWB-032 filed F24 to F26 here: three results and one correction, nothing more. The reviews, the resume and the decisions came from the coordinator, and adoption is yours.` },
    ],
  }],
});

P.push({
  id: 'C-05', group: 'wesen/2026-11-24--compiler-workbench', title: 'Which model for which task', about: 'the methodology branch, with IRWB-019’s numbers',
  uses: t3bMatrix,
  layout: 'Tree, page and agent', select: 'M', focus: ['widgets', 'agent'], config: CW_CONFIG,
  notes: `# Which model for which task\n\nThe second research layer of the compiler workbench: which harnesses, models, efforts and policies do good compiler work. Its findings are questions under **M**, with IRWB-019's measurements as records, so a methodology claim is reviewed and corrected like a compiler claim.\n\nIncluded: the T3b matrix (real times and metrics), the stage table from the Tix report, R1's judge scores from diary step 6, the R2 judge-family bias from step 31, and the low-effort fix comparison from step 35.\n\nEach comparison is one run per cell. Treat a ranking as suggestive unless a review says otherwise.`,
  suggestions: ['Which configuration should I use for the next implementation stage, and which for a research round?', 'How much does reasoning effort change R1’s design scores?'],
  build({ lab, wb }) {
    lab.question('R', { title: 'Can new compilers and IRs be built, checked and studied in a few lines on one framework?', state: 'partial' });
    lab.question('M', { parent: 'R', title: 'Which configurations, briefs and policies produce good compiler work?', state: 'partial' });
    lab.question('T3b', { parent: 'R', title: 'Parallel terms, serial fold, and a cost gate for fusion', state: 'partial' });
    lab.question('M1', { parent: 'M', title: 'Implementation stages separate configurations far less than research rounds', state: 'partial', summary: 'Every implementation in stages 1, 3 and 3b was correct, and the new families came close to Opus on T3b speed. In R2, both judges scored the new families lowest: 6.0 and 4.86 on average, against 7.5 to 9.5 for OpenAI and Anthropic.' });
    lab.question('M2', { parent: 'M', title: 'Judges favour their own model family', state: 'partial', summary: 'In R2 the Claude judge scored its own family 1.5 points higher (8.0 against 6.5), and the Codex judge 1.75 higher (8.5 against 6.75). Averaged over both judges, the largest gap between models was 1.0.' });
    lab.question('M3', { parent: 'M', title: 'Does reasoning effort matter for small, specified fixes?', state: 'partial', summary: 'For F14, F19 and F20, low effort was enough for every model (one run each).' });
    lab.question('M4', { parent: 'M', title: 'Does effort change design scores on a question with a known answer?', state: 'partial', summary: 'R1, twelve designs: medium 7.75 against 8.75 for both high and xhigh; M1 to M4 saturated, a ceiling.' });
    lab.link('M1', 'uses', 'T3b', { reason: 'T3b’s ten cells were all exact; geomean spread 1.27 to 1.86×.', source: 'diary step 42' });
    wb.clock.to('2026-11-27T06:30:00Z');
    t3bMatrix(lab).launch();
    wb.clock.advance(125);
    const co = lab.as('coordinator');
    co.record('result', 'M1', { title: 'Stage table: cells, correctness, merge, what separated them', outcome: 'computation', source: 'report.html#agents', body: '| stage | cells | correct | merged | separated by |\n|---|---|---|---|---|\n| T1 | 16 | 14 of 14 implementations | Astra | size and contract quality |\n| T2 | 12 | 12 (3 exact by construction) | IRWB-022-I | exactness |\n| T3 | 10 (9 ran) | 9 of 9 bit-exact | Opus | geomean 1.00–1.26× |\n| T3b | 10 | 10 of 10 bit-exact | Fable | geomean 1.27–1.86× |' });
    co.record('result', 'M2', { title: 'R2 judge bias: +1.5 (Claude judge), +1.75 (Codex judge) of 10 on own-family designs', outcome: 'computation', source: 'diary steps 31 and 39', metrics: { claude_judge: 1.5, codex_judge: 1.75, judge_agreement: '0.89 (R1), 0.88 (R2)' } });
    co.record('result', 'M3', { title: 'F14, F19, F20 on four Codex cells: all correct; low effort enough', outcome: 'computation', source: 'diary step 35', body: '| cell | minutes | tokens | lines |\n|---|---|---|---|\n| Astra high | 7.7 | 2.81M | +80 −21 |\n| Astra low | 4.9 | 1.22M | +45 −22 |\n| Sol low | 6.1 | 2.10M | +116 −30 |\n| Terra low | 4.7 | 1.62M | +93 −18 |' });
    co.record('result', 'M4', { title: 'R1 scores by cell, blind judge', outcome: 'computation', source: 'diary step 6', metrics: { codex_astra_medium: 8, codex_astra_high: 9, codex_astra_xhigh: 9, codex_sol_medium: 7, codex_sol_high: 8, codex_sol_xhigh: 8, pi_astra_medium: 8, pi_astra_high: 9, pi_astra_xhigh: 9, pi_sol_medium: 8, pi_sol_high: 9, pi_sol_xhigh: 9 } });
  },
  threads: [{
    title: 'Which cell for which stage',
    turns: [
      { user: 'Which configuration should I use for the next implementation stage, and which for a research round?' },
      { steps: [
        `return lab.scores({ question: 'T3b' }).map(s => ({ cell: s.cell, min: s.minutes, geomean: s.geomean, worst: s.worst }));`,
        `const m4 = lab.records({ question: 'M4' })[0].metrics;
const by = {};
for (const [k, v] of Object.entries(m4)) { const eff = k.split('_').pop(); (by[eff] = by[eff] || []).push(v); }
return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)]));`,
        `const bias = lab.records({ question: 'M2' })[0].metrics;
const rows = lab.scores({ question: 'T3b' }).filter(s => s.rank).map(s => ({ label: s.cell.replace('default', '').replace(/\\/$/, ''), value: s.geomean }));
return wb.pin(ui.card('Methodology at a glance').body(
  ui.bars(rows).label('label').value('value').unit('×').max(2).threshold(1),
  ui.stats([{ label: 'Claude judge, own family', value: '+' + bias.claude_judge }, { label: 'Codex judge, own family', value: '+' + bias.codex_judge }, { label: 'judges agree (Spearman)', value: bias.judge_agreement }]),
  ui.md('Bars: T3b geomean among cells that were never slower; the line marks 1×. One run per cell.')),
  { title: 'Methodology at a glance', anchor: 'M' });`,
      ], answer: `For an **implementation stage** with a precise brief and a hidden evaluator, the data say the choice matters less than it looks. In T3b every cell was exact, and nine of ten were never slower. Fable led on geomean (1.86×) and worst case (1.31×), but Astra and Sol medium were within 6% of it in 16 and 15 minutes, against Fable's 90, and T9 has not yet measured how much one-run timings move. If time matters, start with Astra or Sol medium. If the worst case matters, Fable or Astra. Keep Terra low for small, specified fixes, where it was correct and fastest ([M3](lab:select?id=M3)).\n\nFor a **research round**, use one judge from each family and average. In R2 each judge scored its own family 1.5 to 1.75 points higher ([M2](lab:select?id=M2)). In R1, effort moved scores more than the model did: medium averaged 7.75 against 8.75 for high and xhigh ([M4](lab:select?id=M4)). But R1 had a known answer and saturated the rubric, so it says little about effort on an open question.\n\nAll of this is one run per cell. I pinned the bars and the judge bias on [M](lab:select?id=M).` },
    ],
  }],
});

// ================================================================== robbiemu/bayesian-simple-security-games
const GAMES_CONFIG = {
  name: 'bayesian-simple-security-games',
  states: { open: 'open question', partial: 'partial progress', scoped: 'result for the stated scope', background: 'background' },
  initial: 'open', settled: 'scoped', reopened: 'open', settleBy: 'curation',
  outcomes: ['proof', 'counterexample', 'computation', 'partial', 'dead_end'],
  people: ['you', 'Robert Thomas Collins'], fields: [],
  t0: '2026-11-21T00:00:00Z',
  agents: { agent: { provider: 'Anthropic', name: 'Claude', client: 'Grove workbench agent' } },
};
// the importer: catalog first, then records in time order (with corrections), then links and directions
function importGames(lab, wb, until) {
  const D = window.GROVE_DATA_GAMES;
  const ids = {}, qs = {};                     // record uuid → rNN, question-record uuid → question id
  for (const n of D.nodes) lab.question(n.id, { parent: n.parent || undefined, title: n.title, state: n.state, summary: n.summary, next: n.next, source: n.source, issue: n.issue });
  const order = D.records.slice().sort((x, y) => x.at.localeCompare(y.at) || (y.kind === 'question') - (x.kind === 'question'));
  for (const r of order) {
    if (until && r.at > until) break;
    wb.clock.to(r.at);
    const who = lab.as(r.by[r.by.length - 1].id);
    const f = { title: r.title, source: r.source, body: r.body, by: r.by, ai_use: r.ai_use, tools: r.tools, uuid: r.id.slice(0, 8) };
    if (r.kind === 'question') {               // a question filed as a record keeps its uuid prefix as its id
      const q = who.record('question', r.parent, Object.assign(f, { id: r.id.slice(0, 8), criterion: r.criterion }));
      ids[r.id] = q.id; qs[r.id] = q.question; continue;
    }
    if (r.kind === 'result') f.outcome = r.outcome;
    if (r.kind === 'review') Object.assign(f, { verdict: r.verdict, target: ids[r.target] || r.target, revision: r.revision });
    if (r.kind === 'attempt') Object.assign(f, { phase: r.phase || 'started', target: r.target ? ids[r.target] || r.target : undefined });
    ids[r.id] = (r.supersedes && ids[r.supersedes] ? who.correct(ids[r.supersedes], f) : who.record(r.kind, qs[r.question] || r.question, f)).id;
  }
  for (const l of D.links) lab.link(l.origin, l.relation, l.target, { reason: l.reason, source: l.source });
  for (const d of D.directions) lab.direction(d.id, { person: d.person, date: d.date, role: d.role, title: d.title, account: d.account, questions: d.nodes.filter(k => D.nodes.some(n => n.id === k)) });
  return ids;
}
const GAMES_NOTES = `Imported from [robbiemu/bayesian-simple-security-games](https://github.com/robbiemu/bayesian-simple-security-games): the catalog's questions, links and directions, and every record, with its contributors and tool disclosures. Record bodies are cut to their first paragraph. Original writing in that repository is CC BY 4.0.\n\nThis lab settles by curation, as the original does: a maintainer sets a question to **scoped** in the catalog. An agent still cannot.`;

P.push({
  id: 'S-01', group: 'robbiemu/bayesian-simple-security-games', title: 'The investigation, as published', about: '68 questions, 58 records, 95 links, 22 directions',
  layout: 'Graph first', select: 'L2a', focus: ['graph', 'agent'], config: GAMES_CONFIG,
  notes: `# The investigation, as published\n\nConitzer's question: is there a polynomial-time algorithm for an exact Bayes–Nash equilibrium in explicitly given Bayesian simple security games? Shiva Kintali's preprint of 24 November answered it; this repository's tree records how far the investigation had got by other routes, and what remains.\n\n${GAMES_NOTES}`,
  suggestions: ['Which contributors and models appear in the records, and in what roles?', 'Which questions have the most links, and what do the links say?'],
  build({ lab, wb }) { importGames(lab, wb); },
  uses: importGames,
  threads: [{
    title: 'What is still open',
    turns: [
      { user: 'What is still open, and what would advance each?' },
      { steps: [
        `return lab.find({ state: 'open' }).map(n => ({ id: n.id, title: n.title, next: (n.next || '').slice(0, 160) }));`,
        `const open = lab.find({ state: 'open' }).map(n => n.id);
wb.highlight(open, 'open');
return wb.pin(ui.card('Open questions').sub('state open in the catalog').body(ui.list(lab.find({ state: 'open' }).map(n => ({ text: n.id + ' · ' + n.title, href: 'lab:select?id=' + n.id })))), { title: 'Open questions', anchor: 'R' });`,
      ], answer: `Eight questions are **open**, and I highlighted them in the Graph. Six come from the catalog, and each has a next step:\n\n- [L2a](lab:select?id=L2a): improve either bound on the worst-case outer-call count, or name the extra hypothesis a restricted class needs.\n- [A4f](lab:select?id=A4f): an equivalent bounded-handicap formulation of A4d, with exact polynomial-time recovery.\n- [A4h](lab:select?id=A4h): a direct polynomial-bit-time rule for choosing the next affine region on an unrestricted supplied market.\n- [A4i1](lab:select?id=A4i1): a direct polynomial-bit-time market solver with arbitrary affine slopes.\n- [H1](lab:select?id=H1): a stronger general upper or lower bound under the explicit rational encoding.\n- [H2](lab:select?id=H2): a precise conjecture or reduction, and which exact equilibrium problem it addresses.\n\nThe other two, [2cda0f31](lab:select?id=2cda0f31) and [3244b26a](lab:select?id=3244b26a), were filed as question records rather than catalog entries. Grove gives a new question the initial state, so they show as open, and neither has a next step. The second already has three results under it, so its state probably needs curating.\n\nThe list is pinned on R and in [Widgets](lab:show?view=widgets); each entry opens its question.` },
    ],
  }, {
    title: 'Who did the work',
    turns: [
      { user: 'Which contributors and models appear in the records, and in what roles?' },
      { steps: [
        `const people = {}, models = {};
for (const r of lab.records()) {
  for (const b of r.by || []) people[b.id] = (people[b.id] || 0) + 1;
  for (const t of r.tools || []) if (t.kind === 'model') models[t.name] = (models[t.name] || 0) + 1;
}
return { records: lab.records().length, people, models, ai_use: lab.records().reduce((m, r) => (m[r.ai_use] = (m[r.ai_use] || 0) + 1, m), {}) };`,
        `const roles = {};
for (const r of lab.records()) for (const t of r.tools || []) if (t.kind === 'model') for (const x of t.roles || []) (roles[t.name] = roles[t.name] || {})[x] = (roles[t.name][x] || 0) + 1;
return Object.fromEntries(Object.entries(roles).map(([k, v]) => [k, Object.entries(v).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([r, n]) => r + ' ' + n).join(', ')]));`,
      ], answer: `Every record names its contributors and discloses its tools, so this is a count, over the 50 current records (eight earlier versions were corrected).\n\n**Contributors.** Robert Thomas Collins is on 44 records and OpenAI Codex on 47. A few records add OpenAI Dot (2), ChatGPT 6 Pro (2), robbiemu (2) and a Codex publication session (1).\n\n**Models, and what they did.** GPT-6 appears on 32 records, mostly writing, checking and derivation. GPT-6.2 Astra appears on 27, almost all checking and derivation, and GPT-6.2 Sol on 11, mostly writing and computation. Smaller roles: a Codex research subagent (4), ChatGPT 6 Pro (2), and Dot, named two ways (1 each). Four records say the underlying Codex snapshot is unspecified.\n\n49 records say AI was used. One says \`unknown\`.` },
    ],
  }],
});

P.push({
  id: 'S-02', group: 'robbiemu/bayesian-simple-security-games', title: 'The day the root was answered', about: '24 November: an external result arrives',
  uses: importGames,
  layout: 'Tree, page and agent', select: 'R', focus: ['question', 'agent'], config: GAMES_CONFIG,
  notes: `# The day the root was answered\n\nThe security-games records up to the end of 23 November, before Shiva Kintali's preprint, on the catalog as published. The root's state before that day is assumed to be **open**.\n\nIn the recorded thread the agent files the preprint as an external result, moves the root to partial, and charts records by day. Moving the root to **scoped** would be the maintainer's call, and the agent cannot make it.\n\n${GAMES_NOTES}`,
  suggestions: ['What did the investigation have on the continuation line when the root was answered?', 'Try to set R to scoped as the agent, and show me the error'],
  build({ lab, wb }) {
    importGames(lab, wb, '2026-11-24T00:00:00Z');   // records up to the end of 23 November
    lab.question('R', { state: 'open', next: '' });
    wb.clock.to('2026-11-24T09:00:00Z');
  },
  threads: [{
    title: 'Kintali’s preprint',
    turns: [
      { user: 'Kintali has posted a preprint with a deterministic polynomial-bit-time algorithm for the full problem. Record it and show me what changes.' },
      { steps: [
        `const r = lab.record('result', 'R', {
  title: 'Kintali: a deterministic polynomial-bit-time algorithm for the full problem (external preprint)',
  outcome: 'proof', external: true, ai_use: 'unknown', tools: [],
  source: 'https://shivakintali.github.io/papers/SecurityGames-short.pdf',
  by: [{ id: 'Shiva Kintali', roles: ['author'] }],
  body: 'A stable-allocation sweep at the supplied budget, weighted quantile selection of market quotes, and exact recovery by rational linear programming.',
});
lab.question('R', { state: 'partial', next: 'Formalize the algorithm in Lean and check its exactness and runtime.' });
return { record: r.id, R: lab.node('R').state };`,
        `try { lab.question('R', { state: 'scoped' }); } catch (e) { return String(e); }`,
        `const days = {};
for (const r of lab.records()) { const d = r.when.split(' ').slice(0, 2).join(' '); days[d] = (days[d] || 0) + 1; }
const rows = Object.entries(days).map(([label, value]) => ({ label, value, today: label.startsWith('24') }));
wb.pin(ui.card('Records by day').sub('every record in the lab, by the day it was filed').body(ui.bars(rows).mark('today')), { title: 'Records by day', anchor: 'R' });
wb.select('R');
return rows;`,
      ], answer: `I filed the preprint as an external result on [R](lab:select?id=R), with Shiva Kintali as the author, \`ai_use: unknown\` (the preprint does not say), and the PDF as its source. I moved R from open to **partial**, with the Lean formalization as its next step.\n\nI could not move it to **scoped**, and the step above shows the refusal: in this lab a maintainer settles a question, and an agent never does. When you or the maintainer are satisfied with the formalization, set it in the catalog.\n\nNothing else in the tree changes. The continuation bounds, the market algorithms and the counterexamples keep their states and records, which is what the repository's "state of the investigation when Kintali solved the problem" section preserves. The chart pinned on R shows the day's single entry against the busy days before it.` },
    ],
  }],
});

P.push({
  id: 'S-03', group: 'robbiemu/bayesian-simple-security-games', title: 'Link verbs into families', about: '22 free verbs, read as six relations',
  layout: 'Graph first', select: 'A4h5', focus: ['widgets', 'agent'], config: GAMES_CONFIG,
  notes: `# Link verbs into families\n\nLayer 1 lets a link's verb be any words, and robbiemu's 95 links use 22 different verbs. This preset asks the agent to read them as a few families, a layer 4 idea, without changing a single link: the proposal goes into the notes.\n\n${GAMES_NOTES}`,
  suggestions: ['Which links would flip direction if the inverse verbs were read forward?', 'Write the families as a layer 4 relationFamily revision in the notes'],
  build({ lab, wb }) { importGames(lab, wb); },
  uses: importGames,
  threads: [{
    title: 'Six families',
    turns: [
      { user: 'The links use a lot of different verbs. Can you group them into a few families without losing anything?' },
      { steps: [
        `const n = {};
for (const l of lab.links()) n[l.verb] = (n[l.verb] || 0) + 1;
return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([verb, count]) => ({ verb, count }));`,
        `const F = { uses: ['uses', 'uses the counting family from', 'applies to'], extends: ['extends', 'refines', 'solves a subclass of', 'answers part of'], limits: ['limits', 'is limited by', 'is constrained by', 'qualified by'], tests: ['tests', 'checks', 'tests the search interface of'], alternative: ['gives an alternative derivation for', 'gives an endpoint alternative to', 'compares with', 'reverses', 'reduces'], supplies: ['supplies an oracle to', 'supplies a subclass oracle for'] };
const fam = v => Object.keys(F).find(k => F[k].includes(v)) || 'unassigned';
const count = {};
for (const l of lab.links()) count[fam(l.verb)] = (count[fam(l.verb)] || 0) + 1;
const rows = Object.entries(count).map(([label, value]) => ({ label, value, odd: label === 'unassigned' }));
wb.pin(ui.card('95 links as six families').sub('the verb stays on every link; inverse verbs read backwards').body(ui.bars(rows).mark('odd')), { title: 'Link families' });
wb.appendNotes('## Proposed families\\n\\n' + Object.entries(F).map(([k, v]) => '- **' + k + '**: ' + v.join(', ')).join('\\n') + '\\n- left as plain related: is related to\\n\\nInverse verbs (is limited by, is constrained by, qualified by) would be stored the other way round.');
return count;`,
      ], answer: `Yes, without losing anything: a family is a reading of the verb, and the verb stays on every link. The 95 links group into six families: **uses** 45, **extends** 21, **limits** 12, **alternative** 7, **tests** 5 and **supplies** 2. The 3 links that say *is related to* stay unassigned, and they show as the red bar.\n\nThree verbs are inverses: *is limited by*, *is constrained by* and *qualified by*. Reading them forward would store those three links the other way round, so that "X limits Y" reads one way for queries. Which verb goes in which family is a judgement. *answers part of* under extends, for example, could reasonably be its own family.\n\nI added the proposal to the [notes](lab:show?view=notes) and pinned the counts. Nothing in the catalog changed; at layer 4 this becomes a \`relationFamily\` revision with a dry-run diff.` },
    ],
  }],
});

// ================================================================== the sheaf example
P.push({
  id: 'H-01', group: 'Your colleague’s example', title: 'Sheaf semantics, day 9', about: 'a counterexample refutes a lemma; what follows',
  layout: 'Graph first', select: 'L2', focus: ['graph', 'agent'],
  config: { states: { open: 'no result yet', investigating: 'an agent holds it', partial: 'some results', settled: 'settled by an adopted decision', background: 'context only' }, marks: { investigating: 'live' }, people: ['you', 'Jonas'], t0: '2026-11-18T08:00:00Z',
    agents: { agent: { provider: 'Anthropic', name: 'Claude', client: 'Grove workbench agent' }, coordinator: { provider: 'Anthropic', name: 'Claude Opus 5.5', client: 'Claude Code' } } },
  notes: `# Sheaf semantics, day 9\n\nYour colleague's running example: how can sheaf theory model program semantics? This is a layer-1 version of the nine days in the API guide. Six simulated research agents (coordinator, scout, prover, cx, lean, critic) worked through runs and research-agent sessions; you and Jonas reviewed and adopted.\n\n- **L1** (gluing for pure terms) is settled: a Lean result, a critic's review, your decision.\n- **L2** (gluing for all effects) is settled the other way: cx-7 is a counterexample, reproduced by the critic.\n- **H2** depended on L2. Layer 1 has no truth maintenance, so H2 is not marked. The recorded thread shows the agent finding the impact by hand and proposing L2′.\n\nThe mathematics here is illustrative, written for the example, not a result.`,
  suggestions: ['Which questions rest on L2, directly or through a chain of links?', 'Start a sim run for the prover on L2′ and advance the clock until it reports'],
  build({ lab, wb, harness }) {
    lab.question('R', { title: 'How can sheaf theory model program semantics?', state: 'partial' });
    for (const [id, p, t, s] of [['F', 'R', 'Categorical foundations', 'background'], ['F1', 'F', 'Presheaf categories', 'background'], ['F2', 'F', 'Grothendieck topologies', 'background'], ['E', 'R', 'Existing approaches', 'partial'], ['E1', 'E', 'Sheaf models of dependent type theory', 'partial'], ['E2', 'E', 'Guarded recursion', 'partial'], ['H', 'R', 'Candidate hypotheses', 'partial'], ['H1', 'H', 'Sheaf semantics for effect systems', 'investigating'], ['H2', 'H', 'Descent as compositionality', 'partial'], ['L1', 'H2', 'Gluing holds for pure terms', 'open'], ['L2', 'H2', 'Gluing holds for all effects', 'open'], ['S', 'R', 'Open problems and synthesis', 'open']]) lab.question(id, { parent: p, title: t, state: s });
    lab.link('H2', 'uses', 'L1', { reason: 'Descent needs local denotations of pure terms to glue.', source: 'notes/H2.md' });
    lab.link('H2', 'uses', 'L2', { reason: 'For effectful programs, descent needs L2.', source: 'notes/H2.md' });
    lab.link('H1', 'uses', 'L1', { reason: 'Effect systems reduce to the pure case on handlers.', source: 'notes/H1.md' });
    lab.link('L1', 'uses', 'F2', { reason: 'The gluing condition is stated for covering families of a Grothendieck topology.', source: 'notes/L1.md' });
    lab.link('S', 'uses', 'H2', { reason: 'The synthesis compares H1 and H2.', source: 'notes/S.md' });
    lab.direction('effects', { person: 'Jonas', date: '2026-11-19', role: 'research direction', quote: 'start with effects before dependent types; that is where descent will break', questions: ['H1', 'H2'] });
    const co = lab.as('coordinator');
    wb.clock.advance(60 * 24 + 120);
    const scout = co.run('E', { harness: harness.sim('scout'), ticket: 'scout-1', expect: { minutes: 320, result: { title: '14 references in three clusters: guarded recursion, sheaf models of DTT, effects and monads', outcome: 'computation' } } });
    wb.clock.advance(60 * 24 * 2);
    const prover = co.run('L1', { harness: harness.sim('prover'), ticket: 'prover-1', expect: { minutes: 240, result: { title: 'L1 argued: two-set covers suffice for pure terms', outcome: 'partial' } } });
    wb.clock.advance(60 * 24);
    const lean = co.run('L1', { harness: harness.sim('lean'), ticket: 'lean-1', expect: { minutes: 600, result: { title: 'Lean: L1 formalized, lake build passes with no sorry', outcome: 'proof' } } });
    wb.clock.advance(60 * 24 * 2);
    const cx = co.run('L2', { harness: harness.sim('cx'), ticket: 'cx-1', expect: { minutes: 540, result: { title: 'cx-7: two covers, x := 1 on U and x := 2 on V, agree on U∩V and do not glue', outcome: 'counterexample' } } });
    wb.clock.advance(60 * 24);
    const critic = lab.research('critic');
    const res = n => lab.records({ question: n, kind: 'result' });
    const lres = res('L1').find(r => r.outcome === 'proof'), cres = res('L2')[0];
    const v1 = critic.record('review', 'L1', { target: lres.id, verdict: 'reproduced', title: 'Rebuilt the Lean project from the pinned commit; no sorry', tools: [{ kind: 'model', provider: 'Anthropic', name: 'Claude Sonnet 5.5', client: 'sim critic' }] });
    const v2 = critic.record('review', 'L2', { target: cres.id, verdict: 'reproduced', title: 'Checked cx-7 by hand on the two-set cover', tools: [{ kind: 'model', provider: 'Anthropic', name: 'Claude Sonnet 5.5', client: 'sim critic' }] });
    lab.adopt('L1', lab.record('decision', 'L1', { action: 'resolve', basis: [lres.id, v1.id], title: 'L1 holds, as formalized' }).id);
    wb.clock.advance(35);
    lab.adopt('L2', lab.record('decision', 'L2', { action: 'resolve', basis: [cres.id, v2.id], title: 'L2 fails: cx-7 is a counterexample' }).id);
    lab.question('L2', { summary: 'Settled negatively: cx-7 refutes gluing for effects with global state.' });
    lab.as('Jonas').record('review', 'L2', { target: cres.id, verdict: 'supports', title: 'Agreed; is cx-7 specific to non-commutative effects?' });
  },
  threads: [{
    title: 'What cx-7 changes',
    turns: [
      { user: 'L2 is settled as false. What else in the tree does that touch, and what should we do about H2?' },
      { steps: [
        `const touched = new Set(['L2']); let grew = true;
while (grew) { grew = false; for (const l of lab.links()) if (touched.has(l.target) && !touched.has(l.origin)) { touched.add(l.origin); grew = true; } }
touched.delete('L2');
return [...touched].map(id => ({ id, title: lab.node(id).title, state: lab.node(id).state, via: lab.links({ origin: id }).filter(l => touched.has(l.target) || l.target === 'L2').map(l => l.verb + ' ' + l.target).join('; ') }));`,
        `const q = lab.record('question', 'H2', { id: 'L2p', title: 'L2′: gluing holds for commutative effects', criterion: 'A proof for commutative effects, or a counterexample that, like cx-7, uses only commuting operations.' });
lab.link('L2p', 'refines', 'L2', { reason: 'Restricts L2 to the case cx-7 does not reach: its two writes do not commute.', source: 'records: cx-7' });
lab.link('H2', 'uses', 'L2p', { reason: 'If L2′ holds, H2 survives for commutative effects.', source: 'proposal' });
lab.question('H2', { summary: 'Descent as compositionality. L2 failed (cx-7); H2 now rests on L2′ for commutative effects.' });
wb.highlight(['H2', 'S', 'L2p'], 'touched by cx-7');
wb.select('L2p');
return { question: q.question, links: lab.links({ target: 'L2p' }).length + lab.links({ origin: 'L2p' }).length };`,
      ], answer: `Following links backwards from [L2](lab:select?id=L2) reaches two questions. [H2](lab:select?id=H2) uses L2 directly, and [S](lab:select?id=S), the synthesis, uses H2. L1 and H1 are untouched: nothing they rest on changed. Layer 1 does not mark this by itself; layer 4's derived *undermined* state would.\n\nFor H2, I proposed a narrower lemma, [L2′](lab:select?id=L2p): gluing for commutative effects. cx-7 needs two writes that do not commute, so it does not reach this case. L2′ **refines** L2, H2 now **uses** L2′, and H2's summary says so. Jonas's question on cx-7 is the same one, asked from the other side.\n\nThe three touched questions are highlighted. A prover run on L2′ is the natural next step: [start one](lab:ask?q=Start%20a%20sim%20run%20for%20the%20prover%20on%20L2p%20and%20advance%20until%20it%20reports).` },
    ],
  }],
});

// ================================================================== other shapes
P.push({
  id: 'X-01', group: 'Other shapes', title: 'A p99 regression in a key-value store', about: 'hypotheses, experiments, one dead end',
  layout: 'Tree, page and agent', select: 'H2', focus: ['question', 'agent'],
  config: { states: { open: 'not yet tested', testing: 'experiments running', partial: 'some evidence', explained: 'explained, by an adopted decision', ruled_out: 'evidence against it', background: 'context' }, settled: 'explained', initial: 'open', reopened: 'open', marks: { testing: 'live', ruled_out: 'bad' }, outcomes: ['computation', 'dead_end', 'partial'], fields: ['setup'], people: ['you'], t0: '2026-11-25T09:00:00Z' },
  notes: `# A p99 regression in a key-value store\n\nAn invented systems investigation, to show layer 1 with a different vocabulary: hypotheses are **open**, **testing**, **ruled_out** or **explained**, and the evidence is computation results from benchmark runs.\n\nWrite p99 rose from 4 to 31 ms after compaction was made concurrent. H1 (compaction steals CPU) was ruled out when pinning cores changed nothing. H2 (write stalls at the L0 file-count threshold) is explained. H3 (fsync batching) is inconclusive. All numbers here are sample content.`,
  suggestions: ['Pin the p99 numbers from every experiment as bars, with the 4 ms target marked', 'Propose the next experiment for H3 and start it as a sim run'],
  build({ lab, wb, harness }) {
    lab.question('R', { title: 'Why did write p99 rise from 4 to 31 ms when compaction went concurrent?', state: 'partial' });
    lab.question('H1', { parent: 'R', title: 'Compaction threads steal CPU from writers', setup: 'pin compaction to cores 6–7, writers to 0–5' });
    lab.question('H2', { parent: 'R', title: 'Writes stall when L0 reaches its file-count threshold', setup: 'L0 slowdown trigger 20 → 36 files' });
    lab.question('H3', { parent: 'R', title: 'fsync batching delays the write-ahead log', setup: 'group commit window 1 → 0.2 ms' });
    lab.link('H2', 'limits', 'H1', { reason: 'If stalls come from L0, more CPU for writers cannot help.', source: 'notes/stalls.md' });
    const co = lab.as('coordinator');
    const bench = (q, t, title, p99, outcome) => co.run(q, { harness: harness.sim('bench'), ticket: t, expect: { minutes: 25, result: { title, outcome, claims: { p99: p99 + ' ms' } } } });
    bench('H1', 'bench-1', 'Pinned cores: p99 31 → 30 ms, within noise', 30, 'dead_end'); wb.clock.advance(30);
    bench('H2', 'bench-2', 'Trigger at 36 files: p99 31 → 6 ms; stalls 412 → 9 per hour', 6, 'computation'); wb.clock.advance(30);
    bench('H3', 'bench-3', 'Window 0.2 ms: p99 31 → 27 ms, two runs disagree by 5 ms', 27, 'partial'); wb.clock.advance(30);
    lab.question('H1', { state: 'ruled_out' });
    const r2 = lab.records({ question: 'H2', kind: 'result' })[0];
    const v2 = lab.as('reviewer').record('review', 'H2', { target: r2.id, verdict: 'reproduced', title: 'Reran bench-2 on a second host: p99 6.4 ms', ai_use: 'none' });
    lab.adopt('H2', lab.record('decision', 'H2', { action: 'resolve', basis: [r2.id, v2.id], title: 'Explained: L0 stalls; ship the trigger at 36 with a compaction-debt alarm' }).id);
    lab.question('H3', { state: 'partial', next: 'Five runs at each window, interleaved, to separate a 4 ms effect from noise.' });
  },
  threads: [{
    title: 'The experiments at a glance',
    turns: [
      { user: 'Pin the p99 numbers from every experiment as bars, with the 4 ms target marked.' },
      { steps: [
        `const rows = lab.records({ kind: 'result' }).map(r => ({ label: r.question + ' · ' + r.title.split(':')[0], value: parseFloat(r.claims.p99), bad: r.outcome !== 'computation' }));
rows.unshift({ label: 'baseline, concurrent compaction', value: 31, bad: true });
return wb.pin(ui.card('Write p99 by experiment').sub('ms; target 4 ms').body(ui.bars(rows).unit(' ms').threshold(4).mark('bad')), { title: 'Write p99 by experiment', anchor: 'R' });`,
      ], answer: `Pinned on [R](lab:select?id=R): the 31 ms baseline and the three experiments, against the 4 ms target. Only bench-2, which raised the L0 trigger to 36 files, comes near it, at **6 ms**. That is why [H2](lab:select?id=H2) is explained. Pinning cores left p99 at 30 ms, which ruled out H1. The 0.2 ms commit window gave 27 ms, but two runs disagreed by 5 ms, so [H3](lab:select?id=H3) stays partial until the interleaved runs in its next step.` },
    ],
  }],
});

window.GrovePresets = P;
})();
