---
Title: "The slop CLI: how commands, arguments, output and errors work"
Slug: "cli-reference-guide"
Short: "The rules every slop command follows: verbs as commands, positional arguments and flags, --json, output formats, eval, verb, call, the local commands, exit status."
Topics:
- cli
- reference
- verbs
Commands:
- verbs
- verb
- eval
- call
- auth
- serve
- dev
- push
- pull
- vendor
- "on"
- help
Flags:
- server
- output
- json
- read-only
- args
- ts
IsTopLevel: false
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
This page is the grammar of the `slop` command line: how a server verb turns
into a command, how arguments are given, what is printed, and what a failure
looks like. Once you know these rules, any verb's `--help` is enough to use
it. Per-verb details (each flag, each type) stay in
`slop <group> <verb> --help` and `slop verbs tools`; this page does not
repeat them.

## Verbs become commands

The server has one table of **verbs**, the operations of the platform, named
`group.name` (`store.new`, `docs.get`, `grant.set`). The same table serves
the HTTP API (`POST /api/v1/<verb>`), server-side `eval` programs, and this
CLI. The CLI is generated from the copy of the table built into the binary:

- A verb `group.name` is the command `slop <group> <name>`:
  `docs.get` is `slop docs get`.
- A verb without a dot is a top-level command: `whoami` is `slop whoami`.
- `slop <group> --help` lists a group's verbs; `slop verbs` lists them all.

Each verb has an **effect**, shown by `slop verbs`:

| Effect | Meaning | Token scope needed |
| --- | --- | --- |
| `read` | Changes nothing | `read` |
| `write` | Changes data | `write` |
| `govern` | Changes who may do what (roles, policy, LLM access, secrets); an app asking for it needs the person's confirmation | `write`, and usually the admin role |
| `stream` | The answer arrives in parts, then whole (`sample run`) | as its scope |

Admin-only verbs also need the admin role and a token with the `admin`
scope: `people.*`, `policy.*`, `llm.ls/set/rm/reset`, `secret.*`,
`sql.query`, `sql.exec`, `app.follow`, `app.trust`, `app.untrust`,
`mount.set`, `mount.routes`, `mount.rm`, `mount.undo`, `store.type`, `log.system`, `guest.sweep`,
`sub.grant/ls/revoke`. Their doc line usually says "(admins)".

## Arguments: positional, flags, and --json

A verb's arguments have names and types (`string`, `int`, `bool`, `json`).
The usage line in `--help` shows which are positional:

```text
slop grant set <store> <subject> <level> [flags]
slop docs set <store> [path] [flags]
slop explain can <store> [level] [flags]
```

- `<name>`: required, positional, in that order.
- `[name]`: optional positional.
- Every argument, positional or not, is **also a flag** of the same name:
  `slop docs get notes tasks/t1` equals
  `slop docs get --store notes --path tasks/t1`. A positional given as a
  flag leaves its place to the next word: `slop preview url dash --at main
  https://apps.example` puts the origin in `parent`, the third positional.
- Some required arguments are flags only. They are listed in the verb's
  schema (`slop verbs tools files.commit` → `required: [store, base, changes]`)
  and, when missing, the server answers
  `invalid_argument: files.commit needs base`.
- More positional words than the usage line allows is a CLI error, with
  the usage line: `accepts at most 2 arg(s), received 3` and
  `usage: slop docs get <store> <path> [flags] (slop docs get --help)`.
- Every `ls` also answers to `list` (`slop store list`).

**Types.** Flags are text on the command line and are converted by type:

| Type | Give it as | Notes |
| --- | --- | --- |
| `string` | `--path tasks/t1` | |
| `int` | `--limit 10` | Text that is not a number is sent as text, and the server decides |
| `bool` | `--desc`, `--desc=false` | A bare flag means true. To give a value, join it with `=` (`--desc=false`); `--desc false` makes `false` a positional word. `true`, `1`, `yes`, `on` mean true |
| `json` | `--data '{"title":"x"}'`, `--where '[["n",">",4]]'` | Parsed as JSON; if it does not parse, it is sent as a string. A list argument also accepts `a,b,c` |

**`--json` gives all arguments at once**, as one JSON object. It is the
safest form for an agent, since nothing depends on shell word splitting or
flag types:

```bash
slop docs query notes tasks --json '{"orderBy":"n","desc":true,"limit":1}'
slop docs set --json '{"store":"notes","path":"tasks/t3","data":{"title":"a"}}'
```

When the same argument is given twice, the later source wins, in this
order: `--json`, then positional words, then named flags. So
`slop docs get notes tasks/t1 --json '{"path":"tasks/t2"}'` reads `tasks/t1`.

Flags without a description in `--help` are still the verb's arguments;
`slop verbs tools <verb>` gives their JSON Schema, including enums and
required fields.

## Output

The result goes to stdout; choose the format with `-o` / `--output`:

| `-o` | Prints |
| --- | --- |
| `yaml` (default) | The result as YAML. Some keys are quoted (`"n": 1`) because YAML would read them as booleans. |
| `json` | The result as indented JSON; numbers keep every digit. Use it to parse. |
| `table` | A list of objects as columns (headers upper-cased, columns sorted, cells cut at 60 characters). Anything else prints as YAML. |

An unknown `-o` value is refused before the verb runs: `invalid_argument: -o "csv": the formats are yaml, json and table`.

Messages that are not the result go to stderr: device-login prompts,
`eval` console output, the parts of a `stream` verb as they arrive, and the
`ref move` note `main: 1 → 2`. So `slop … -o json | jq` always sees clean
JSON.

## Exit status and errors

| Exit | When |
| --- | --- |
| `0` | The verb succeeded. A verb whose answer is "no" is still a success: `slop explain can` exits 0 with `ok: false`. |
| `1` | Anything failed: a server error, a CLI usage error, a network error. |

The error is one block on stderr, prefixed `error:`:

```text
error: <code>: <message>
  <trace line>
  <trace line>
```

- **code** is stable (`invalid_argument`, `unauthenticated`,
  `permission_denied`, `not_found`, `conflict`, `missing_blobs`,
  `quota_exceeded`, `rate_limited`, `resource_exhausted`, `unavailable`,
  `upstream_error`, `eval_error`, `internal`, …). Branch on it, not on the
  message.
- **message** says what happened. Some messages repeat the code
  (`conflict: conflict: tasks/t1 is at version 2, not 1`).
- **trace** lines, on access errors, are the facts that decided: your
  audience, the grants that matched, what the operation needs. See
  `slop help access-control`.

Over HTTP the same error is `{"error": {"code", "message", "trace",
"extra"}}` with a status from the code (400 `invalid_argument`, 401
`unauthenticated`, 403 `permission_denied`, 404 `not_found`, 409 `conflict` and
`missing_blobs`, 429 `quota_exceeded`/`rate_limited`/`resource_exhausted`,
503 `unavailable`, 500 otherwise). A 429 that says when to come back has a
`Retry-After` header and `extra.retry_after` (seconds). `extra` carries details some verbs add, such as where a ref is
now after a `conflict`; the CLI prints only code, message and trace, so call
the verb from `slop eval` when you need `extra`.

Errors that come from the CLI itself have no code: `unknown flag: --params`,
`accepts at most 2 arg(s)`, `--json: invalid character …`, `unknown command
"stor" for "slop"` (with "Did you mean" suggestions, and a hint about app
aliases), or a network error such as
`Post "http://…/api/v1/whoami": dial tcp …: connection refused`.

## slop verb: any verb by name

The binary's verb table can be older than the server's. `slop verb <name>`
calls any verb by its full name, with all its arguments as `--json`:

```bash
slop verb docs.get --json '{"store":"notes","path":"tasks/t1"}'
slop verb no.such            # error: not_found: no verb "no.such"
```

Use it for verbs the CLI does not list, or when you already have the
arguments as a JSON object. The output and errors are as for any verb.

## slop verbs and slop verbs tools

`slop verbs` lists every verb this CLI knows: name, effect, whether it is
typed, and one line of doc. `slop verbs tools [verb…]` prints verbs as tool
descriptions: a name (`docs_get`), the full doc, and JSON Schemas for input
(with `required`) and output. It is the most exact reference of a verb's
arguments and result, and what an agent framework can load as tools.

```bash
slop verbs tools docs.query -o json
```

## slop eval: a program on the server

`slop eval` runs a JavaScript (or TypeScript) program **on the server**, with
every verb in scope as `slop.<group>.<verb>(args)`. Each call is a normal
verb call, as you, with all the usual checks; a program is a way to do many
calls in one round trip and compute over the results.

```bash
slop eval -e 'return slop.store.ls().map(s => s.id)'
slop eval -f report.js --args '{"store":"notes"}'
echo 'return 7' | slop eval -f -
```

The rules:

- The program is the **body of a function**: end it with `return value`.
  Without `return` the result is `null`.
- Each verb takes **one object** of named arguments, the same names as the
  command's flags: `slop.docs.get({store: "notes", path: "tasks/t1"})`.
  A verb without a dot is `slop.<name>`: `slop.whoami()`.
- Calls are **synchronous**; there is no `await` (top-level `await` is a
  syntax error).
- `args` is the value of `--args` (any JSON).
- `console.log` and friends print to stderr (at most 1000 lines); `warn` and
  `error` lines are prefixed.
- A failed verb throws an `Error` with `.code`, `.message`, and `.trace` or
  `.extra` when the verb gave them. Uncaught, it ends the program with that
  code; any other uncaught exception is `eval_error`.
- `--read-only` makes every verb that may write throw
  `permission_denied: docs.set may write, and this program is read-only`.
  That includes `app.verb`: an app's verbs may write, so a read-only
  program cannot run them.
- A `.ts` file, or `--ts`, is TypeScript (types are stripped).
- A program has 60 seconds; then it fails with `unavailable: eval timed out`.
  The limits below are the defaults; a server can change them.

The program runs in a **worker process** of its own on the server, not in
the server: it has no files, no network and no credentials, only the verbs,
and each verb call goes back to the server and is checked as you, exactly
as from the CLI. A program that runs out of its limits loses only its own
run; verbs it already called have taken effect (nothing is rolled back).

| Limit | Default | When it is passed |
| --- | --- | --- |
| Time | 60 s | `unavailable: eval timed out`, also for code stuck inside one builtin (a regular expression that backtracks) |
| Memory | 256 MiB | `resource_exhausted: eval exceeded its memory limit (256 MiB)` |
| Verb calls | 1000 per program | the call throws `quota_exceeded: an eval makes at most 1000 verb calls`; a call refused for its arguments (not JSON, or over 16 MiB) is not sent and does not count |
| Program size | 256 KiB | `invalid_argument: a program is at most 256 KiB` |
| Result, one verb's answer | 16 MiB each | `invalid_argument: eval produced a value larger than 16 MiB`; a verb whose answer is larger throws `invalid_argument` in the program |
| Logs | 1000 lines, 1 MiB | later lines are dropped |
| At once | 2 per credential, 6 per person | `rate_limited: eval is busy for this credential (2 at once); retry in 2 s` |
| Started | 120 per credential per minute | `rate_limited: this credential started 120 evals in the last minute, …; retry in N s` |
| Busy server | every worker busy for 2 s | `rate_limited: every eval worker is busy; retry in 2 s` |

A `rate_limited` answer says when to retry (`extra.retry_after`, and
`Retry-After` over HTTP); wait that long and send the same program again.
For `resource_exhausted`, make the program hold less at once (process a
store's documents in pages, not all in one array).

```bash
$ slop eval -e 'try { slop.docs.get({store:"notes", path:"nope"}) } catch (e) { return {code: e.code, message: e.message} }'
code: not_found
message: no document nope
```

`eval` itself only needs the `read` scope; each verb it calls checks its own.
MCP clients see the `eval` tool as one that may write. A server can keep
`eval` to its admins (`eval.access: admins`, `slop help
server-configuration`); then everyone else gets `permission_denied: eval is
for admins on this server`.

## slop call: an actor action

`slop call <store> <action> [json]` calls an action of the store's actor
(the verb `actor.call`), with the action's arguments as one JSON value,
given as the third word or as `--json`:

```bash
$ slop call myjournal draft '{"title":"Hello","body":"first post"}'
id: p_mwvckc6p5x3z
$ slop call myjournal draft '{}'
error: invalid_argument: a draft needs a title
$ slop call myjournal nosuch
error: not_found: myjournal has no action "nosuch"
```

The action decides what level it needs (its `requires`); a too-low level
answers `permission_denied: draft needs interact; you have view`. The same
call is `slop actor call <store> <action> --args '{…}'`: there, as for every
other verb, `--json` holds the verb's own arguments (`store`, `action`,
`args`, `as`), so `slop actor call t1 add --json '{"name":"x"}'` is refused
with a pointer to `--args`. An app's own command-line verbs (`slop on`) are
usually friendlier than raw actions. `slop app verbs <store>` says whether
the app ships any and, when it does not, lists the actor's actions.

## Commands that are not verbs

Some commands work with files on your machine or run locally; they still
call verbs underneath and follow the same output and error rules.

| Command | What it does | Read |
| --- | --- | --- |
| `slop serve` | Runs a server (`--local` sign-in form, `--llm fake`, `--data`, `--listen`, `--config slop.yaml`, `--pidfile` for the server's own PID once it listens) | `server-configuration` |
| `slop auth login / pair / status / logout / desktop` | Device login (`--local <email>` approves it through a local server's sign-in), exchanging a pairing code, stored logins, revoke; `desktop` is Slop Desktop's login, approved with the launch secret in `$SLOP_DESKTOP_SECRET` (the app runs it) | `agent-quickstart`, `access-control`, `desktop-app` |
| `slop push <dir>` | Replace a store's tree with a folder and snapshot it onto a ref (default `main`); only missing bytes are sent | `store-data`, `deploying-apps` |
| `slop pull <store> <dir>` | Write a store's tree (default `--at main`) into a folder | `store-data` |
| `slop dev <dir>` | Push a folder to an app's `draft` on every change and run it in your dev instance | `deploying-apps` |
| `slop vendor add/rm` | Add npm packages to an app as pinned, checked files | `deploying-apps` |
| `slop on <store> …` | Run the command-line verbs of the app a store runs (`--add-aliases` adds the app's alias) | `using-app-verbs` |
| `slop remote add/ls/rm/default` | Names for servers: `--server` and `$SLOP_SERVER` take them | `cli-configuration` |
| `slop config show/paths` | The configuration for this directory (your file, `.slop.yml`, `.slop.local.yml`), each value with its file | `cli-configuration` |
| `slop alias add/ls/update/rm` | Aliases that run an app's verbs on one server: follow, pinned (installed from a store) or folder | `cli-configuration`, `using-app-verbs` |
| `slop import docs/table/files/folder` | Load CSV, JSONL, JSON or an exported folder | `store-data` |
| `slop store export <id> --folder <dir>` | Write a store as a folder | `store-data` |
| `slop files cat <store> <path>` | Write a file's raw bytes to stdout | `store-data` |
| `slop ref move <store> <ref> <n>` | Move a ref; reads `--ifAt` for you when you leave it out | `store-data` |
| `slop help [slug]` | These pages: `slop help --all`, `--topics`, `--tutorials`, `--command <cmd>` | |

An app can also give itself an **alias**, a top-level command such as
`slop pb <board> …`. On a machine that has not seen the alias, the CLI asks
the server which app the store after it runs, and learns the alias then.

## Global flags and environment

| Flag / variable | Effect |
| --- | --- |
| `--server <origin>` | The server for this command |
| `-o, --output yaml\|json\|table` | Output format |
| `--long-help` | With `--help`, every flag including hidden ones |
| `$SLOP_SERVER` | The server, when `--server` is not given |
| `$SLOP_CREDENTIALS` | The credentials file (default `slop/credentials.json` in the configuration directory: `$XDG_CONFIG_HOME` or `~/.config` on Linux, `~/Library/Application Support` on macOS) |
| `$SLOP_TOKEN` | A token secret that replaces the stored one |
| `$SLOP_TOKEN_FILE` | A file holding a token secret, read when `$SLOP_TOKEN` is unset (a path in the environment instead of the secret); a file that cannot be read is an error |
| `$XDG_CONFIG_HOME` | The CLI's config directory: the default credentials file and the cache of app verbs and aliases (`slop/verbs/`) |

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `accepts at most N arg(s), received M` | More positional words than the usage line has, or a bool flag given its value with a space (`--desc false`) | Join it with `=` (`--desc=false`); check the usage line |
| `invalid_argument: <verb> needs <arg>` | A required argument is missing; it may be a flag, not positional | `slop verbs tools <verb>` shows `required` |
| `unknown flag: --x` | Not an argument of this verb | `slop <group> <verb> --help` |
| `--json: invalid character …` | The `--json` value is not a JSON object | Quote it in single quotes; check the JSON |
| `eval` prints `null` | The program has no `return` | End the program with `return …` |
| `eval_error: SyntaxError … Unexpected …` with `await` | Calls in `eval` are synchronous | Drop `await` |
| `-o table` prints YAML | The result is not a list of objects | Use `-o json` |
| The command is missing from `slop --help` | It is newer than the CLI, or an app verb | `slop verb <name> --json …`; `slop on <store> --help` |
| `unknown command "x" for "slop"` | Not a command, and no store after it to resolve an app alias through | `slop x <store> …`, or `slop on <store> …` |

## See Also

- `slop help agent-quickstart` — logging in and a first session
- `slop help store-data` — the data verbs in use
- `slop help access-control` — reading access traces
- `slop help using-app-verbs` — `slop on` and aliases
- `slop help troubleshooting` — errors by symptom
