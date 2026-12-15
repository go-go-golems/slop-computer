# Changelog

## 2026-12-15

- Initial workspace created

## 2026-12-15

Ticket and intern guide: relay-share opens Relay's shares from its own store; relay trusts one designated viewer store, takes the visitor's id from cause and audience/email from the viewer. Platform behaviour probed on the test server.

## 2026-12-15

Implemented and published: relay actor trusts a designated viewer (fbeea17d), relay-share and the viewer-code split (72ffa523), docs.js for Export in relay-share (9981039b), dialog/README/guide (9b6cecc2). E2E 43/43; SLOP3-048 37/37, Relay 44/44, exports 24/24, unit 38/38. On slop.f: relay-share mounted at /relay-share, relay has no guest grant; a guest opened a share there. Finding: --assets serves uploads to pages only on prefix bindings.

## 2026-12-15

Closed: relay-share merged with PR #70 (e2061c4f) and live on slop.f at /relay-share; relay has no guest grant.
