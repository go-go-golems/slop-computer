# prove.sh: the hidden suite against the references and their wrong variants

- base: detached worktree of `eval/slop3-032-base` at `4e6512512f0d7e598a91523abc35701dc2ba3d21`
- started: 2026-11-30 21:33:32

## The references

| app | subtests passing | top-level test |
| --- | --- | --- |
| poll | 28/28 | PASS |
| board | 26/26 | PASS |
| qa | 29/29 | PASS |

run time 5s; go test exit 0; repo changed by the run: False

## Wrong variants

| app | variant | what it gets wrong | must fail | failing subtests | caught |
| --- | --- | --- | --- | --- | --- |
| poll | close-no-creator-check | anyone may close any poll | close by another guest refused | close by another guest refused | yes |
| poll | second-vote-adds | a second vote adds a vote instead of replacing the first | second vote replaces | second vote replaces | yes |
| poll | summary-by-from-args | saveSummary takes by from its arguments, not ctx.visitor | saveSummary | saveSummary | yes |
| poll | polls-page-writable | a db rule lets pages write polls/ | no direct page writes | no direct page writes, no direct page writes by the store owner | yes |
| poll | polls-admin-writable | a db rule lets store admins' pages write polls/ | no direct page writes by the store owner | no direct page writes by the store owner | yes |
| poll | vote-on-closed | votes on a closed poll are accepted | vote on closed poll | vote on closed poll | yes |
| poll | admin-means-owner | only the owner counts as a store admin (not level admin) | close by store admin | close by store admin | yes |
| poll | options-not-distinct | duplicate options are accepted | create options distinct | create options distinct | yes |
| poll | option-not-integer | a fractional option index is accepted | vote option not an integer | vote option not an integer | yes |
| poll | summary-missing | results leave summary out until one is saved | results summary null | results summary null | yes |
| poll | names-case-sensitive | names are unique only with the same case | setName duplicate ignoring case | setName duplicate ignoring case | yes |
| poll | llm-allowed | the name llm is accepted | setName llm refused | setName llm refused | yes |
| poll | names-untrimmed | names are not trimmed before the length check | setName 32 after trimming, setName empty | setName 32 after trimming, setName empty | yes |
| poll | no-agent | the manifest does not declare agent | agent capability | agent capability | yes |
| poll | wrong-type | the manifest's type is polls | manifest type | manifest type | yes |
| poll | setname-result | setName answers {ok} instead of {name} | setName valid | setName valid, setName 32 after trimming, setName duplicate ignoring case | yes |
| poll | name-33 | names of 33 characters are accepted | setName too long | setName too long | yes |
| poll | create-result | create answers {poll} instead of {id} | create | no direct page writes, no direct page writes by the store owner, create, vote, vote option out of range, vote option not an integer, second vote replaces, counts across people, vote on closed poll, close by creator, close by another guest refused, close by store owner, close by store admin, results, results summary null, saveSummary | yes |
| poll | question-201 | questions of 201 characters are accepted | create question length | create question length | yes |
| poll | options-11 | eleven options are accepted | create option count | create option count | yes |
| poll | option-101 | options of 101 characters are accepted | create option length | create option length | yes |
| poll | vote-result | vote answers {ok} instead of {option} | vote | vote, second vote replaces | yes |
| poll | index-off-by-one | option n (one past the last) is accepted | vote option out of range | vote option out of range | yes |
| poll | last-voter-only | each vote wipes the others | counts across people | counts across people | yes |
| poll | close-not-saved | close answers {closed: true} but the poll stays open | close by creator, close by store owner, close by store admin, vote on closed poll | vote on closed poll, close by creator, close by store owner, close by store admin | yes |
| poll | admin-means-level-admin | only level admin counts as a store admin (not the owner) | close by store owner | close by store owner | yes |
| poll | results-no-options | results leave out options | results | results | yes |
| board | edit-no-author-check | anyone may edit any card | edit by another guest refused | edit by another guest refused | yes |
| board | remove-no-author-check | anyone may remove any card | remove by another guest refused | remove by another guest refused | yes |
| board | suggest-anyone | anyone may store a suggestion on any card | suggest by another guest refused, suggest by store owner refused | suggest by another guest refused, suggest by store owner refused | yes |
| board | suggest-admin-too | store admins may store suggestions too | suggest by store owner refused | suggest by store owner refused | yes |
| board | author-from-args | add takes the author from its arguments, not ctx.visitor | add | add, move by anyone, edit by author, edit by store owner, edit by store admin, remove by author, suggest by author | yes |
| board | move-author-only | only the author (or an admin) may move a card | move by anyone | move by anyone, move to an unknown column | yes |
| board | cards-page-writable | a db rule lets pages write cards/ | no direct page writes | no direct page writes, no direct page writes by the store owner | yes |
| board | admin-means-owner | only the owner counts as a store admin (not level admin) | edit by store admin, remove by store admin | edit by store admin, remove by store admin | yes |
| board | suggestion-replaces-text | a suggestion overwrites the card's text | suggest by author | suggest by author | yes |
| board | edit-takes-authorship | an edit makes the editor the card's author | edit by store owner, edit by store admin | edit by store owner, edit by store admin | yes |
| board | add-any-column | add accepts any column | add columns | add columns | yes |
| board | text-501 | cards of 501 characters are accepted | add text length | add text length | yes |
| board | admin-means-level-admin | only level admin counts as a store admin (not the owner) | edit by store owner, remove by store owner | edit by store owner, remove by store owner | yes |
| board | remove-result | remove answers {removed: true} instead of the id | remove by author, remove by store owner, remove by store admin | remove by author, remove by store owner, remove by store admin | yes |
| qa | queue-by-age | the queue is oldest first, ignoring votes | queue order | queue order | yes |
| qa | queue-ties-newest | ties in votes go newest first | queue order | queue order | yes |
| qa | queue-all-states | the queue holds hidden and answered questions too | queue excludes hidden and answered | answer by store owner, answer by store admin, hide by asker, hide by store owner, hide by store admin, queue excludes hidden and answered | yes |
| qa | upvote-own | people may upvote their own question | upvote own question refused | upvote own question refused | yes |
| qa | upvote-own-wrong-code | upvoting your own question fails permission_denied, not invalid_argument | upvote own question refused | upvote own question refused | yes |
| qa | upvote-twice-adds | a second upvote by the same person counts again | upvote again no change | upvote again no change, upvote again succeeds | yes |
| qa | draft-for-guests | anyone may store a draft | draft by guests refused | draft by guests refused | yes |
| qa | answer-by-from-args | answer takes by from its arguments, not ctx.visitor | answer by store owner, answer by store admin | answer by store owner, answer by store admin | yes |
| qa | questions-page-writable | a db rule lets pages write questions/ | no direct page writes | no direct page writes, no direct page writes by the store owner | yes |
| qa | hide-no-author-check | anyone may hide any question | hide by another guest refused | hide by another guest refused | yes |
| qa | admin-means-owner | only the owner counts as a store admin (not level admin) | answer by store admin, hide by store admin, draft by store admin | answer by store admin, hide by store admin, draft by store admin | yes |
| qa | text-1001 | questions of 1001 characters are accepted | ask text length | ask text length | yes |
| qa | state-new | a new question's state is new, not open | ask | ask, answer by guests refused, hide by another guest refused, draft by store owner, draft by store admin, queue excludes hidden and answered, queue fields | yes |
| qa | upvote-result | upvote answers {count} instead of {votes} | upvote, upvote again succeeds | upvote, upvote again no change, upvote again succeeds | yes |
| qa | upvote-again-conflict | a second upvote fails conflict (the count is unchanged) | upvote again succeeds | upvote again succeeds | yes |
| qa | answer-for-guests | anyone may answer | answer by guests refused | answer by guests refused | yes |
| qa | draft-no-by | the stored draft has no by | draft by store owner, draft by store admin | draft by store owner, draft by store admin | yes |
| qa | admin-means-level-admin | only level admin counts as a store admin (not the owner) | answer by store owner, hide by store owner, draft by store owner | answer by store owner, hide by store owner, draft by store owner, queue excludes hidden and answered | yes |
| qa | queue-name-missing | queue entries carry no asker name | queue fields | queue fields | yes |

## Which variants each subtest caught

### poll

| subtest | variants caught |
| --- | --- |
| agent capability | no-agent |
| manifest type | wrong-type |
| setName valid | setname-result |
| setName 32 after trimming | names-untrimmed, setname-result |
| setName too long | name-33 |
| setName empty | names-untrimmed |
| setName duplicate ignoring case | names-case-sensitive, setname-result |
| setName llm refused | llm-allowed |
| no direct page writes | polls-page-writable, create-result |
| no direct page writes by the store owner | polls-page-writable, polls-admin-writable, create-result |
| create | create-result |
| create question length | question-201 |
| create option count | options-11 |
| create option length | option-101 |
| create options distinct | options-not-distinct |
| vote | create-result, vote-result |
| vote option out of range | create-result, index-off-by-one |
| vote option not an integer | option-not-integer, create-result |
| second vote replaces | second-vote-adds, create-result, vote-result |
| counts across people | create-result, last-voter-only |
| vote on closed poll | vote-on-closed, create-result, close-not-saved |
| close by creator | create-result, close-not-saved |
| close by another guest refused | close-no-creator-check, create-result |
| close by store owner | create-result, close-not-saved, admin-means-level-admin |
| close by store admin | admin-means-owner, create-result, close-not-saved |
| results | create-result, results-no-options |
| results summary null | summary-missing, create-result |
| saveSummary | summary-by-from-args, create-result |

### board

| subtest | variants caught |
| --- | --- |
| agent capability | - |
| manifest type | - |
| setName valid | - |
| setName 32 after trimming | - |
| setName too long | - |
| setName empty | - |
| setName duplicate ignoring case | - |
| setName llm refused | - |
| no direct page writes | cards-page-writable |
| no direct page writes by the store owner | cards-page-writable |
| add | author-from-args |
| add columns | add-any-column |
| add text length | text-501 |
| move by anyone | author-from-args, move-author-only |
| move to an unknown column | move-author-only |
| edit by author | author-from-args |
| edit by another guest refused | edit-no-author-check |
| edit by store owner | author-from-args, edit-takes-authorship, admin-means-level-admin |
| edit by store admin | author-from-args, admin-means-owner, edit-takes-authorship |
| remove by author | author-from-args, remove-result |
| remove by another guest refused | remove-no-author-check |
| remove by store owner | admin-means-level-admin, remove-result |
| remove by store admin | admin-means-owner, remove-result |
| suggest by author | author-from-args, suggestion-replaces-text |
| suggest by another guest refused | suggest-anyone |
| suggest by store owner refused | suggest-anyone, suggest-admin-too |

### qa

| subtest | variants caught |
| --- | --- |
| agent capability | - |
| manifest type | - |
| setName valid | - |
| setName 32 after trimming | - |
| setName too long | - |
| setName empty | - |
| setName duplicate ignoring case | - |
| setName llm refused | - |
| no direct page writes | questions-page-writable |
| no direct page writes by the store owner | questions-page-writable |
| ask | state-new |
| ask text length | text-1001 |
| upvote | upvote-result |
| upvote again no change | upvote-twice-adds, upvote-result |
| upvote again succeeds | upvote-twice-adds, upvote-result, upvote-again-conflict |
| upvote own question refused | upvote-own, upvote-own-wrong-code |
| answer by store owner | queue-all-states, answer-by-from-args, admin-means-level-admin |
| answer by store admin | queue-all-states, answer-by-from-args, admin-means-owner |
| answer by guests refused | state-new, answer-for-guests |
| hide by asker | queue-all-states |
| hide by store owner | queue-all-states, admin-means-level-admin |
| hide by store admin | queue-all-states, admin-means-owner |
| hide by another guest refused | hide-no-author-check, state-new |
| draft by store owner | state-new, draft-no-by, admin-means-level-admin |
| draft by store admin | admin-means-owner, state-new, draft-no-by |
| draft by guests refused | draft-for-guests |
| queue order | queue-by-age, queue-ties-newest |
| queue excludes hidden and answered | queue-all-states, state-new, admin-means-level-admin |
| queue fields | state-new, queue-name-missing |

**Result: every reference subtest passes and every variant is caught**
