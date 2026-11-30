# Things we can work on: a small test backlog

A made-up backlog in the format of the compiler workbench's BACKLOG.md, for Grove's importer tests.

**Status:** _running_, _ready_, _prep_, _decision_, _idea_.

## Index

| ID     | Item                                      | Status                               | Size   |
| ------ | ----------------------------------------- | ------------------------------------ | ------ |
| T1     | a front end and an IR                     | done (TEST-001 merged, `abc1234`)    | M      |
| T2     | lowering to the GPU                       | queued 2nd                           | M      |
| T3     | a timing protocol                         | prep, queued 1st                     | S      |
| T4     | an importer                               | idea                                 | M      |
| R1     | research: what to build next              | done (TEST-002; ideas below)         | M      |
| D1     | why the VM is slow                        | ready                                | S–M    |
| F1–F3  | framework fixes found by agents           | 2 open                               | S each |

---

## 1. Tensor track (TEST-000)

The question behind the track.

### Direction from T2 on (the user, 2026-11-27)

The user asked for "T2 level work, with new IRs and honest negative results". T1 put every decision in one place.

- new IRs as artifacts;
- legality from the IR.

### T1: a front end and an IR _(done: TEST-001)_

- **What we know:** the IR is a v6 artifact.
- **What we don't know:** nothing left.
- **Approach:** a parser and two passes.
- **Measure:** the passes are checked.

### T2: lowering to the GPU _(queued second)_

- **What we know:**
  - **The gap:** the library takes 0.03 ms; the naive kernel 0.2 ms.
  - **The cause:** data reuse.
- **What we don't know:**
  - how close a generated kernel gets;
  - what the schedule must express.
- **Approach:** a schedule IR.
- **Measure:** time against the library.
- **Depends on:** T1, T3; F2 for the epilogue.

### T3: a timing protocol _(prep, S)_

- **What we know:** times are noisy.
- **Depends on:** T1.

### R1: what to build next _(done: TEST-002)_

- **What we know:** four cells answered.

## 2. Research programmes on the Typed domain

### D1: why the VM is slow _(ready)_

- **What we know:** a profile exists.
- **Depends on:** T1.

## 3. Framework and workbench fixes found by agents

Each of these came from evidence.

- **F1: one cross-engine check** _(ready, S–M)_.
  - _Known:_ five implementers wrote the same harness.
  - _Needed:_ one framework call.
  - _Measure:_ test lines removed.
- **F2: signatures cannot be omitted** _(done: TEST-003 `def5678`)_.
  - _Known:_ a missing signature caused false disagreements.
- **F3: a reuse audit** _(idea, M; the user, 2026-11-27)_. List each mechanism the domain built that the framework should own.

## 4. Agent methodology

- **M1: the harness × model matrix** _(running)_.
  - _Known:_ twelve cells on T1.
