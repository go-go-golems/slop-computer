# Spec: slop vendor add from a folder or a store

The task the authors were given. Their working instructions also asked for an intern guide: prose, bullets, pseudocode, diagrams, an API reference, a file reference, phases with tests, risks, and open questions with recommendations.

Task: design `slop vendor add` from a local folder or from another store's
published code.

Today `slop vendor add <package>@<version> <names…>` fetches npm packages
and their dependencies from an npm registry, checks each tarball's
integrity, bundles the import names with esbuild into the app's `vendor/`
directory, and maps them in `app.json` (`slop.imports`) for the page and
the actor. Apps cannot share code with each other any other way: an actor
can read another store's files through a binding, but only as text, and
pages can load only their own app's files.

We want two more sources for `slop vendor add`:
- a local folder (a package being developed next to the app, or a kit in
  the repository);
- another store's published code (the files of the app running in another
  store), pinned to a revision.

The motivating case is a small kit with a server half and a page half (for
example a helper that streams a model's answer to the room and a page
helper that shows it) that several apps use.

Constraints:
- Keep slop's trust model: pushing app code needs a platform admin, and an
  app runs only code that its own admin pushed. Another store changing its
  code must not change an app until that app re-vendors and pushes.
- Vendored code is reproducible and reviewable: what was vendored, from
  where, at which revision, with what integrity, is recorded
  (`vendor/vendor.json`).
- Decide who may vendor from a store (what the person running the command
  must be allowed to read), how the command reaches the other store's
  files, and how page and actor import names work for these sources.
- Cover updating and removing such a dependency, errors and their messages,
  the help pages to change, and tests.

Starting points in the code (read them; they are not a design):
- `pkg/npmvendor/` (`registry.go`, `vendor.go`, `build.go`, `appjson.go`),
  the `vendor` command under `cmd/slop/`, and the help pages
  `slop help app-manifest` (`slop.imports`, `vendor/`) and
  `slop help deploying-apps` (the vendor section).
- How the CLI reads a store's files and snapshots (`slop help store-data`,
  the files and snapshot verbs), refs and revisions
  (`slop help deploying-apps`), and bindings (`slop help actors`,
  "Calls between stores").
- `pkg/tscompile` and the esbuild use in `pkg/npmvendor/build.go`.

## Coverage checklist (K1)

1. A local-folder source.
2. Another store's published code as a source, pinned to a revision.
3. The trust model kept: pushing app code needs a platform admin, an app runs only code its own admin pushed, another store's change does not reach the app until it re-vendors and pushes.
4. `vendor/vendor.json` records what was vendored, from where, at which revision, with what integrity.
5. Who may vendor from a store (what the person running the command must be allowed to read).
6. How the command reaches the other store's files.
7. How page and actor import names work for these sources.
8. Updating such a dependency.
9. Removing such a dependency.
10. Errors and their messages.
11. The help pages to change.
12. Tests.
