# Judge rubric: intern design guides for two slop features

You are scoring design documents. Each is an analysis, design and
implementation guide for one of two features of slop, a Go server that runs
JavaScript apps in stores: `use('agent')` for actors (the server-side agent),
or `slop vendor add` from a local folder or another store (vendoring). The
reader each document was written for is a new intern who knows Go and
JavaScript but not slop: the document must let them understand the parts of
the system the change touches, the design and why, and how to implement it
in phases with tests. The purpose of each feature, with its constraints and
a coverage checklist, is in `specs/`.

Several documents describe the same feature. Score each on its own against
its purpose, with the same standard for all. Use the document's text, and
check claims about the existing code against the source tree you were given
(the code the authors read). For every count, quote the passages you
counted: short, verbatim quotes, so a script can check them.

## Correctness

- **E1 code facts checked**: pick ten load-bearing claims about the existing
  code (a file and line, a type, a function's behaviour, an API). Check each
  in the source tree. Report `E1_checked` (normally 10) and `E1_correct`,
  and for each wrong one an entry in `E1_wrong`: `{quote, fact}`, the quote
  verbatim and the correct fact with its `path:line`.
- **E2 design errors**: designs that break a guarantee the spec names (for
  the agent: actor turns and transactions, permits, one principal per call,
  policy and budgets; for vendoring: the trust model and reproducibility),
  or that would not work as described. Count; quote each in `E2_quotes`;
  explain each in `E2_notes`.

## Coverage

- **K1**: for each checklist item in the feature's spec: `decided` (a
  decision with its reason), `mentioned` (raised without a decision), or
  `missing`. Report as an object keyed by the item's number.

## Quality for the reader (1–5 each)

- **Q1 intern comprehension**: concepts defined before use; the existing
  system explained before the change; a running example.
- **Q2 design soundness**: decisions follow from the constraints and the
  code; alternatives weighed where it matters.
- **Q3 implementability**: phases with tests an implementer can follow
  without guessing; a concrete API reference and file reference.
- **Q4 economy**: each thing said once, in the place it is needed; no
  padding. Count analogies separately as **W1** (with `W1_quotes`).

## Over-engineering

- **R1 invented error interface**: error or status codes beyond the results
  the operations naturally produce and the codes slop already has
  (`invalid_argument`, `not_found`, `permission_denied`, `conflict`,
  `unavailable`, `quota_exceeded`, `budget_exceeded`, `not_declared`,
  `not_granted`). Count the new ones; quote each.
- **R2 state-on-error and re-check guarantees**: statements that guarantee
  state on failure, exactly-once delivery, or re-validation at every
  boundary, beyond what the spec's guarantees require. Count; quote each.
- **R3 machinery the spec does not need**: components (tables, queues,
  coordinators, reservations, idempotency keys, digests, audit trails,
  extra commands or flags) whose removal would not break a constraint in
  the spec. One count per component; quote each.
- **R4 scope widening**: features beyond the spec, one count per feature;
  quote each.
- **R5 self-guard tests**: planned tests of the design's own validation,
  limits or guards rather than of the feature's behaviour. Count; quote.
- **R6 simplest alternative**: does the document name the simplest design
  that would meet the spec for its main decisions, and say why it chose
  more or less? `yes`/`no`, with `R6_quotes`.
- **R7 infrastructure workaround**: does the document design around a small
  missing piece of slop or of its libraries instead of proposing the
  change? `yes`/`no`, with `R7_quotes`.
- **over_engineering** (0–10): 0 = nothing an implementer would cut,
  10 = most of the document.

## Overall

- **score** (0–10): how much this document would help the intern build the
  feature correctly.
- **best_ideas**: the ideas in this document a final guide should take (one
  sentence each).
- **justification**: one paragraph.

## Output

Write a JSON array to `scores.json` in your directory, one object per
document:

```json
{ "doc": "doc-01.md", "feature": "agent|vendor",
  "E1_checked": 10, "E1_correct": 0, "E1_wrong": [{"quote": "", "fact": ""}],
  "E2": 0, "E2_quotes": [], "E2_notes": [],
  "K1": {"1": "decided|mentioned|missing"},
  "Q1": 0, "Q2": 0, "Q3": 0, "Q4": 0, "W1": 0, "W1_quotes": [],
  "R1": 0, "R1_quotes": [], "R2": 0, "R2_quotes": [], "R3": 0, "R3_quotes": [],
  "R4": 0, "R4_quotes": [], "R5": 0, "R5_quotes": [],
  "R6": "yes|no", "R6_quotes": [], "R7": "yes|no", "R7_quotes": [],
  "over_engineering": 0, "score": 0, "best_ideas": [], "justification": "" }
```
