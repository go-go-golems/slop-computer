# Tasks

## TODO
- [x] Design doc: page format, slop.docs, app.verbs carries pages, help word, app.docs, checks, Tap migration; uploaded to reMarkable <!-- t:qjwl -->
- [ ] pkg/apphelp: strict page parser (Glazed front matter), Load (duplicates, problems), Check (limits), Search, About <!-- t:y8wb -->
- [ ] Manifest: slop.docs globs (1-16, relative, .md) validated in apps.Parse <!-- t:ayvz -->
- [ ] Server: app.verbs carries pages (docFiles, limits, pages without verbs); app.docs (list, slug, search, topic); MCP instructions <!-- t:c01j -->
- [ ] CLI sources: Source.Docs, cache format 2 (old entries refetched), FolderSource reads pages, pinned digest covers pages <!-- t:89pi -->
- [ ] CLI help word: help, help <slug> (raw piped, glamour at a terminal), --search pages and verbs, --topic, help <verb words>; --help links; reserved help verb; no-verbs apps <!-- t:4bjs -->
- [ ] Push check: Client.Push refuses pages that do not load before anything is sent <!-- t:oo4d -->
- [ ] Example: apps/pinboard/docs (three pages) and slop.docs in its app.json, commands checked on a local server <!-- t:lr72 -->
- [ ] Help pages: new app-help-pages topic; using-app-verbs, app-manifest, app-verbs tutorial, playbook step 9, pinboard <!-- t:ym6j -->
- [ ] Tests: apphelp, manifest, appverbs help/cache/folder, client push check, host app.verbs/app.docs; lint <!-- t:ztsm -->
- [ ] E2E on a local slop serve (scratch port) with scripts in the ticket; baseline comparison <!-- t:y3me -->
- [ ] PR on task/slop3-054-app-help; design doc as built and re-upload if it changed <!-- t:2rq9 -->
