// Runs: slop tap <store> run start|end|ls. A run groups the events of one boot or one
// work session; events pushed without --run join the open one.

function start(id, title) { return require("slop").board().call("runStart", { id, title }); }
__verb__("start", {
  parents: ["run"],
  short: "Open a run (and close the open one): events without --run join it",
  fields: { id: { argument: true, help: "The run, like boot-17 (default: run-<time>)", default: "" }, title: { help: "What this run is" } },
});

function end(id) { return require("slop").board().call("runEnd", { id }); }
__verb__("end", { parents: ["run"], short: "Close a run (default: the open one)", fields: { id: { argument: true, help: "The run", default: "" } } });

function ls() { return require("slop").board().call("runs", {}); }
__verb__("ls", { parents: ["run"], short: "Runs with their event counts" });
