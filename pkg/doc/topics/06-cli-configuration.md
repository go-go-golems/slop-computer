---
Title: "Configuring the CLI: remotes, .slop.yml and aliases"
Slug: "cli-configuration"
Short: "Name your slop servers (remotes), set a default per directory with .slop.yml and .slop.local.yml, and add aliases that run an app's verbs on one server."
Topics:
- cli
- config
- app-verbs
Commands:
- remote
- config
- alias
- "on"
- auth
Flags:
- server
- add-aliases
IsTopLevel: true
IsTemplate: false
ShowPerDefault: true
SectionType: GeneralTopic
---
The CLI can work with several slop servers. Each server gets a short name, a
**remote** (`yolo` for `https://slop.yolo.scapegoat.dev`), and the files in
the directory you work in can say which one is the default there. **Aliases**
are commands such as `slop pb <store> …` that run an app's command-line verbs,
each bound to one server. This page covers the files, the order in which they
apply, and the commands that edit them.

Logins do not move: `slop auth login` stores one token per server URL in
`credentials.json` in your configuration directory (`~/.config/slop/` on
Linux, or under `$XDG_CONFIG_HOME`; `~/Library/Application Support/slop/` on
macOS), as before. Configuration files never hold a token.

## Remotes

```sh
slop remote add yolo https://slop.yolo.scapegoat.dev
slop remote add local http://slop.localhost:18300
slop auth login --server yolo           # a remote's name works wherever a URL did
slop store ls --server local
SLOP_SERVER=local slop store ls
slop remote default yolo                # the default in your own file
slop remote ls                          # each remote, its file, the default, the login for its URL
```

`slop remote ls` shows who is logged in on each remote (email, scopes,
expiry) and never the token. Logins for servers no remote names are listed
too, without a name.

### Local servers and Slop Desktop

A server on your own machine answers on names under `localhost`
(`slop.localhost:18300`, `apps.localhost:18300`). The CLI connects every
such name to 127.0.0.1 itself and keeps the name in the request's `Host`
header, which is what the server routes by. It does not ask the system's
resolver, which on macOS does not know these names. Always use the name:
`--server http://127.0.0.1:18300` fails with `421 unknown host`, because
127.0.0.1 is not one of the server's hosts.

Slop Desktop sets the CLI up for the server it runs. It stores a login with
`slop auth desktop` and names the server as the remote `desktop`, so
`slop --server desktop whoami` works with no `slop auth login`. It renews
that login before it expires (an admin login lasts at most 90 days). It
makes `desktop` the default only when you have no default yet;
`slop remote default desktop` changes it. If the app's port changes, the
app moves the remote with it. See `slop help desktop-app`.

## Which server a command talks to

| Order | Source |
| --- | --- |
| 1 | `--server <remote or URL>` |
| 2 | `$SLOP_SERVER` (a remote or a URL) |
| 3 | `default` from the configuration files for the current directory |
| 4 | the default login in `credentials.json` (logins made before remotes existed) |

A login no longer makes its server the default: only the first login on a
machine with no default does. `slop auth login` says which server is the
default afterwards. A value with `://` is a URL; anything else must be a
remote's name.

An alias decides its own server: `slop pb …` always runs on the remote `pb`
was added for. A `--server` or `$SLOP_SERVER` naming another server is an
error, so verbs from one server never receive another server's token.

## The files

| File | Where | Written by | In git |
| --- | --- | --- | --- |
| your file | `config.yaml` next to `credentials.json` (`~/.config/slop/`; macOS `~/Library/Application Support/slop/`; `$SLOP_CONFIG` replaces the path) | `slop remote …`, `slop alias …`, Slop Desktop (the `desktop` remote) | n/a |
| project file | `.slop.yml` in any directory from the git root down to the current one | people | yes |
| local project file | `.slop.local.yml` beside it | people | no: add it to `.gitignore` |

The CLI reads your file first, then walks from the git work-tree root (the
nearest directory with a `.git` entry) down to the current directory and
reads `.slop.yml`, then `.slop.local.yml`, in each. A later file overrides an
earlier one: a nearer directory wins over a farther one, and `.local` wins
over its neighbour. Outside a git work tree only the current directory's
files are read. `slop config paths` lists every file considered;
`slop config show` prints each value with the file it came from.

```yaml
# <repository>/.slop.yml: everyone working here uses the local test server
default: local
remotes:
  local: http://slop.localhost:18300
aliases:
  chat-dev:
    remote: local
    source: ./apps/chat/verbs     # a folder, relative to this file
```

```yaml
# <repository>/.slop.local.yml: yours, not committed
default: yolo
```

A file has three keys, `default`, `remotes` and `aliases`; anything else, a
typo or a `token:`, is an error naming the file and line. Remotes and aliases
merge key by key: a later file's `pb` replaces an earlier one's, and keys only
in earlier files stay.

## Aliases

An alias is added only when you ask. It is one of three kinds:

| Kind | Added with | Its verbs come from |
| --- | --- | --- |
| follow | `slop alias add pb --app pinboard [--remote yolo]`, or `slop on <store> --add-aliases` | the store you run it on, as it runs now (what `slop on` does) |
| pinned | `slop alias add pbx store:kitchen [--remote yolo]` | a copy of the verbs `kitchen` ran when you added it, checked by its digest on every run |
| folder | `slop alias add dev ./verbs [--app pinboard]`, or a project file | the folder, read on every run (verbs you are writing, before a push) |

```sh
slop alias add pb --app pinboard --remote yolo
slop pb kitchen clip ls                 # on yolo, whatever the default is
slop alias add pbx store:kitchen        # install a copy of what kitchen runs now
slop alias update pbx                   # install it again from what kitchen runs now
slop alias ls                           # kind, remote, app, source, file
slop alias rm pbx                       # and its installed copy
```

Every alias acts on the one store named on the command line, with your token
on its own server, exactly as `slop on` does. A follow or pinned alias checks
that the store runs its app; a pinned one warns when the store runs another
snapshot than its copy (`kitchen runs pinboard@7; pbx is pinned at @5 (slop
alias update pbx)`). Pinned aliases live in your own file: their copy is
per machine. An alias may not take the name of one of slop's commands, or
a name another server's alias already has (`pb-local` is free).

`slop on <store> …` prints the command that would add the app's alias when
you have none for that server; `--add-aliases` adds it. The aliases the CLI
used to remember (`aliases.json` in its verb cache) were moved into your
file once, as follow aliases of their server.

## Troubleshooting

| Problem | Cause | Solution |
| --- | --- | --- |
| `no remote named "x"; the remotes are …` | `--server`, `$SLOP_SERVER` or a default names a remote no file defines | `slop remote add x <url>`, or give a URL |
| `pb runs on yolo (…), not on local` | `--server` or `$SLOP_SERVER` names another server than the alias's | `slop on <store> --server local …`, or `slop alias add pb-local --remote local --app pinboard` |
| `conflict: pb is yolo's pinboard …` | The name is another server's alias | Choose another name |
| `…/.slop.yml: yaml: unmarshal errors: … field token not found` | An unknown key in a file | Fix or remove the key; tokens belong in `credentials.json` |
| `slop: aliases are off: …` | A configuration file does not decode | Fix that file; `slop config paths` lists them |
| `pbx's installed copy … changed on disk` / `… is missing on this machine` | The copy under the verb cache was edited or deleted | `slop alias update pbx` |
| A command goes to an unexpected server | A `.slop.yml` or `.slop.local.yml` sets the default here | `slop config show` names the file |

## See Also

- `slop help using-app-verbs` — running an app's verbs, the cache, titles
- `slop help agent-quickstart` — logging in
- `slop help cli-reference-guide` — the command line's grammar
