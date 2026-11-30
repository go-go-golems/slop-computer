# 02-authz-probes

Probe tests that were overlaid into `pkg/host` during the SLOP3-028 audit
(`go test -overlay overlay.json ./pkg/host`, with the overlay mapping
scratchpad copies of these files into the package). They are kept as
`.go.txt` so that `go test ./...` does not try to build them here, where
they are not part of `pkg/host` and do not compile. To rerun one, copy it
into `pkg/host/` without the `.txt` suffix.
