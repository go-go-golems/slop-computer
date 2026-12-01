// A separate module so that `go test ./...` at the repository root skips the
// hidden suite: its files are package host and only compile when run-hidden.sh
// copies them into pkg/host. The frozen files (FROZEN.md) are unchanged.
module slop-hidden-suite

go 1.26
