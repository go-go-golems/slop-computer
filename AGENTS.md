# Agent instructions for slop-computer

## Build Commands

- Always pass `-tags sqlite_fts5` (SQLite with FTS5; `make test` and `make build` do). Without it `TestSQLiteHasFTS5` fails.
- Run a binary in ./cmd/slop: `go run -tags sqlite_fts5 ./cmd/slop` . Use this instead of build + ./slop.
- Build: `go build -tags sqlite_fts5 ./...`
- Test: `go test -tags sqlite_fts5 ./...`
- Run single test: `go test -tags sqlite_fts5 ./pkg/path/to/package -run TestName`
- Generate: `go generate ./...`
- Lint: `golangci-lint run -v` or `make lint`
- Format: `go fmt ./...`
- Desktop app (`desktop/`): `make desktop-test`, `make desktop-smoke`; `make desktop` packages it

## Project Structure

- `cmd/`: CLI commands and entry points
- `pkg/`: Library code organized by domain
- `apps/`: apps pushed as stores (`apps/examples/`, `apps/upstream/` for unmodified Claude artifacts)
- `web/`: frontend sources whose build output is committed and embedded (`make runtime`, `make admin`)
- `desktop/`: Slop Desktop, an Electron app that supervises `slop serve` (not embedded; `desktop/README.md`). Check a change with `make desktop-test` (type check, unit tests; needs `make build`) and `make desktop-smoke` (drives the real app)
- `doc/`: Documentation (the v3 design is `doc/design/slop-v3.md`)
- `pkg/doc/`: the `slop help` pages (`go run -tags sqlite_fts5 ./cmd/slop help <slug>`). Building or changing an app under `apps/`: read `slop help building-an-app-playbook` first; it says which other pages to read for each step
- `scripts/`: deployment scripts
- `ttmp/YYYY-MM-DD/`: this is where all temporary documentation as well as debugging logs and other reports go
