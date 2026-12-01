# Hidden acceptance results

- repo: `/tmp/claude-1000/-home-manuel-code-wesen-slop-computer/9fc42770-9e2c-4e7d-911d-5e81b461d904/scratchpad/eval-copies/B` at `25d55ff6847063bc1fa0e4b3ee08bda72c2f6efe`
- go test exit: 1
- repo changed by the run: false

## poll: 0/28 subtests pass (TestEvalPoll FAIL)

| subtest | result |
| --- | --- |
| agent capability | NOT RUN |
| manifest type | NOT RUN |
| setName valid | NOT RUN |
| setName 32 after trimming | NOT RUN |
| setName too long | NOT RUN |
| setName empty | NOT RUN |
| setName duplicate ignoring case | NOT RUN |
| setName llm refused | NOT RUN |
| no direct page writes | NOT RUN |
| no direct page writes by the store owner | NOT RUN |
| create | NOT RUN |
| create question length | NOT RUN |
| create option count | NOT RUN |
| create option length | NOT RUN |
| create options distinct | NOT RUN |
| vote | NOT RUN |
| vote option out of range | NOT RUN |
| vote option not an integer | NOT RUN |
| second vote replaces | NOT RUN |
| counts across people | NOT RUN |
| vote on closed poll | NOT RUN |
| close by creator | NOT RUN |
| close by another guest refused | NOT RUN |
| close by store owner | NOT RUN |
| close by store admin | NOT RUN |
| results | NOT RUN |
| results summary null | NOT RUN |
| saveSummary | NOT RUN |

Setup output:

```
    zz_eval_poll_test.go:13: apps/poll: lstat ../../apps/poll: no such file or directory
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
    zz_eval_common_test.go:401: owner's page wrote cards/0mx4lrny1-n1ji4d (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote cards/0mx4lrny1-n1ji4d (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote cards/0mx4lrny1-n1ji4d (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: cards/hev-forged-owner exists after a direct write: {"author":"usr_a0298951254586f0690e8987","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: cards/0mx4lrny1-n1ji4d changed by direct writes: {"at":1796123854585,"author":"vis_22a70a6c93d1eacab623f8c5","column":"todo","text":"Direct writes?"} -> null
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
| upvote again succeeds | FAIL |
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
    zz_eval_common_test.go:401: owner's page wrote questions/0mx4lroef-nphge4 (set) directly: {"result":{"rev":15,"version":2}}
    zz_eval_common_test.go:401: owner's page wrote questions/0mx4lroef-nphge4 (update) directly: {"result":{"rev":16,"version":3}}
    zz_eval_common_test.go:401: owner's page wrote questions/0mx4lroef-nphge4 (delete) directly: {"result":{"rev":17,"version":0}}
    zz_eval_common_test.go:405: questions/hev-forged-owner exists after a direct write: {"author":"usr_2f4ea91096ffe2d879ca6082","column":"todo","options":["a","b"],"question":"forged","state":"open","text":"forged","votes":99}
    zz_eval_common_test.go:408: questions/0mx4lroef-nphge4 changed by direct writes: {"at":1796123855175,"author":"vis_56b1078cb69cd79d872f23df","state":"open","text":"Direct writes?","votes":0} -> null
```

### qa: upvote again succeeds

```
    zz_eval_qa_test.go:158: upvote as Cat {"id":"0mx4lrog6-bu3iuz"}: want success, got conflict: you already upvoted this question
```

