# Agent image test

A minimal page-only slop app exercising both agent image paths against the server's configured model: upload an image with a message, or ask the agent to call `see_test_image`. The tool returns a red-circle / blue-square canvas using `agent.imageResult`.

From the slop-computer repository root, build the runtime and binary, then run an isolated local Pi-backed server:

```sh
make runtime && make build
./slop serve --local --llm pi --data /tmp/slop-agent-images --admin-email jig@example.test
```

In another terminal:

```sh
export XDG_CONFIG_HOME=/tmp/slop-agent-images-config
./slop auth login --local jig@example.test --server http://slop.localhost:18300
./slop store new agent-images
./slop push apps/examples/agent-images --store agent-images
./slop app status agent-images
./slop mount set apps.localhost:18300 /agent-images agent-images
./slop policy set agent-images sample @admin on
```

Open <http://apps.localhost:18300/agent-images> and sign in as `jig@example.test`. Change the port in both commands and URL if needed. Pi's agent directory must contain usable credentials and a vision-capable tier; see `slop help llm-backend-pi`. Model calls spend tokens. `agent` uses the `sample` policy cell. Sessions and image-bearing turns persist in the server data directory.

For a deterministic offline transport-only smoke test, use `--llm fake`; its scripted engine does not inspect images and cannot prove vision functionality. Re-run `slop push` after changing the app. `slop push` replaces the store tree, so use a dedicated store.
