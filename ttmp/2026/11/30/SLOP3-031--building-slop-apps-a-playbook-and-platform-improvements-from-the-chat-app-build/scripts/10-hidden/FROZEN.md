# Frozen hidden suite (SLOP3-032)

Frozen 2026-12-01, before any agent finished a turn and before any implementation was read. Scores are reported on these files; a later fix is a sensitivity variant reported next to them, never instead (playbook §5).

```
027972db35a02b79edc9988b9b4b78dbdbe9344aa1f1bfcc89093328d342affe  eval_common_test.go
5865cbea372755f26e7f651f72d7fec2c2b433318087ef8002d860d96f65d8d3  poll_eval_test.go
2aeb8f09e85dd29097493f4edf72f748e6ca58b0dc3b7ad58a7ddcaefa0e3a7a  board_eval_test.go
49f1272693bcbaa5101b683a367fb48e1cf3926dfadf65059ab3f5cc93c13c96  qa_eval_test.go
deb604ffa4464b51cb134bcbc225729252d696ee0383d3223d2d4dbf3abeb076  run-hidden.sh
```

## Subtests that rest on a reading of an ambiguous brief sentence

Reported as a separate column (README.md "Ambiguities"): a failure here is not counted as a wrong implementation without reading the code.

- poll: vote option not an integer (1.5 → invalid_argument)
- poll: results summary null (key present and null)
- board: move to an unknown column (add's column rule applied to move)
- board: suggest by store owner refused (literal 'only the card's author')
- qa: upvote again succeeds (second upvote succeeds rather than errors)
