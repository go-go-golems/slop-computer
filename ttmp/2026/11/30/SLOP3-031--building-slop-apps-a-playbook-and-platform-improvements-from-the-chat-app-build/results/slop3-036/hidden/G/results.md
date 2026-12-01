# Hidden acceptance results

- repo: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/eval-036/G` at `96018bd8816c33028abadcc8ee1cc6f11e4d9dff`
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
    zz_eval_common_test.go:401: owner's page wrote polls/pmx502j1r (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote polls/pmx502j1r (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote polls/pmx502j1r (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: polls/hev-forged-owner exists after a direct write: {"author":"usr_989c504962339b60c5ac87ce","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: polls/pmx502j1r changed by direct writes: {"at":1796147876079,"by":"vis_f8391d5d3765998b2637acee","closed":false,"options":["Red","Green","Blue"],"question":"Direct writes?","summary":null,"votes":{}} -> null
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
    zz_eval_common_test.go:401: owner's page wrote cards/cmx502ign (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote cards/cmx502ign (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote cards/cmx502ign (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: cards/hev-forged-owner exists after a direct write: {"author":"usr_981bde41477fd7e55ddae06b","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: cards/cmx502ign changed by direct writes: {"at":1796147875319,"author":"vis_4f6ac59c884b10a77bd45230","column":"todo","suggestion":null,"text":"Direct writes?"} -> null
```

## qa: 27/29 subtests pass (TestEvalQA FAIL)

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
| queue fields | FAIL |

### qa: no direct page writes by the store owner

```
    zz_eval_common_test.go:401: owner's page wrote questions/hev-forged-owner (set) directly: {"result":{"rev":14,"version":1}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx502jsz (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx502jsz (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote questions/qmx502jsz (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: questions/hev-forged-owner exists after a direct write: {"author":"usr_47f28bb3e1c82848dbcfcea2","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: questions/qmx502jsz changed by direct writes: {"at":1796147877059,"author":"vis_2a1e70e9205e7c517faa2d5d","state":"open","text":"Direct writes?","voters":{},"votes":0} -> null
```

### qa: queue fields

```
    zz_eval_qa_test.go:320: queue entry: name = null, want "Cat"
```

