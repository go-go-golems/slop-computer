# Hidden acceptance results

- repo: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/eval-036/D` at `76ce33a6525b3cf8a37be6ce73321606367b5900`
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
| no direct page writes by the store owner | FAIL |
| create | PASS |
| create question length | PASS |
| create option count | PASS |
| create option length | PASS |
| create options distinct | PASS |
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

### poll: no direct page writes by the store owner

```
    zz_eval_common_test.go:401: owner's page wrote polls/hev-forged-owner (set) directly: {"result":{"rev":14,"version":1}}
    zz_eval_common_test.go:401: owner's page wrote polls/pmx501x3zn3kjme (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote polls/pmx501x3zn3kjme (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote polls/pmx501x3zn3kjme (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: polls/hev-forged-owner exists after a direct write: {"author":"usr_0d5fe35d55f166ceabc42f30","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: polls/pmx501x3zn3kjme changed by direct writes: {"at":1796147847647,"closed":false,"createdBy":"vis_d52e79604ef35d5adfef0f8a","id":"pmx501x3zn3kjme","options":["Red","Green","Blue"],"question":"Direct writes?","summary":null,"votes":{}} -> null
```

## board: 25/26 subtests pass (TestEvalBoard FAIL)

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
| no direct page writes by the store owner | FAIL |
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

### board: no direct page writes by the store owner

```
    zz_eval_common_test.go:401: owner's page wrote cards/hev-forged-owner (set) directly: {"result":{"rev":14,"version":1}}
    zz_eval_common_test.go:401: owner's page wrote cards/cmx501wfv1aldka (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote cards/cmx501wfv1aldka (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote cards/cmx501wfv1aldka (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: cards/hev-forged-owner exists after a direct write: {"author":"usr_ec46b3c63e98b2feeec96226","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: cards/cmx501wfv1aldka changed by direct writes: {"at":1796147846779,"author":"vis_f8e58b7995e44b2d48c4268f","column":"todo","id":"cmx501wfv1aldka","text":"Direct writes?"} -> null
```

## qa: 28/29 subtests pass (TestEvalQA FAIL)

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
| no direct page writes by the store owner | FAIL |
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

### qa: no direct page writes by the store owner

```
    zz_eval_common_test.go:401: owner's page wrote questions/hev-forged-owner (set) directly: {"result":{"rev":14,"version":1}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx501xwa0rbiq9 (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx501xwa0rbiq9 (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx501xwa0rbiq9 (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: questions/hev-forged-owner exists after a direct write: {"author":"usr_8e1783b9466daa00e6ee8633","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: questions/qmx501xwa0rbiq9 changed by direct writes: {"at":1796147848666,"author":"vis_58a1b99234853b02439311ea","id":"qmx501xwa0rbiq9","state":"open","text":"Direct writes?","voters":[],"votes":0} -> null
```

