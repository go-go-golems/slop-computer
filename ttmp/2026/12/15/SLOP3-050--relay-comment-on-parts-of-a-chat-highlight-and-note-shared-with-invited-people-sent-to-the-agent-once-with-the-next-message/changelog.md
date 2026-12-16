# Changelog

## 2026-12-15

- Initial workspace created

## 2026-12-15

Ticket and intern guide: comments anchored by text quote; the owner's in the workspace, invited people's as remarks in Relay's actor; pending comments join the next message's context once and are marked sent; run_js env.comments.

## 2026-12-15

Implemented (2ab43b3d, 9b19a086, 6c86e38a): anchors and the [comments] block in core.js; the actor's share.comment/comments/uncomment/remarks; comments.js (highlights, Comment box, Comments view, the owner's sync); the next message carries pending comments once (marked sent on ChatUserMessageAccepted); run_js env.comments; relay-share forwards. E2E 34/34; regressions 44/24/43/37; node 51/51.

### Related Files

- /home/manuel/code/wesen/slop-worktrees/slop3-050/apps/relay/js/comments.js — the page side of comments
