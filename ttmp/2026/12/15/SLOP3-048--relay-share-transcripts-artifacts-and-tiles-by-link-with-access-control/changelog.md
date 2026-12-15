# Changelog

## 2026-12-15

- Initial workspace created

## 2026-12-15

Implemented sharing: platform ctx.visitor.email and slop.pageUrl() (58e6f9fa), Relay's actor and access rules (1f693711), the dialog, Shares view, shared view and landing page (aa2fb407), docs (6e2692e7). E2E 37/37, Relay 44/44, exports 24/24, unit 30/30. Relay pushed to slop.f (rev 196).

### Related Files

- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/actor.js — the share actions
- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/js/share.js — the owner's and the viewer's pages
- /home/manuel/code/wesen/slop-worktrees/slop3-046/apps/relay/share/access.js — who may open what

## 2026-12-15

Closed: sharing by link merged with PR #70 (e2061c4f); slop.f runs the platform additions (ctx.visitor.email, slop.pageUrl) and Relay with its actor.
