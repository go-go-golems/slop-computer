# SLOP3-028 guide v2: insert section 10 (roots, opaque principal, permits),
# reverse D7, answer O6 with a trust delegate, add the app holder, renumber.
import pathlib, re, sys
here = pathlib.Path(__file__).parent
doc = here.parent.parent / 'design-doc/01-one-principal-an-intern-s-guide-to-slop-s-identity-model-and-its-refactor.md'
s = doc.read_text()
def rep(a, b):
    global s
    n = s.count(a)
    if n != 1: sys.exit(f'{n} matches for: {a[:70]!r}')
    s = s.replace(a, b)

# renumber 10-15 -> 11-16 (headings), then insert the new section 10
for old, new in [(15,16),(14,15),(13,14),(12,13),(11,12),(10,11)]:
    rep(f'\n## {old}. ', f'\n## {new}. ')
new10 = (here / 'new-section-10.txt').read_text()
rep('\n## 11. Decisions', '\n' + new10 + '## 11. Decisions')
rep('**Part III (sections 6–15)**', '**Part III (sections 6–16)**')
rep('(phase 0 in section 11)', '(phase 0 in section 12)')
rep('the decisions, a phased implementation plan, the tests, and a glossary of every term.',
    'the API that makes this kind of bug impossible to write (section 10), the decisions, a phased implementation plan, the tests, and a glossary of every term.')

# 5: point at the systemic cause
rep("This should be fixed now, independently of the refactor (phase 0 in section 12). Whether to fix it now is the maintainers' decision.",
    "This should be fixed now, independently of the refactor (phase 0 in section 12). Whether to fix it now is the maintainers' decision. Section 10.1 explains why this kind of bug keeps appearing.")

# holders: add app
rep("- **store**: only one store's actor, from inside slop. It has no secret, so it cannot leak.",
    "- **store**: only one store's actor, from inside slop. It has no secret, so it cannot leak.\n- **app**: the actor of every store that runs one app. Only trust delegates use it (10.5).")
rep("""**Holders.** A delegate names who may use it. There are three kinds:""",
    """**Holders.** A delegate names who may use it. There are four kinds:""")
rep("and the actor acts with it (`use('delegates').act(id)`, 8.6).",
    "and the actor acts with it (`use('delegates').act(id)`, which is `a.Self().Using(id)` in Go, 10.5).")
rep('type HolderKind string // "bearer", "pairing", "store"', 'type HolderKind string // "bearer", "pairing", "store", "app"')
rep("CHECK (holder_kind IN ('bearer','pairing','store')),", "CHECK (holder_kind IN ('bearer','pairing','store','app')),")
rep("-- secret hash; pairing-code hash; store id", "-- secret or code hash; store id; app id")

# 7.5 rule 2 and 8.1 note
rep("2. **Derive, never rebuild.** Only `identity` makes a principal from a credential (`Authenticate`, `Resume`).",
    "2. **Derive, never rebuild.** Only `identity` makes a principal from a credential (`Authenticate`, `Resume`); the actor runtime's `a.Self()` and the kernel are the only other roots (10.5).")
rep("`VerbSpec` is what `Allowed` needs from a verb:",
    "The fields above are exported so the sketch is easy to read. Section 10.2 makes them unexported, which is what makes rebuilding impossible to write.\n\n`VerbSpec` is what `Allowed` needs from a verb:")

# 8.3 trust rows
rep("""Trust rows (`app_modules`) also stay. What changes is how they are used (section 9.3). Today's rule that a trust row is "current" only while the admin who granted it is still an admin (`pkg/policy/modules.go:25`) is the same issuer-liveness rule that grants get. Whether to store trust as a grant is open (O6).""",
    """Trust rows (`app_modules`) become **trust delegates**: subject the admin who trusted the app, holder `app:<app>`, effects read, `Admin: true` (10.5). Today's rule that a trust row is "current" only while that admin is still an admin (`pkg/policy/modules.go:25`) becomes the delegate's liveness rule.""")

# 8.6 actor row
rep("| Actor | `ctx.visitor.delegate`; `use('stores').open(alias).call(action, args, {onBehalf: true})`; `use('delegates').list()` and `.act(id)` for the delegates this store holds |",
    "| Actor | `ctx.visitor.delegate`; `use('stores').open(alias).call(action, args)` as the caller, or `{as: 'self'}` as the app (9.4); `use('delegates').list()` and `.act(id)` for the delegates this store or app holds |")

# 9.3 nobody-behind paragraph
rep("""With nobody behind the event (an alarm, a reactor, setup), the subject is the store, as today. A trusted app's store then reads with admin audience, which is what `Trusted` does today (`principal.go:30-33`, `check.go:98-101`). Section 8.3 says how that might become a grant (O6).""",
    """With nobody behind the event (an alarm, a reactor, setup), the subject is the store, as today, and a module write is refused. For a trusted app's reads, the app uses its trust delegate through `a.Self().Using("trust:system")` (10.5). That gives what `Trusted` gives today (`principal.go:30-33`, `check.go:98-101`), and it ends when the trusting admin stops being an admin.""")

# 9.4 reversed default
rep("""By default a store calls as itself (`Subject: store:S, Cred: store`), as today. With `{onBehalf: true}`, S passes on the event's principal, narrowed by a **transient link** (section 7.3) that the binding defines: held by store S, for store C only, at most the binding's level.""",
    """By default S passes on the event's principal, narrowed by a **transient link** (section 7.3) that the binding defines: held by store S, for store C only, at most the binding's level. To act with its own authority instead (`Subject: store:S`, as every store call does today), S must say `{as: 'self'}` (10.5).""")
rep("  -> use('stores').open('crm').call('add', args, {onBehalf: true})", "  -> use('stores').open('crm').call('add', args)               (the default: as the caller)")
rep("""Without `onBehalf`, C sees `store:S`, and `Binding.Level` now caps that too (today `use('stores')` ignores it).""",
    """With `{as: 'self'}`, C sees `store:S` with Bea as its cause, and `Binding.Level` caps that too (today `use('stores')` ignores it).""")

# decisions
rep("| D7 | Store-to-store identity | always the store; always the person | **the store by default, the person with `onBehalf`** | keeps today's behavior and makes the person explicit | open (O1) |",
    "| D7 | Store-to-store identity | always the store; always the person; the store by default | **the caller by default, narrowed by the binding; the app with `{as: 'self'}`** | least authority: it fails safe when the caller lacks access; acting as the app becomes a visible root switch (10.5). The first draft chose the store as default | proposed (revised) |")
rep("| D8 | `actor.call --as` | special flag; a delegate | **`identity.As`: the person as subject, with a transient link issued by the admin** | `kind: 'delegate'` fails \"a person in the page\" checks without a special case; the log names the admin | proposed |",
    "| D8 | `actor.call --as` | special flag; a delegate; drop it | **`identity.As`: the person as subject, with a transient link issued by the admin; read-only unless `--write`** | `kind: 'delegate'` fails \"a person in the page\" checks without a special case; the log names the admin; dropping it is also acceptable | proposed |")
rep("| D9 | Backward compatibility |", "| D10 | Rebuilds keep reappearing (10.1) | lint rules; review; types | **an opaque `Principal`, roots only from a `Minter`, and `Permit`s for every effect** | makes the escalation in 5.1 a compile error rather than a review finding | proposed |\n| D11 | Where authority may change hands | anywhere; nowhere | **only at roots: credentials, `a.Self()` with its cause, the kernel** | the app model needs `Self`; everything else derives (10.5) | proposed |\n| D9 | Backward compatibility |")

# plan
rep("- Remove `Verb.Scope` and `AdminOnly` (`pkg/verbs/verb.go`, `def.go`); add `Stream`.",
    "- Remove `Verb.Scope` and `AdminOnly` (`pkg/verbs/verb.go`, `def.go`); add `Stream`.\n- `Decide` returns a `Permit`; `store.Do` takes it instead of a `Who` (`pkg/store/turn.go:15`, and the 10 `Who` sites in `scripts/04-authority-sites/count.out`); `CodeRight` folds into the permit (10.3).")
rep("- `actAs` and `platformModule` are replaced by the one bridge in 9.3; `use('stores')` gets `onBehalf` (9.4);",
    "- `actAs` and `platformModule` are replaced by the one bridge in 9.3; `use('stores')` defaults to the caller and gets `{as: 'self'}` (9.4); `a.Self()` with its cause is the only way to act as the app (10.5);")
rep("- A lint test: `PersonAs`, `PersonPrincipal` and `access.Principal{` appear only in `pkg/identity` and `pkg/access`.",
    "- The phase ends by making `Principal`'s fields unexported and `PersonAs` private to `pkg/identity` (10.2). Every remaining rebuild then fails to compile, and the compiler lists what is left.\n- The system root moves into `pkg/kernel`; `KernelCodeRight` becomes unexported.")
rep("- `links` → `invites`; `Redeem` (9.6).",
    "- `links` → `invites`; `Redeem` (9.6).\n- Trust rows → trust delegates: each current `app_modules` row becomes a delegate with subject `granted_by` and holder `app:<app>` (10.5); `Principal.Trusted` goes.")

# testing
rep("- **Lint**: no `PersonAs`/`PersonPrincipal`/`access.Principal{` outside `pkg/identity` and `pkg/access`.",
    "- **Roots are few**: an import test checks that only `pkg/identity`, the actor runtime and `pkg/kernel` receive a `Minter`, and that every root switch in actor code is a call to `Self()`.\n- **Causes survive**: a reactor or a store call made because of Bea logs and shows Bea as its cause.")

# open questions
rep("| O1 | Should store-to-store calls carry the person by default? | phase 4 only | no; `onBehalf` makes it explicit (D7) |",
    "| O1 | Should store-to-store calls carry the person by default? | phase 4 only | yes, narrowed by the binding; `{as: 'self'}` for the app's own authority (D7, revised) |")
s = re.sub(r"\| O6 \| With nobody behind the event.*\n",
    "| O6 | With nobody behind the event, a trusted app's store reads with admin audience (today's `Trusted`). How should that be modeled? | phase 5 | answered: a trust delegate from the trusting admin, held by the app (10.5) |\n", s, count=1)

# glossary
rep("| **holder** *(proposed)* | Who may use a delegate: whoever has its secret (bearer), whoever has its pairing code (once), or one store's actor. |",
    "| **holder** *(proposed)* | Who may use a delegate: whoever has its secret (bearer), whoever has its pairing code (once), one store's actor, or every store running one app. |")
rep("| **trust row** | An admin's permission for an app to use a trusted module (`slop app trust <app> system`); current only while that admin is an admin. |",
    "| **trust row** | An admin's permission for an app to use a trusted module (`slop app trust <app> system`); current only while that admin is an admin. In the proposal, a trust delegate. |")
rep("| **ceiling** |", "| **cause** *(proposed)* | The principal that triggered an event, carried by `a.Self()` for logs and callees. Provenance only: it gives no authority. |\n| **ceiling** |")
rep("| **policy cell** |", "| **minter** *(proposed)* | The only value that can make a root principal. Held by `identity`, the actor runtime and the kernel. |\n| **permit** *(proposed)* | Proof that a check ran: only `Decide` makes one, and store writes need one. |\n| **policy cell** |")
rep("| **scope** |", "| **ref** *(proposed)* | A sealed, storable reference to a credential and its chain; `Resume` turns it back into exactly that principal. |\n| **root** | Where authority starts: a credential, `a.Self()`, or the kernel. |\n| **root switch** | A place where code stops narrowing the caller's principal and acts with another root's authority. |\n| **scope** |")
rep("| **session** |", "| **self** *(proposed)* | `a.Self()`: the app acting with its own authority (its store, grants to it, delegates it holds). The one root switch apps need. |\n| **session** |")
rep("| **visitor** |", "| **what-if** *(proposed)* | A hypothetical principal for `explain`. It can be explained but never used to act. |\n| **visitor** |")
doc.write_text(s)
print('ok', len(s.splitlines()), 'lines')
