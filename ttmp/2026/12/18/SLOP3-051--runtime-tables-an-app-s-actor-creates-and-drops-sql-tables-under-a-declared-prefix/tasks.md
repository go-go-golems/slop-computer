# Tasks

## TODO
- [ ] Phase 1: slop.tables {prefix,max} in app.json (pkg/apps/manifest.go) with validation and tests <!-- t:cgd8 -->
- [ ] Phase 1: CallerActor DDL on prefix names in the authorizer (pkg/store/sqlpolicy.go) <!-- t:1i97 -->
- [ ] Phase 1: commit-time checkRuntimeSchema (rename escape, max) beside checkAppForeignKeys <!-- t:crzg -->
- [ ] Phase 1: ban the prefix in migrations during activate (pkg/actor/manager.go), not in Restore <!-- t:iple -->
- [ ] Phase 1: tests in pkg/store and pkg/actor (list in the design doc) <!-- t:7qbm -->
- [ ] Phase 1: docs: store-data, actors, app-manifest, building-apps <!-- t:twdf -->
- [ ] Phase 2: use('tables') convenience module (create/addColumn/drop/list/describe/swap) <!-- t:xvfd -->
- [ ] Decide: prefix change between versions; long DDL vs the 5 s turn limit; sql schema marking <!-- t:lvq6 -->
