.PHONY: lint fmt-check test test-ci build run-local runtime runtime-test admin conformance blocks blocks-push pinup pinup-push deploy-apps bench sandbox sandbox-test desktop-bin desktop desktop-test desktop-smoke desktop-api

SLOP ?= slop

lint:
	GOWORK=off golangci-lint run -v

fmt-check:
	GOWORK=off golangci-lint fmt --diff

# SQLite with FTS5 (go-sqlite3's sqlite_fts5 tag): apps may declare fts5
# tables. Every build and test passes it; TestSQLiteHasFTS5 fails without it.
TAGS := sqlite_fts5

test:
	GOWORK=off go test -tags $(TAGS) ./...

# CI's tests: the same, with web/runtime's TypeScript installed so that
# TestAppTypes checks the fixture app with tsc (SLOP3-024). npm installs
# what package.json pins and writes no lockfile (a package-lock.json would
# change web/runtime's source stamp).
test-ci:
	npm install --prefix web/runtime --no-save --no-package-lock --no-audit --no-fund
	GOWORK=off go test -tags $(TAGS) ./... -count=1

# The slop binary (server and CLI). SQLite needs cgo.
build:
	GOWORK=off CGO_ENABLED=1 go build -tags $(TAGS) -o slop ./cmd/slop

# A development server on *.localhost:18300 with the sign-in form instead of
# OIDC: slop.localhost (main), apps.localhost (live), site.localhost (static).
run-local:
	GOWORK=off go run -tags $(TAGS) ./cmd/slop serve --local

# Committed build outputs. The server embeds them, so `go build` needs no
# node; each output's first line stamps the hash of its sources, and
# TestBuildOutputsFresh (pkg/host) fails when a source changed without a
# rebuild.
#
# The page runtime (window.claude): web/runtime → pkg/doors/pages/assets/claude.js.
runtime:
	cd web/runtime && pnpm install --frozen-lockfile && pnpm check && pnpm build

runtime-test:
	cd web/runtime && pnpm test

# The back office: web/admin → pkg/doors/office/admin/{app.js,styles.css} (built
# in, at /admin) and apps/backoffice/{app.js,styles.css} (the same UI as an
# app, at /office).
admin:
	cd web/admin && npm ci --no-audit --no-fund && node build.mjs && node build.mjs --app ../../apps/backoffice

# The bench (SLOP3-022): web/bench (Sitebench) → apps/bench/{app.js,
# index.html,sandbox.js}, beside its app.json and actor.js.
bench:
	cd web/bench && npm ci --no-audit --no-fund && node build.mjs

# The desktop JS API (SLOP-015): web/desktop-api (the builder, the engine
# and the testing kit) → pkg/desktopapi/assets/desktop-api.js, which
# `slop desktop plan` runs in goja. Slop Desktop bundles the sources itself.
desktop-api:
	cd web/desktop-api && npm ci --no-audit --no-fund && npx tsc -p tsconfig.json && node build.mjs && node --test "test/*.test.ts"

# slop's eval sandbox (SLOP3-027 G3b): web/sandbox (QuickJS in a worker, and
# the page's side) → apps/grove/sandbox/{worker.js,host.js}.
sandbox:
	cd web/sandbox && npm ci --no-audit --no-fund && node build.mjs

sandbox-test:
	cd web/sandbox && npm test

# The runtime conformance page on a running --local server, with the app
# pushed and mounted (see web/runtime/conformance/run.mjs); needs playwright
# on NODE_PATH.
conformance:
	node web/runtime/conformance/run.mjs $${CONFORMANCE_URL:-http://apps.localhost:18300/conformance}

# Claude Blocks and Pinup (apps/upstream), unmodified Claude artifacts, as
# app folders; the -push targets store them on the server you are logged in
# to (SLOP_SERVER).
blocks:
	apps/upstream/blocks/build.sh

blocks-push: blocks
	$(SLOP) push apps/upstream/blocks/dist --store blocks -m "Claude Blocks $$(git rev-parse --short HEAD)"

pinup:
	cd apps/upstream/pinup/vendor && npm ci --no-audit --no-fund
	apps/upstream/pinup/build-app.sh

pinup-push: pinup
	$(SLOP) push apps/upstream/pinup/dist/app --store pinup -m "Pinup $$(git rev-parse --short HEAD)"

# Every app that ships with slop, Blocks and Pinup, and the examples, with
# their mounts, on the server you are logged in to (scripts/deploy-apps.sh).
deploy-apps: pinup
	scripts/deploy-apps.sh .

# Slop Desktop (SLOP-014): desktop/ is an Electron app that supervises the
# slop binary. desktop-bin builds slop for each macOS architecture (cgo:
# clang targets x86_64 with -arch) into desktop/resources/bin/<arch>/;
# desktop packages the app (unsigned without a Developer ID). See
# slop help desktop-app.
DESKTOP_LDFLAGS := -s -w
desktop-bin:
	mkdir -p desktop/resources/bin/arm64 desktop/resources/bin/x64
	GOWORK=off CGO_ENABLED=1 GOOS=darwin GOARCH=arm64 go build -trimpath -tags $(TAGS) -ldflags "$(DESKTOP_LDFLAGS)" -o desktop/resources/bin/arm64/slop ./cmd/slop
	GOWORK=off CGO_ENABLED=1 GOOS=darwin GOARCH=amd64 CC="clang -arch x86_64" go build -trimpath -tags $(TAGS) -ldflags "$(DESKTOP_LDFLAGS)" -o desktop/resources/bin/x64/slop ./cmd/slop

.PHONY: desktop-prepare desktop-widgets desktop-widget-test
desktop-prepare: desktop-bin
	cd desktop && npm ci --no-audit --no-fund && node node_modules/electron/install.js && node build.mjs

desktop: desktop-prepare
	cd desktop && npx electron-builder --config electron-builder.yml --mac --arm64 --x64

desktop-widgets: desktop-prepare
	cd desktop && bash widgets/package.sh

desktop-widget-test:
	cd desktop && bash widgets/test.sh

desktop-test: build
	cd desktop && npm ci --no-audit --no-fund && npx tsc -p tsconfig.json && node --test "src/**/*.test.ts"

desktop-smoke: build
	cd desktop && node node_modules/electron/install.js && npm run smoke
