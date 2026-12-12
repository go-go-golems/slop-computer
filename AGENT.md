# Agent Guidelines for go-go-golems go projects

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

<runningProcessesGuidelines>
- When testing TUIs, use tmux and capture-pane to interact with the UI.
- When using tmux, try to batch as many commands as possible when using send-keys.
- When running long-running processes (servers, etc...), use devctl.
- Kill a process using port $PORT: `lsof-who -p $PORT -k`
</runningProcessesGuidelines>

<goGuidelines>
- When implementing go interfaces, use the var _ Interface = &Foo{} to make sure the interface is always implemented correctly.
- Always use a context argument when appropriate.
- Use glazed command framework for command-line applications.
- Use the "defaults" package name, instead of "default" package name, as it's reserved in go.
- Use github.com/pkg/errors for wrapping errors.
- When starting goroutines, use errgroup.

- Only use the toplevel go.mod, don't create new ones.
- When using go:embed, import embed as `_ "embed"`
- When using build tagged features, make sure the software compiles without the tag as well
</goGuidelines>

<webGuidelines>
- Use pnpm, react and rtk-query. Use typescript.
- Store css, html and js in different files in a static directory.
- Use go:embed to serve static files.
- Always serve static files under /static/ URL paths, never directly under functional paths like /admin/
</webGuidelines>

<debuggingGuidelines>
If me or you the LLM agent seem to go down too deep in a debugging/fixing rabbit hole in our conversations, remind me to take a breath and think about the bigger picture instead of hacking away. Say: "I think I'm stuck, let's TOUCH GRASS".  IMPORTANT: Don't try to fix errors by yourself more than twice in a row. Then STOP. Don't do anything else.

</debuggingGuidelines>

<generalGuidelines>
Don't add backwards compatibility layers or adapters unless explicitly asked. If you think there is a need for a backwards compatibility or adapting to an existing interface, STOP AND ASK ME IF THAT IS NECESSARY. Usually, I don't need backwards compatibility.

If it looks like your edits aren't applied, stop immediately and say "STOPPING BECAUSE EDITING ISN'T WORKING".
</generalGuidelines>
