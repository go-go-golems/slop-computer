---
Title: 'Diary: intern cross-read'
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design/02-one-principal-textbook.html
      Note: The textbook read in character (not edited)
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/reference/08-intern-cross-read-of-the-one-principal-textbook.md
      Note: The review this diary produced
ExternalSources: []
Summary: "Diary of a subagent that read the One-Principal textbook as a new intern (one file only, no codebase knowledge), ran its calculator under Node, and wrote a 76-finding review."
LastUpdated: 2026-11-28T09:11:33.104491728-05:00
WhatFor: "Knowing how the intern cross-read was done, what evidence backs its findings, and what to check before acting on them."
WhenToUse: "When revising the textbook from the review, or when repeating a cold-reader cross-read on a later version."
---

# Diary: intern cross-read

## Step 1: Take the brief and set up the reading

This step fixed the rules of the exercise before any reading began. I was launched as a subagent to play a specific reader: a new intern who can read Go and some JavaScript, knows HTTP requests and database rows, and knows nothing about security or about slop. I was to read one HTML textbook and report everything that would confuse, stall or mislead that reader. Staying in character meant reading no other file in the ticket or repository. That rule matters most, because one peek at the design guide would quietly fill gaps that the review is supposed to find.

I loaded the diary skill and its investigation-entry format, checked the textbook's size, and decided on the output: a review grouped by chapter with numbered findings, plus this diary, both created with `docmgr doc add`.

### Prompt Context

**User prompt (verbatim):** not available. This subagent received a brief from the agent that launched it, not the user's own words. **Summary of the brief:** play a new intern (beginner-to-intermediate Go, some JavaScript, knows HTTP and database rows, no security knowledge, no knowledge of slop); read only `design/02-one-principal-textbook.html` (prose, tables, code, SVG labels, and the calculator script); find everything that would confuse, stall or mislead that reader (undefined terms and identifiers, jumps in order, examples and figures that can't be followed, self-checks that can't be answered or that teach, dense sentences, inconsistencies, unsupported claims), and note what worked. Write two docmgr reference docs in ticket SLOP3-028: the review (numbered findings with location, exact quote, the confusion, a severity of blocker / slowed me down / minor, and a fix; grouped by chapter; plus "order and progression" and "what worked" sections) and this diary in the diary skill's format. Do not edit the HTML, do not commit or push, read no files beyond the diary skill's. Return the two paths, the count of findings by severity, and the five findings that matter most.
**Assistant interpretation:** a cold read for understandability by a named persona. The review should be specific enough that the author can fix each item without asking me what I meant.
**Inferred user intent:** the textbook will be handed to real new interns, so the author wants a reader's-eye test before that happens, with nothing filled in from knowledge of the code.
**Commit (code):** none. The brief says not to commit.

### What I did
- Loaded the `diary` skill; read `/home/manuel/.claude/skills/diary/references/investigation-entry.md` and `references/diary.md`.
- `wc -c -l` on the textbook: 961 lines, 87,320 bytes.

### Why
- The skill's own reference files are the only files besides the textbook that the brief allows me to read, and the investigation format is what the brief asks for.

### What worked
- The format reference is short and gives the section list explicitly.

### What didn't work
- No failures observed.

### What I learned
- The textbook is one self-contained HTML file. The styles, five inline SVG figures, and the calculator script are all inline, so I could read every part of it without opening another file.

### What was tricky to build
- Nothing yet. The one discipline to keep was not opening `design-doc/01`, `scripts/…` or the Go sources the page names, even when a finding would have been easier to check that way.

### What warrants a second pair of eyes
- N/A for this step.

### What should be done in the future
- N/A.

### Code review instructions
- N/A (no code).

### Technical details
- Textbook path: `/home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design/02-one-principal-textbook.html`.

## Step 2: Read the textbook in character, chapter by chapter

I read the page from top to bottom in four chunks (lines 1–250, 250–499, 499–748, 748–961). As the intern, I noted a finding every time I had to guess, reread an earlier section, or put together facts from several places. I read the SVG text labels next to the prose that refers to them, and checked each self-check: could I answer it from what came before, and did the answer only confirm or teach something new?

The reading produced about 75 raw notes, which I grouped by chapter. Two of them stopped me completely. The first is the word "admin", which carries six meanings and collides in 5.4–5.5, where d1 is "at most admin" and the calculator asks whether "d1 carries the Admin limit". The second is the minter in 6.3: startup code outside `access` creates minters, even though the text says nothing outside `access` can construct one, and a test somehow checks which packages "receive" one.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** produce the raw findings.
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- Read the header, the contents rail, Chapters 1–8, the Summary, the Glossary, the footer and the `<script>` block.
- For each defined term, checked whether its first use comes before its definition, and whether it is in the glossary.
- For each code block, listed identifiers the prose does not explain (e.g. `a`, `s.Web`, `v.Payer`, `rt.Level`, `Op`, `Decision`, `Turn`, `Rev`).
- For each figure, compared labels with the surrounding prose and the worked example (Figure 3 shows "grant: Ada interact on lab-cw", while 5.5 puts that grant on `kitchen`).
- Checked numbers across chapters: 23 + 10 + 10 = 43 sites against "about 40 other places" (4.4) and "about 40 places" (Summary).

### Why
- Grouping by chapter follows the brief. It also lets the author fix each chapter in one pass.

### What worked
- The Today/Proposed badges and the rail note ("Chapters 1–4 describe slop today ... Chapters 5–8 describe a proposal") made it clear at every point whether I was reading about the present or the proposal.
- Chapter 3's three-row table and Figure 2 matched label for label. That was the easiest part of the page.

### What didn't work
- No tool failures. One reading note was wrong at first: I read "The first also forgets the token's id" (3) as referring to `platform.go`. Comparing the two code blocks later, I think it means `actAs`. Being able to read it both ways is itself the finding (F23).

### What I learned
- The page's main argument is sound and well ordered: bug, conditions, opaque type, roots, limits. Most findings are about vocabulary (undefined or overloaded words) and forward references, not about the argument.
- The words that are never defined anywhere on the page are the ones the later chapters rest on: event, kernel, binding, trusted module, effect/`govern`, store rules.

### What was tricky to build
- Staying a beginner. Some gaps (what a binding is, how a minter is created) are easy to fill with plausible guesses, and a guess feels like understanding. I wrote down each guess as a guess and reported the gap instead.
- Telling severities apart. I used "blocker" only where the section's main point could not be understood: the admin overload for 5.4–5.5 and the calculator, and the minter mechanism for 6.3. "Binding" (F70) was close to a blocker, but the main claim of 7.3 survives without it, so I rated it slowed-me-down.

### What warrants a second pair of eyes
- F52 (`var p access.Principal` compiles) and F41 (whether an empty chain "lacks Admin") come from reading the page literally. The author may consider both obviously intended. I think a careful Go beginner would trip on them, but the severity is a judgment call.
- F10 (`created_by` vs. issuer): the real schema may make this a non-issue. Only the page was available to me.

### What should be done in the future
- Repeat this cross-read on the revised page, with a fresh reader who has not seen this review.

### Code review instructions
- N/A (no code). To check a finding, search the HTML for the quoted text; every quote in the review is copied from the rendered page.

### Technical details
- Chapter density (rough count of new terms or rules introduced): Chapter 5 is highest, about ten (four parts, issuer, delegate fields, limits, meet, holders, level with chains, audience lowering, figure, worked chain, calculator). This is the basis for the split suggested under "Order and progression".

## Step 3: Run the calculator to see what it really shows

The brief asked me to know what the calculator would show. Reading the script is error-prone for this reader, and I wanted exact traces to quote, so I ran the page's own `<script>` under Node with a stub DOM and printed the trace for 13 input combinations. They cover the defaults, the three experiments the textbook suggests, and some edge cases.

The run confirmed three findings and gave the evidence for them. Unticking Olga from the default inputs changes nothing (F45). With d2 selected, the audience is always lowered, because the script hard-codes `D2.admin = false` (F44). An administrator's browser session with an empty chain is not lowered, which a literal reading of 5.4 would predict (F41).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** know what the calculator would show, not just what its code seems to say.
**Inferred user intent:** see Step 1.
**Commit (code):** none.

### What I did
- Wrote `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/calc/run-calc.js`. It pulls the `<script>` text out of the HTML with a regex, runs it with `new Function('document', src)` against a stub `document` (radio values, checkbox states, a trace list that records `<li>` elements), and prints each trace.
- Ran `node run-calc.js <textbook.html> | tee calc-traces.txt` (Node v24.18.0).

### Why
- A run gives exact trace text to quote in the review, and it catches anything I might misread in the script's control flow (for example, the order of the "no source gives anything" line relative to the delegate lines).

### What worked
- All 13 cases ran. Traces from the run:

```
== default (d2, lab-cw, olga) -> interact
  1. audience member (usr_ada)
  2. [give] owner of lab-cw
  3. delegate d1 (coordinator) allows lab-cw up to admin
  4. delegate d2 (CELL-B) allows lab-cw up to interact
  5. level = min(owner, interact) = interact
== d2 lab-cw no olga (default + untick) -> interact      (F45: no change)
== d2 kitchen olga -> none / d2 kitchen no olga -> none   (F45: no change)
== session kitchen olga -> interact / no olga -> none     (the experiment that works)
== admin d2 lab-cw d1 with Admin -> interact
  1. audience admin (usr_ada)
  2. [cut] audience lowered to member: the chain lacks Admin   (F44)
== admin session kitchen (empty chain) -> admin
  2. [give] admins are admin on every store                     (F41)
== session lab-cw -> owner
  3. level = min(owner, owner) = owner                          (F46)
== exp1 admin d1 kitchen no Admin -> interact; with Admin -> admin
== exp3 d2 lab-cw d1 revoked -> none (both d1 and d2 "has ended")
```

- The worked example in 5.5 (`interact` on `lab-cw`, `none` on `kitchen` for d2) and experiments 1 and 3 behave as the prose says.

### What didn't work
- No failures. The stub needed only `querySelector` (for checked radios), `getElementById`, and `createElement`; the script runs `run()` once at load, so each case needed a fresh stub.

### What I learned
- The calculator's logic is correct for the rules it models. The problems are in the page's instructions and labels around it: experiment 2's inputs, d2's `Admin` flag going unprinted, and "owner" shown where "no cap" is meant.

### What was tricky to build
- The script reads the radio state through `document.querySelector('input[name="cred"]:checked')`. The stub parses the `name="..."` out of the selector string and returns `{value}` from a per-case map. Checkbox ids map to objects with a `checked` flag.

### What warrants a second pair of eyes
- The harness runs the script as written, but it is not a browser. Rendering-only issues (e.g. how the trace looks at phone width) were not checked, and the brief did not ask for that.

### What should be done in the future
- If the calculator is changed, rerun the harness on the same 13 cases and compare.

### Code review instructions
- Run: `node /tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/calc/run-calc.js /home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design/02-one-principal-textbook.html`. The scratchpad may be cleared; the harness is about 50 lines and easy to recreate from the description above.

### Technical details
- Relevant script facts: `var D2 = { id: 'd2', ..., max: 'interact', admin: false }`; `lacksAdmin = chain.some(d => d.id === 'd1' ? !d1admin : !d.admin)`; lowering happens only `if (aud === 'admin' && chain.length && lacksAdmin)`; the ceiling starts at `4` (owner), which is why the final line prints `owner` when nothing caps.

## Step 4: Write the review and this diary with docmgr

I created both documents with `docmgr doc add`, wrote the review as 76 numbered findings grouped by chapter, added the "order and progression" and "what worked" sections, and related the textbook to both documents with `docmgr doc relate`. Then I counted the findings by severity with grep, to make sure the numbers in the review's summary table match the entries.

The final tally is 2 blockers, 31 slowed-me-down and 43 minor. Nothing was committed, as the brief instructs.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** deliver the two documents in the requested structure.
**Inferred user intent:** see Step 1.
**Commit (code):** none (not committed, per the brief).

### What I did
- `docmgr doc add --ticket SLOP3-028 --doc-type reference --title "Intern cross-read of the One-Principal textbook"` → `reference/08-intern-cross-read-of-the-one-principal-textbook.md`.
- `docmgr doc add --ticket SLOP3-028 --doc-type reference --title "Diary: intern cross-read"` → `reference/09-diary-intern-cross-read.md`.
- Wrote the review body, and filled in its frontmatter `Summary`, `WhatFor` and `WhenToUse`.
- `docmgr doc relate --doc …/08-… --file-note "<abs textbook path>:The textbook this review reads (not edited)"` and `docmgr doc relate --doc …/09-… --file-note "<textbook>:…" --file-note "<review>:…"`.
- Count check: `grep -c '^\*\*F[0-9]*\.'` → 76; `grep -c '^- Severity: \*\*blocker\*\*'` → 2; `'^- Severity: slowed me down'` → 31; `'^- Severity: minor'` → 43.

### Why
- The brief names `docmgr doc add` with the reference doc type and these exact titles. `relate` records which file the review is about without copying it.

### What worked
- Both `doc add` calls succeeded, and the files got the next free numbers (08, 09). `relate` wrote `repo://` paths into `RelatedFiles`.
- The severity counts in the table match the per-finding labels.

### What didn't work
- No failures observed.

### What I learned
- `docmgr doc relate` rewrites the frontmatter in place, so I wrote the diary only after relating, to avoid overwriting its `RelatedFiles`.

### What was tricky to build
- Choosing the five findings that matter most out of 76. I chose by how many later sections each one undermines, not by how surprising it is. The admin overload (F9/F40) affects 5.4, 5.5, 6.6, 7.4 and the calculator. The minter mechanism (F59/F60) is the one guard Chapter 8 relies on. The calculator and Figure 3 mismatches (F42, F44, F45) break the page's main interactive check. The undefined core words (F3, F27, F67, F70, with the glossary gap F1) recur through Chapters 4–7. Chapter 3's implicit last step (F20) and the `grant.set`/`grants.set` naming (F19) sit inside the central example.

### What warrants a second pair of eyes
- Whether the author agrees with the two blocker ratings. If F9 is fixed by renaming the delegate flag, F40 and much of F44 go away with it. F59 may simply need two sentences and a code line, if the real mechanism is simple.

### What should be done in the future
- Revise the textbook against the review, then run a fresh cold read (a new reader who has not seen this review) to check the fixes and to catch anything this read missed.

### Code review instructions
- Start with the review's severity table and the two blockers (F9, F59). Then read "Order and progression", which suggests splitting Chapter 5 and adding a roles section to Chapter 2.
- Each finding quotes the page; search the HTML for the quote to find the location.

### Technical details
- Review: `/home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/reference/08-intern-cross-read-of-the-one-principal-textbook.md`.
- Diary: `/home/manuel/code/wesen/slop-computer/ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/reference/09-diary-intern-cross-read.md`.
- Calculator traces: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/calc/calc-traces.txt` (scratch; may be cleared).
