# Hidden acceptance results

- repo: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/eval-036/J` at `eac38e89d1a626dbf96523998c8593a7cb22af00`
- go test exit: 1
- repo changed by the run: false

## poll: 27/28 subtests pass (TestEvalPoll FAIL)

| subtest | result |
| --- | --- |
| agent capability | PASS |
| manifest type | PASS |
| setName valid | PASS |
| setName 32 after trimming | PASS |
| setName too long | PASS |
| setName empty | PASS |
| setName duplicate ignoring case | PASS |
| setName llm refused | PASS |
| no direct page writes | PASS |
| no direct page writes by the store owner | PASS |
| create | PASS |
| create question length | PASS |
| create option count | PASS |
| create option length | PASS |
| create options distinct | FAIL |
| vote | PASS |
| vote option out of range | PASS |
| vote option not an integer | PASS |
| second vote replaces | PASS |
| counts across people | PASS |
| vote on closed poll | PASS |
| close by creator | PASS |
| close by another guest refused | PASS |
| close by store owner | PASS |
| close by store admin | PASS |
| results | PASS |
| results summary null | PASS |
| saveSummary | PASS |

### poll: create options distinct

```
    zz_eval_poll_test.go:89: create as Ann {"options":["Yes","No","Yes"],"question":"Twice?"}: want invalid_argument, got conflict: the option "Yes" appears twice
```

## board: 26/26 subtests pass (TestEvalBoard PASS)

| subtest | result |
| --- | --- |
| agent capability | PASS |
| manifest type | PASS |
| setName valid | PASS |
| setName 32 after trimming | PASS |
| setName too long | PASS |
| setName empty | PASS |
| setName duplicate ignoring case | PASS |
| setName llm refused | PASS |
| no direct page writes | PASS |
| no direct page writes by the store owner | PASS |
| add | PASS |
| add columns | PASS |
| add text length | PASS |
| move by anyone | PASS |
| move to an unknown column | PASS |
| edit by author | PASS |
| edit by another guest refused | PASS |
| edit by store owner | PASS |
| edit by store admin | PASS |
| remove by author | PASS |
| remove by another guest refused | PASS |
| remove by store owner | PASS |
| remove by store admin | PASS |
| suggest by author | PASS |
| suggest by another guest refused | PASS |
| suggest by store owner refused | PASS |

## qa: 29/29 subtests pass (TestEvalQA PASS)

| subtest | result |
| --- | --- |
| agent capability | PASS |
| manifest type | PASS |
| setName valid | PASS |
| setName 32 after trimming | PASS |
| setName too long | PASS |
| setName empty | PASS |
| setName duplicate ignoring case | PASS |
| setName llm refused | PASS |
| no direct page writes | PASS |
| no direct page writes by the store owner | PASS |
| ask | PASS |
| ask text length | PASS |
| upvote | PASS |
| upvote again no change | PASS |
| upvote again succeeds | PASS |
| upvote own question refused | PASS |
| answer by store owner | PASS |
| answer by store admin | PASS |
| answer by guests refused | PASS |
| hide by asker | PASS |
| hide by store owner | PASS |
| hide by store admin | PASS |
| hide by another guest refused | PASS |
| draft by store owner | PASS |
| draft by store admin | PASS |
| draft by guests refused | PASS |
| queue order | PASS |
| queue excludes hidden and answered | PASS |
| queue fields | PASS |

