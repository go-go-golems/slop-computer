---
Title: Intern cross-read of the One-Principal textbook
Ticket: SLOP3-028
Status: active
Topics:
    - auth
    - authz
    - access
    - security
    - architecture
    - agents
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/11/28/SLOP3-028--one-principal-grants-and-delegates-identity-refactor/design/02-one-principal-textbook.html
      Note: The textbook this review reads (not edited)
ExternalSources: []
Summary: 'A new intern''s read of design/02-one-principal-textbook.html: 76 numbered findings (2 blockers, 31 slowed-me-down, 43 minor) grouped by chapter, plus notes on order and progression and on what worked.'
LastUpdated: 2026-11-28T09:11:32.73635295-05:00
WhatFor: Revising the One-Principal textbook so that a reader with no security background and no knowledge of slop can follow it.
WhenToUse: Before the next revision of design/02-one-principal-textbook.html, and when checking whether a revision fixed what a beginner tripped on.
---

# Intern cross-read of the One-Principal textbook

## How this review was made

I read `design/02-one-principal-textbook.html` as the reader it is written for: a student intern who reads Go and some JavaScript at a beginner-to-intermediate level, knows what an HTTP request and a database row are, and knows nothing about security, permission systems or slop. I read only that one page: the prose, the tables, the code blocks, the text inside the five SVG figures, and the calculator script at the bottom. I did not open any other file in the ticket or the repository. When something only made sense with knowledge the page does not give, I recorded it as a finding.

To know what the calculator really shows, I ran its script under Node with a stub DOM for 13 input combinations (the three the textbook suggests, the defaults, and edge cases). The traces quoted below come from that run.

Severity scale:

- **Blocker**: I could not understand the main point of the section without outside help.
- **Slowed me down**: I got there, but only after rereading, guessing, or assembling facts from several chapters.
- **Minor**: a small snag, an unused detail, or something a careful reader would trip on once.

| Severity | Count |
|---|---|
| Blocker | 2 |
| Slowed me down | 31 |
| Minor | 43 |
| **Total** | **76** |

Quotes are copied from the rendered text of the page; code formatting is dropped.

## Findings

### Front matter (header and contents rail)

**F1. The glossary and definition-box promise is not kept.**
- Location: header, third paragraph: "New words are defined in a box the first time they matter, and every one of them is also in the glossary."
- What confused me: When I hit "binding", "kernel", "event" and "trusted module" later and went to the glossary, none of them were there. The five words from Chapter 1 (store, app, verb, door, credential) are defined in a bullet list, not in a box, and only door and credential made it into the glossary; store, app, actor, page, action and verb are missing. Other terms (session, token, audience, meet, opaque, least authority, minter, issuer, share link) are defined in bold running text, not boxes. Also missing from the glossary entirely: event, kernel, binding, effect (and `govern`), role, member, guest, subscriber, rule, manifest, reactor, alarm, trusted module, `Admin` limit, bearer, pairing.
- Severity: slowed me down. I trusted the promise, so each missing entry cost a search through the page.
- Suggested fix: add the missing entries, or soften the promise to "most new words".

**F2. I don't know where the ticket or `design-doc/01` is.**
- Location: header: "The design guide in the same ticket (design-doc/01) holds every file and line reference".
- What confused me: "ticket" and "SLOP3-028" are never explained, and `design-doc/01` is not a path I could open. The footer has the same problem with `scripts/...` paths.
- Severity: minor.
- Suggested fix: give one repository-relative path to the ticket folder.

### Chapter 1: Who is acting, and what may they do

**F3. "Event" is used everywhere and never defined.**
- Location: 1, the definition of principal: "for one request or one event". Used later in "Inside Bea's event" (7.1), "the principal the actor runtime holds for the current event" (6.6), "with nobody behind the event" (7.1), "The principal that triggered an event" (7.2).
- What confused me: I know what a request is. I don't know what an event is in slop, or what causes one apart from a request. Is a reactor run an event? An alarm? An `actor.call`? "Nobody behind the event" suggests events can happen without a person, but nothing says how.
- Severity: slowed me down.
- Suggested fix: a definition box in Chapter 1: "an event is one run of actor code, started by a request, by a commit (a reactor) or by a timer (an alarm)", or whatever the true list is.

**F4. The list of doors changes between chapters.**
- Location: 1: "Door. slop's word for a way in: the browser, the HTTP API at /api/v1, and MCP at /mcp ... The command-line tool slop uses the HTTP API." Compare 5.1: "Door ... page, cli, http, mcp, ..." and 4.3, in the `Who` struct: "page, actor, reactor:<name>, cli, http, eval:<tok>, ...".
- What confused me: Chapter 1 told me the CLI is not a separate door (it uses the HTTP API), but 5.1 lists `cli` as a door and talks about "the command-line door". Chapter 1 says "browser" while the code says `page`. `actor` and `reactor` look like doors in the `Who` comment too.
- Severity: slowed me down.
- Suggested fix: in Chapter 1, give the door labels that appear in code (`page`, `http`, `cli`, `mcp`) and say plainly that `cli` is HTTP plus a header the CLI sets.

**F5. "One table of 93 verbs": which kind of table?**
- Location: 1, Verb: "slop has one table of 93 verbs, and every way into slop calls the same table."
- What confused me: Two lines later grants are "a row", so I first read this as a database table. I think it is a Go lookup table.
- Severity: minor.
- Suggested fix: "one Go table (a map from name to handler)".

**F6. The example apps are not explained or used.**
- Location: 1, App: "Grove (research labs for agents) and Pinboard (a board of clips)".
- What confused me: "research labs for agents" means nothing to me yet. Pinboard never appears again. Grove reappears in 5.3, 5.5, 7.1 and 7.4 without more explanation. The app in the Chapter 3 bug, `pf`, is not one of these and is never introduced (see F17).
- Severity: minor.
- Suggested fix: one sentence about what a Grove lab is (a store where agents coordinate work?), and drop Pinboard or use it.

### Chapter 2: How slop answers today

**F7. "One host" is mentioned twice and never matters.**
- Location: 2.1: "a cookie that is valid on one host for 30 days", and the table row "Valid on: one host / any host".
- What confused me: I don't know what a host is here (one domain? one slop server?) or why it matters. It never comes back.
- Severity: minor.
- Suggested fix: explain it in a few words or drop the row.

**F8. Roles and user types are used but never listed.**
- Location: 2.1, Definition of scope: "A person who is a platform administrator can make a token without admin, and that token then acts as an ordinary member." 2.1: "The principal's Role() method reports an admin's token without the admin scope as a member". 2.2: "audiences (guest, member, subscriber, admin, store), computed from the person's role". 2.3: "audience guest (a guest, or a pending person)".
- What confused me: what is a role, and what roles exist? What is a member as opposed to a guest? What is a subscriber? What is a "pending person"? How can a store have an audience if audiences are "computed from the person's role"? Chapter 3 depends on exactly this (admin token acting "as a member").
- Severity: slowed me down.
- Suggested fix: a small table in 2.2: kind of party, its role, its audience, one sentence each.

**F9. "admin" means six different things.**
- Location: throughout. Scope `admin` (2.1); platform administrator, a role (2.1); audience `admin` (2.2); level `admin` on one store, "admin manages the store" (2.2); "the admin's token" (3); the delegate's `Admin` limit (5.4); "at most admin" as a delegate's maximum level (5.5); "the verbs reserved for administrators" (5.4).
- What confused me: by 5.5 I could not keep them apart. d1 is printed as "stores [lab-cw, kitchen] at most admin may make delegates", and the calculator then asks whether "d1 carries the Admin limit". I first took "at most admin" to be the Admin limit, so I could not understand why the calculator needed a separate tick box. In 5.4, "A delegate without the Admin limit must cut both" mixes the role, the audience and the level in one sentence.
- Severity: **blocker** for 5.4, 5.5 and the calculator.
- Suggested fix: a box in 2.2, "Five things called admin", with one line each. Then rename the delegate flag to something that is not a level name, for example "admin power: yes/no" or `PlatformAdmin`.

**F10. Grants already have a `created_by` column, so what does "issuer" add?**
- Location: 2.2, Definition of grant: "grants(store, subject, level, via, created_by)". Then 5.2: "A grant ... gains one field, the issuer: the person who made it."
- What confused me: `created_by` sounds exactly like "the person who made it". I could not tell whether the issuer is a new column, a rename, or a new rule using an old column. `via` is also never explained (the trace's "(direct)" may be its value; see F13).
- Severity: slowed me down.
- Suggested fix: in 5.2, say how `created_by` and the issuer relate (for example, "the column exists but the level function ignores it; the change is the rule").

**F11. Mia's grant on `shared` keeps changing.**
- Location: 2.2: "Mia may hold a grant for interact on the store shared". 2.3: "Mia, holding only a view grant, tried to write notes/a in shared". 2.4, Check yourself: "Mia holds an interact grant on shared and makes a read-only token."
- What confused me: I went back to 2.2 thinking I had misread it. These are three different setups with the same names.
- Severity: minor.
- Suggested fix: say "in a different setup", or use a different store for the trace.

**F12. "Writing needs view" contradicts the level definitions, and store rules appear from nowhere.**
- Location: 2.3, under the trace: "The verb's first check needed only view, which passed. The store's rules then said writing notes/a needs interact, which failed." Compare the definition of level in 2.2: "view reads, interact may use the app and write ordinary documents".
- What confused me: I had just learned that `view` only reads, so a write that needs only `view` looked like a contradiction. "The store's rules" are not introduced before this point. They come back in 4.3 as "SQL rules" calling `slop_level()`, still unexplained.
- Severity: slowed me down.
- Suggested fix: a short paragraph or box before the trace: each verb has a minimum level, and each store can add rules per document path that ask for more. Say where the rules live.

**F13. "(direct)" and "(at most admin)" are never explained.**
- Location: 2.3, trace: "grant usr_… view on shared (direct)". Pseudo-code: "each grant whose subject matches the principal -> its level (at most admin)".
- What confused me: what is "direct" as opposed to (presumably) "via a share link"? Why can a grant not give `owner`? The calculator repeats "(direct)".
- Severity: minor.
- Suggested fix: one sentence for each.

**F14. "Attenuates fully" is not unpacked.**
- Location: 2.4: "One mechanism in slop attenuates fully, and it is the model for the rest of this textbook."
- What confused me: I had to work out for myself what share links do that tokens don't. The paragraph just before names two token gaps: tokens don't limit the level, and they can't be limited to one store. Share links close both and add a third property (they stop counting when the maker loses the level). The text never lines the three up.
- Severity: minor.
- Suggested fix: "A share link is limited to one store, to one level, and to what its maker still holds. Tokens have none of the three."

**F15. The second self-check teaches something new instead of checking.**
- Location: 2.4, Check yourself: "Why is the maximum taken before the minimum, and not the other way round?" Answer: "If each source were capped separately and then the best one taken, the answer would be the same only when every source is capped by the same ceilings."
- What confused me: I could not tell what "the other way round" means: the minimum of the sources and then the maximum with the ceilings? Capping each source and then taking the maximum? The answer uses a case the chapter never raised (different ceilings for different sources), so I learned something new from the answer rather than checking what I knew. The prose in 2.3 gave a different "why" (Mia's `interact` grant should not be hidden by `@member view`).
- Severity: slowed me down.
- Suggested fix: ask it with numbers, e.g. "Mia is a guest (ceiling `interact`) with grants `admin` and `view`. Compute both orders."

**F16. "Reads at interact" is new phrasing in an answer.**
- Location: 2.4, Check yourself, first answer: "but docs.get reads at interact".
- What confused me: does reading need a level? Do some documents need `interact` to read? Nothing before says reading can depend on more than `view`.
- Severity: minor.
- Suggested fix: "docs.get runs with the token's level, interact, so it can read anything interact can read".

### Chapter 3: A bug, traced

**F17. The app `pf` and the store it runs on are never introduced.**
- Location: 3, setup: "An app called pf has an actor action share that calls the platform verb grant.set through a module named use('platform')."
- What confused me: what is `pf`, and which store does its actor run on? Chapter 1 says apps run on stores, but `actor.call pf share` names no store. `use('platform')` is a function call, not a module name; the module is `platform`.
- Severity: minor.
- Suggested fix: "a test app, pf, installed on store X".

**F18. The manifest and the "platform permission for members" are undefined, and who lists the verbs is inconsistent.**
- Location: 3: "an administrator has listed grants.set in the app's manifest and switched on its platform permission for members". The definition box below it: "The app lists which verbs it wants in its manifest, and an administrator must allow them."
- What confused me: I don't know what a manifest is or what the members switch is. The setup says the administrator lists the verb, and the box says the app lists it and the administrator allows it. "Both of those are normal, intended configuration" asks me to accept something I cannot picture.
- Severity: slowed me down.
- Suggested fix: show three lines of a manifest and name the switch.

**F19. `grant.set`, `grants.set` and `platform.grants.set`: one name or several?**
- Location: 1: "grant.set (give someone access to a store)". 3: "calls the platform verb grant.set", then "listed grants.set in the app's manifest", the box "such as grants.set or store.new", the table "platform.grants.set", 8: "Allowing an app to call grants.set". Also `grant.ls` in the table.
- What confused me: I could not tell whether this is a typo or two real names (a verb name and the JS module's method name). Since the bug is about the same operation taking two paths, the names matter.
- Severity: slowed me down.
- Suggested fix: one sentence, "the verb is grant.set; inside an actor the platform module spells it platform.grants.set", or make the names match.

**F20. The final step of the bug is left for me to work out.**
- Location: 3, Figure 2 caption: "On path B the module rebuilds the caller from a person id, and the scopes that made the token a member are not part of the rebuilt principal."
- What confused me: I had to put together, from three earlier sections, why losing the scopes makes the write succeed: without scopes the rebuilt principal is a person; `Role()` then reports admin (2.1); admins are admin on every store (2.2, 2.3); so `grant.set` passes on `mias`. The chapter only says "scopes dropped" and "200: written". This is the central bug of the textbook, so it should be spelled out.
- Severity: slowed me down.
- Suggested fix: one sentence after the first code block, "Without scopes, Role() reports admin again, the admin audience gives admin on mias, and grant.set is allowed."

**F21. The code identifiers on path B are not explained.**
- Location: 3, the `platform.go` code: `v := a.Visitor()`, `s.Web.PersonAs`, `a.Throw`, `access.KindStore`, `Kind`, `v.ID` and `v.Payer`.
- What confused me: `v` is explained; `a` (the actor handle?), `s` and `s.Web` are not. `Kind` is not explained until 4.2. Why is a person id called "Payer" (I thought of payment), and how does `v.ID` differ from `v.Payer`? The `store:` branch builds an `access.Principal{...}` literal by hand, which is exactly the pattern 4.1 counts "6 more times", but nobody points that out.
- Severity: slowed me down.
- Suggested fix: a three-line key under the code (a = the running actor, s = the server, Payer = the person who pays for the event, ID = the caller's own id). Mention that the `store:` branch is an example for 4.1.

**F22. "Trusted platform modules" appears here and is explained only in Chapter 7.**
- Location: 3: "The neighboring module, used for trusted platform modules, does the same rebuild".
- What confused me: what makes a module trusted? The `Trusted` field (4.2), "A trusted module" (7.1 #4) and `slop app trust grove system` (7.4) all build on a word that is never defined.
- Severity: minor here (it becomes F67 later).
- Suggested fix: define it once, here.

**F23. "The first also forgets the token's id" could mean either function.**
- Location: 3: "So two functions in the same package, written for the same purpose, behave differently: one restores the scopes and one does not. The first also forgets the token's id".
- What confused me: "the first" could be the first function shown (`platform.go`) or the first one mentioned in the sentence ("one restores the scopes", which is `actAs`). Reading the `actAs` code I think it is `actAs` (it sets `Kind` and `Scopes` but not a token id), but the token-id field (`TokenID`) only appears in 4.2, so at this point I couldn't check.
- Severity: slowed me down.
- Suggested fix: name it: "actAs also forgets the token's id (TokenID, Section 4.2)".

**F24. The self-check asks about 403, which the chapter never mentions.**
- Location: 3, Check yourself: "Why did path A answer 404 and not 403?"
- What confused me: the prose said `not_found` and `permission_denied`, never 403. I guessed that `permission_denied` is 403.
- Severity: minor.
- Suggested fix: write "(403, permission_denied)" in the prose.

### Chapter 4: Three conditions behind the bug

**F25. In the `Who` comments "actor" means something new, and two door values are unexplained.**
- Location: 4.3, the `Who` struct: "Level string // the actor's level on this store, for slop_level()" and "Via string // page, actor, reactor:<name>, cli, http, eval:<tok>, ...".
- What confused me: in Chapter 1 "actor" is an app's server-side JavaScript; here it seems to mean "whoever is acting". `reactor` is defined only in 7.1, and `eval` is never defined (it comes back in 6.2 as `Through("eval")`).
- Severity: minor.
- Suggested fix: rewrite the comment as "the writer's level", and define reactor and eval when first shown.

**F26. SQL rules, `slop_level()` and app code stored inside a store are all new.**
- Location: 4.3: "Its Level is what SQL rules see when they call slop_level(), and its Code decides whether the write may change the app's own code."
- What confused me: Chapter 1 said a store holds "documents, files, SQL tables and a history"; it never said an app's code lives in a store or that SQL rules exist. I don't know what calls `slop_level()` or when.
- Severity: slowed me down.
- Suggested fix: add app code and rules to the Chapter 1 description of a store, with one sentence on what a rule is.

**F27. "Kernel" is never defined.**
- Location: first in 4.3, `func KernelCodeRight() CodeRight`. Then 5.1 "a person, a store, the kernel, or nobody", 6.3 "one to the kernel, for its own housekeeping", 7.1 #6 "The kernel acts as system", 7.4 "The kernel's root lives only in the kernel package", 7.5 "the kernel, which no request can reach".
- What confused me: I know "kernel" from operating systems. Is slop an OS? Is the kernel a Go package, a process, or a set of background jobs? It becomes one of the three roots in 7.5, so I needed it.
- Severity: slowed me down.
- Suggested fix: define kernel in Chapter 1, next to store and app.

**F28. Two packages, `access` and `authz`, and how they relate.**
- Location: 4.3: "Code authz.CodeRight // the right to change app code" and the `pkg/authz/code.go` block.
- What confused me: until here every permission thing was in `access`. Why is the code right in `authz`, and how do the two packages divide the work?
- Severity: minor.
- Suggested fix: one sentence.

**F29. The `Via` and `Trusted` fields on a principal are named but never described.**
- Location: 4.2: "There are 10 places that assign Kind, Scopes, TokenID, Via or Trusted on a principal that already exists".
- What confused me: I can guess `Via` from the code (`"app:" + a.App()`), but I have no idea what `Trusted` does or why assigning it widens.
- Severity: minor.
- Suggested fix: list today's `Principal` fields once, with one line each.

**F30. "About 40 other places" against 43 sites, and "other" against no "other".**
- Location: 4.4: "the conditions that produced it are present in about 40 other places". Summary: "Together they appear in about 40 places."
- What confused me: 23 + 10 + 10 = 43. Is one of them the bug itself? Can one line count in two rows? The two sentences disagree on whether the 40 includes the bug.
- Severity: minor.
- Suggested fix: say "43 sites (some lines may count twice); one of them is the Chapter 3 bug".

**F31. "Confused deputy" is defined three chapters before it is used.**
- Location: 4.4: "One more idea is needed before the new design, because it describes the bugs that remain possible after it."
- What confused me: nothing in Chapters 4 to 6 uses it. When 7.2 says "as defined in Section 4.4" I had forgotten it and had to go back.
- Severity: minor (order).
- Suggested fix: move the box to 7.2, where switch 1 is first called "exactly the shape of a confused deputy".

**F32. The self-check uses fields I have not seen.**
- Location: 4.4, Check yourself: "store.Who{ID: v.User, Level: v.Level.String()}".
- What confused me: earlier, `v` had `ID`, `Payer` and `Scopes`; `v.User` and `v.Level` are new. The question can still be answered from the type name.
- Severity: minor.

### Chapter 5: One Principal

**F33. A subject of "nobody", and no place for guests.**
- Location: 5.1: "Subject   on whose authority?     a person, a store, the kernel, or nobody".
- What confused me: what principal has the subject "nobody", and what can it do? Guests (`vis_…`, 2.2) are not in the list. Are guests persons, or "nobody"?
- Severity: minor.
- Suggested fix: say who is "nobody" (an anonymous visitor before a guest is created?) and where guests go.

**F34. "A header that the client sets" leaves out the actual reason.**
- Location: 5.1: "The door stays for logs and for apps that want to display it, but no decision depends on it, because the command-line door is a header that the client sets."
- What confused me: I had to work out that "the client sets it" means "any client can lie about it", so it cannot be trusted. For a security beginner that step needs to be written down. It also clashes with Chapter 1, which said the CLI uses the HTTP API (F4).
- Severity: slowed me down.
- Suggested fix: "...a header that any client can set, so it proves nothing."

**F35. The new principal has no audience and no scopes, but the next sections use both.**
- Location: 5.1, the four parts (Subject, Cred, Chain, Door); 5.4: "audience ceiling" and "lowering the subject's audience from admin to member"; 5.3: effects "read, write or govern".
- What confused me: where does the audience live in the new principal? Is it still computed from the subject's role? And what happens to today's scopes `read`, `write`, `admin`: do they become the effect limit plus the `Admin` limit? The mapping from old to new is never stated, and I needed it to read 6.6 ("The administrator's token is still a member here, because its chain lacks Admin").
- Severity: slowed me down.
- Suggested fix: a small "today → proposed" table: token → bearer delegate; scope read/write → effect limit; scope admin → `Admin` limit; audience → still computed from the subject, lowered by the chain.

**F36. "Effect" and `govern` are not defined.**
- Location: 5.3: "the highest kind of effect it may have (read, write or govern)". Also 6.4 `effect Effect` and 8 "verbs that declare their effect once".
- What confused me: I can guess read and write. `govern` is new: changing grants? Deleting stores? Which verbs have which effect?
- Severity: slowed me down.
- Suggested fix: one line per effect with an example verb (`docs.get` read, `docs.set` write, `grant.set` govern?).

**F37. "Token" gains a third meaning, and the old meaning lingers in the new design.**
- Location: 5.3: "how many model tokens it may spend". 5.1: "A personal token is a chain of one. An agent whose token was made by another agent has a chain of two."
- What confused me: "token" was a credential; now it is also an LLM unit. And in 5.1, "token" is used for the new design even though delegates replace tokens.
- Severity: minor.
- Suggested fix: "a model-usage budget"; "a personal delegate is a chain of one".

**F38. Expiry is both its own field and one of the limits.**
- Location: the 5.3 table has a separate row "expires, revoked ... its lifetime", but the limits paragraph says limits include "when it expires".
- What confused me: which is it? Does meet also take the earliest expiry?
- Severity: minor.

**F39. The `claims` example is unexplained.**
- Location: 5.3 table: "claims ... data for one app, which slop never reads ... {"grove": {"role": "implementation"}}".
- What confused me: why would an app want this, and what is the "implementation" role? It is never used again.
- Severity: minor.
- Suggested fix: one sentence on what Grove does with the role.

**F40. The `Admin` "limit" works backwards from the word, and it is named only in 5.4.**
- Location: 5.3: "whether it may use administrator power". 5.4: "A delegate without the Admin limit must cut both." Calculator: "d1 carries the Admin limit".
- What confused me: every other limit takes authority away. With this one, having it gives more power ("carries the Admin limit" means it may act as an admin). Its name `Admin` first appears in 5.4, so I didn't connect it with "whether it may use administrator power" in 5.3. Together with F9 this was the hardest part of the page.
- Severity: slowed me down.
- Suggested fix: call it a permission or flag ("admin power allowed: yes/no") and give it the same name in 5.3, 5.4 and the calculator.

**F41. Does an empty chain "lack Admin"?**
- Location: 5.4: "The design does this by lowering the subject's audience from admin to member whenever the chain lacks Admin."
- What confused me: an administrator's browser session has an empty chain (5.1), and an empty chain literally lacks `Admin`. Read literally, every administrator's own session would be lowered to member. The calculator does not lower it: its script checks `chain.length` first, and "admin session kitchen" gives `admin`.
- Severity: slowed me down.
- Suggested fix: "whenever the chain is not empty and some delegate in it lacks Admin".

**F42. Figure 3 does not match the worked example, and it comes before d2 exists.**
- Location: Figure 3, in 5.4: labels "grant: Ada interact on lab-cw", "delegate d2: at most interact", "audience member: no cap", and the formula "max(owner, interact) = owner, then min(owner, no cap, interact) = interact".
- What confused me: (a) d2 is introduced only in 5.5, after the figure. (b) In 5.5 Ada's `interact` grant is on `kitchen`, not `lab-cw`, and she owns `lab-cw`; why would an owner also hold a grant on her own store? (c) d2's chain also contains d1 ("at most admin"), which the ceilings side leaves out.
- Severity: slowed me down. I spent time looking for an `interact` grant on `lab-cw` in 5.5.
- Suggested fix: move the figure below the d1/d2 listing, add a d1 row on the ceilings side, and either drop the grant source or label it as a second, hypothetical source.

**F43. The 5.4 formula leaves out two rules the reader must apply.**
- Location: the 5.4 pseudo-code (sources, audience ceiling, delegates).
- What confused me: the issuer rule from 5.2 and the audience-lowering rule from the paragraph below are not in the formula, so I had to keep three rules in my head. The calculator applies all three, which is how I noticed.
- Severity: minor.
- Suggested fix: add "grants count only while their issuer holds their level" under sources and "if the chain lacks Admin, the audience is member" before them.

**F44. The worked chain leaves out the `Admin` and effect fields, and the calculator fixes d2's `Admin` without saying so.**
- Location: 5.5, the d1 and d2 listings; the calculator's "d1 carries the Admin limit" tick box; in the script, `var D2 = { ..., admin: false }`.
- What confused me: neither d1 nor d2 says anything about `Admin`, and neither lists an effect. When I made Ada an administrator, chose d2, and ticked "d1 carries the Admin limit", the trace still said "audience lowered to member: the chain lacks Admin". I thought the calculator was broken until I read the script and saw that d2 never has `Admin`. That is correct (the meet), but the page never tells me d2 lacks it.
- Severity: slowed me down.
- Suggested fix: print "Admin: no" on d2 and "Admin: see calculator" on d1, and add a line under the calculator: "d2 never carries Admin, so with d2 the audience is always lowered".

**F45. The "untick Olga" experiment shows nothing unless you also change two other inputs.**
- Location: 5.5, below the calculator: "Untick Olga: Ada's grant on kitchen stops counting because its issuer no longer holds the level."
- What confused me: from the default inputs (d2, `lab-cw`), unticking Olga changes nothing. The result stays `interact`, because the grant is on `kitchen`. If I switch to `kitchen` but keep d2, the result is `none` both ways, because d2 excludes `kitchen`. The experiment only works with the session or d1 selected and `kitchen` chosen (session + kitchen: `interact` with Olga, `none` without).
- Severity: slowed me down.
- Suggested fix: "Choose Ada's session and kitchen, then untick Olga."

**F46. The calculator prints "owner" where it means "no ceiling".**
- Location: calculator trace with Ada's session on `lab-cw`: "level = min(owner, owner) = owner"; on `kitchen`: "level = min(interact, owner) = interact".
- What confused me: the second argument is the ceiling, and `owner` means no ceiling applied. Figure 3 calls this "no cap". At first I thought some rule capped the session at `owner`.
- Severity: minor.
- Suggested fix: print "no cap".

**F47. The calculator claims to use the style of real traces, but the real trace has no "level =" line.**
- Location: 5.5: "Change the inputs and watch the trace, which uses the same style of lines as slop's real traces."
- What confused me: the real trace in 2.3 has no "level = min(...)" line, and the proposed lines (issuer, delegate ended) can't be real yet.
- Severity: minor.
- Suggested fix: "in the style of slop's traces, with a final line added to show the computation".

**F48. "Most grants" needs evidence, and issuer chains are not addressed.**
- Location: 5.2: "Grants made by a store's owner or by a platform administrator are unaffected while those people stay owner or administrator, and those are most grants. The ticket's plan lists the affected grants before migrating".
- What confused me: how many is "most"? Where is that list? Also, what if Olga's own `interact` on `kitchen` comes from a grant whose issuer has left? Does the check recurse?
- Severity: minor.
- Suggested fix: give the number or a pointer, and one sentence on chains of issuers.

**F49. Is a "delegate" the record or the agent?**
- Location: 5.3, Definition: "A record that says: this holder may act as this subject, within these limits". 5.5: "d1 ... coordinator", "d2 ... worker "CELL-B"". Calculator: "coordinator d1", "worker d2".
- What confused me: in English a delegate is a person who acts for someone. The definition says it is a record, but the examples and the calculator name records after the agents that hold them.
- Severity: minor.
- Suggested fix: write "d1, the delegate the coordinator holds".

### Chapter 6: Making widening impossible to write

**F50. Is `identity` a new package?**
- Location: 6.1: "a package identity with a lowercase function personAs".
- What confused me: today `PersonAs` is called as `s.Web.PersonAs` and `w.PersonAs` (Chapters 3 and 4). I could not tell whether `identity` exists today or is proposed.
- Severity: minor.
- Suggested fix: "a new package, identity, which takes over PersonAs from the web door".

**F51. The three compile errors do not match the three conditions one-to-one.**
- Location: 6.1: "Each error corresponds to one condition from Chapter 4."
- What confused me: I tried to match them. The struct literal and `personAs` are both condition 1 (4.1, authority from an identifier). `p.limits = 99` is condition 2 (4.2). None of them is condition 3 (4.3, the `Who` record); that one is solved by permits in 6.4.
- Severity: slowed me down.
- Suggested fix: "Two errors are condition 1 and one is condition 2; condition 3 is handled in Section 6.4."

**F52. `var p access.Principal` compiles, so outside code can make a Principal.**
- Location: 6.1, the demo: `var p access.Principal` followed by `p.limits = 99`; and "Code elsewhere can hold one, pass it on and call its methods, but cannot make one or change one."
- What confused me: the error is on `p.limits`, not on the `var` line, so declaring a zero `Principal` from another package works. That contradicts "cannot make one". What authority does a zero `Principal` carry?
- Severity: slowed me down. A careful Go reader will notice this right away.
- Suggested fix: say that the zero value is "nobody" and holds nothing, which is fail-closed (4.2), and that this is deliberate.

**F53. The compiler's line numbers don't match the snippet.**
- Location: 6.1, the errors "doors/platform.go:9:23", "10:15", "12:4", against a six-line snippet.
- What confused me: I tried to find line 9 in the snippet. I guess the package and import lines were cut.
- Severity: minor.
- Suggested fix: show the whole ten-line file, or say the snippet omits its header.

**F54. "The one place that makes principals" against three makers.**
- Location: 6.2: "Together with the one place that makes principals from credentials". The grammar comment just below: "made only by identity, the actor runtime and the kernel". 6.3: three minters.
- What confused me: one place or three?
- Severity: minor.
- Suggested fix: "the few places".

**F55. The grammar notation is not explained.**
- Location: 6.2: "P ::= Root(credential) | P.Narrow(delegate) | ..." and "Every principal in the running system is a term of it".
- What confused me: I have not seen `::=` and `|` before, and "term" is used in a technical sense without being defined.
- Severity: minor.
- Suggested fix: "Read ::= as 'is one of' and | as 'or'. A term is one expression built from these rules."

**F56. `Through` records a step, but the principal has no place for steps.**
- Location: 6.2: "func (p Principal) Through(step string) Principal // records a step such as "eval": same authority". 5.1: the four parts Subject, Cred, Chain, Door.
- What confused me: where is the step stored? Also, today `"app:" + a.App()` is passed as a via value (Chapter 3), while 6.6 passes it to `Through`, and `Via` is now the door. I couldn't tell which labels go where.
- Severity: minor.
- Suggested fix: add "Steps (for logs)" to the 5.1 diagram, or explain that Door holds both.

**F57. Figure 4 uses "binding" and "store C" before they exist, and spells PersonAs with a capital.**
- Location: Figure 4: ".Narrow(binding)" with "store C only, at most view", and the dashed box "PersonAs("usr_ada")" labelled "not in the grammar: does not compile".
- What confused me: "binding" and "store C" appear only in 7.3, and "binding" is never defined (F70). The figure's PersonAs is uppercase, which in Go means exported, but 6.1 and 6.6 say it becomes the lowercase `personAs` inside `identity`. So the label seems to say the opposite of its own caption.
- Severity: slowed me down.
- Suggested fix: use `.Narrow(d1)` from 5.5 in the figure, and label the dashed box `identity.personAs("usr_ada")`.

**F58. "It now depends on one function" overclaims, and "property test" is undefined.**
- Location: 6.2: "It now depends on one function, Limits.Meet, being correct, and a property test can check that function on thousands of random inputs."
- What confused me: Chapter 8 says `Meet` and `Decide` must be correct; 6.3 adds the minters; `Through` and `Via` must also keep authority the same. I also don't know what a property test is.
- Severity: minor.
- Suggested fix: "on a few small functions"; one sentence on property tests.

**F59. How can startup code create minters if nothing outside `access` can construct one, and how does a test know who receives one?**
- Location: 6.3: "The package access declares the type with no way to construct it from outside, and the server's startup code creates exactly three and hands them out ... A test checks that no other package ever receives one."
- What confused me: the server's startup code is outside `access`. If the type cannot be constructed from outside, how does startup create three? There must be some exported function, and then what stops any other package from calling it? That is the same weakness the page found in `KernelCodeRight`. And I can't imagine how a test checks which packages "receive" a value at runtime. Chapter 8 rests on this test ("A test that lists which packages receive a minter covers the realistic risk"), so this is the one guard I most needed to understand.
- Severity: **blocker** for 6.3.
- Suggested fix: show the mechanism in code (for example, a function in `access` that returns the three minters once and panics on a second call, or an `internal/` package only `main` can import), and say what the test does (does it scan the import graph? grep for callers?).

**F60. "Closes the gap" depends on 6.4 and on a test, which weakens "the compiler rejects them".**
- Location: 6.3: "This closes the gap that KernelCodeRight left open in Section 4.3." Header: "a whole class of permission bugs cannot be written down in Go at all, because the compiler rejects them".
- What confused me: a minter makes root principals, while `KernelCodeRight` makes a code right, so I could not see how one closes the other. Only 6.4 says "The right to change app code becomes one more thing a permit carries", and the closure still depends on the minter guard from F59, which is a test, not the compiler. The page never says which guarantees are compile-time and which are test-enforced.
- Severity: slowed me down.
- Suggested fix: a two-column list "the compiler guarantees / a test guarantees", and move the KernelCodeRight sentence to 6.4.

**F61. The Permit API brings six new identifiers in four lines.**
- Location: 6.4: "type Permit struct { p Principal; store string; level rt.Level; effect Effect }", "func (c *Checker) Decide(ctx context.Context, p Principal, op Op) (Permit, Decision)", "func (s *Store) Do(ctx context.Context, pm access.Permit, fn func(*Turn) error) (Rev, error)".
- What confused me: `rt`, `Effect`, `Op`, `Decision`, `Turn` and `Rev` are all new. Why does `Decide` return a Permit *and* a Decision, and what do I get back when the check fails: a zero Permit? Can a Permit be kept and reused after a delegate is revoked?
- Severity: slowed me down.
- Suggested fix: a five-line call site: `pm, d := c.Decide(ctx, p, op); if !d.Allowed { return d.Err() }; s.Do(ctx, pm, func(t *Turn) error {...})`, plus one line each for Op, Decision, Turn and Rev.

**F62. Why does a browser page need a stored principal? And what is "sealed"?**
- Location: 6.5, Storing: "A page in the browser keeps calling slop for an hour, and an alarm may fire tomorrow. Neither can keep a live principal across a restart. They keep a ref, a sealed reference to the credential and its chain."
- What confused me: a browser sends its cookie on every call, so why does it need a ref? Maybe a page holds a long-lived connection to an actor, but nothing says so. "Alarm" is never defined. "Sealed" could mean encrypted, signed, or both; it matters, because a ref that can be edited could widen.
- Severity: slowed me down.
- Suggested fix: name the thing that holds the ref (a websocket? an actor subscription?), define alarm, and say "sealed means signed by the server, so it cannot be edited".

**F63. "Three situations need a principal": the third does not.**
- Location: 6.5: "Three situations need a principal without a request in hand". The third bullet, "Showing", is a plain description that is explicitly not a principal.
- Severity: minor.
- Suggested fix: "Three situations are tempting places to build a principal".

**F64. Old and new vocabulary mixed, plus new names for old things.**
- Location: 6.6: "The administrator's token is still a member here, because its chain lacks Admin". 6.5: "The bridge that runs platform verbs". 6.6 comment: "the verb gate sees the same limits the door saw".
- What confused me: tokens don't exist in the new design. How does today's `read,write` token become a delegate without `Admin` (F35)? "The bridge" seems to be the `use('platform')` module and "the verb gate" the verb table check, but both are new names.
- Severity: minor.
- Suggested fix: use the Chapter 3 names ("the platform module", "the verb's check").

### Chapter 7: Roots and root switches

**F65. "Collections" is undefined.**
- Location: 7.1 #1: "Grove marks all of its collections as writable only by its actor."
- Severity: minor.
- Suggested fix: "collections (groups of documents)", with a pointer to the store rules (F12).

**F66. Switch #3 is hard to parse because of its pronouns.**
- Location: 7.1 #3: "Inside Bea's event, an actor calls another store's actor as its own store, using a grant that store gave to it."
- What confused me: which store gave which store the grant? I needed Figure 5 to decode it.
- Severity: minor.
- Suggested fix: "S's actor calls C's actor as store S, using a grant C gave to S."

**F67. Trusted modules and `slop app trust grove system` are not explained.**
- Location: 7.1 #4: "A trusted module, with nobody behind the event, reads every store with administrator audience." 7.4: "When an administrator runs slop app trust grove system ... Today a trust grant counts only while the administrator who made it is still an administrator".
- What confused me: what is a trusted module, what does it do, and why would an app need to read every store? What does `system` mean in that command? "Trust grant" is another new term. I could not judge whether turning this into a delegate is safe.
- Severity: slowed me down.
- Suggested fix: two sentences in 7.1: what trust is for (Grove's coordinator reads all labs?), and what each word of the command means.

**F68. Which of the three roots is an alarm?**
- Location: 7.1: "An alarm with nobody behind it is a root too." 7.5 lists three roots: a credential, `a.Self()`, the kernel.
- What confused me: an alarm is not a credential, and it is not the kernel. Is it `a.Self()` with no cause?
- Severity: minor.
- Suggested fix: say which root it uses.

**F69. `--as` is "not needed", then "stays", then there are "three roots, and nothing else".**
- Location: 7.1 table, #5: "No. A convenience for support; explain covers reads." 7.4: "--as stays only as one function in identity, read-only unless the administrator asks to write". 7.5 title: "Three roots, and nothing else".
- What confused me: if `--as` stays, which root is it? It makes a principal for another person, which is exactly what `PersonAs` did and what Chapter 6 forbids. That looks like a fourth root, or an exception that 7.5 hides.
- Severity: slowed me down.
- Suggested fix: either drop it, or list it in 7.5 as an explicit exception that lives inside `identity` and is logged.

**F70. "Binding" is never defined.**
- Location: 7.3: "S passes on the principal of whoever triggered the event, narrowed by the binding between the two stores". Figure 5: "narrowed by the binding". Also Figure 4 (F57).
- What confused me: I don't know what a binding is, who creates it, or what limits it carries. The main argument of 7.3 survives (Bea has nothing on C, so the call is refused either way), but I could not say what the binding adds.
- Severity: slowed me down.
- Suggested fix: a definition box in 7.3: "a binding is the configuration that lets store S call store C; it carries limits like a delegate", or whatever it really is.

**F71. What does a store hold on itself?**
- Location: 7.2: "a.Self() returns a principal for the app's store, holding exactly what that store holds: the store itself, grants given to store:<id>, and delegates the app holds."
- What confused me: what level does "the store itself" give, owner? The level function's sources (2.3) have no "store on itself" source.
- Severity: minor.
- Suggested fix: add it as a source in the 5.4 formula.

**F72. Figure colors have no legend.**
- Location: Figures 2, 4 and 5. Green is used for the refused results ("404: no store mias", "refused: Bea has none on C"), red for the widening path.
- What confused me: at first I read green "refused" as success. Only after Figure 2 did I guess that green means "correct and safe" and red means "more authority than it should have".
- Severity: minor.
- Suggested fix: one line in the Figure 2 caption.

**F73. `{as: 'self'}` is an option to a call that is never shown.**
- Location: 7.3: "acting as S requires writing {as: 'self'}".
- What confused me: which JavaScript call takes this option? I'd like to see one line of actor code.
- Severity: minor.

### Chapter 8: What the design does not do

**F74. A minter test doesn't obviously cover `unsafe` and `reflect`.**
- Location: 8: "The unsafe and reflect packages can bypass unexported fields. A test that lists which packages receive a minter covers the realistic risk, which is a careless change rather than an attack from inside the codebase."
- What confused me: the bullet names one risk (`unsafe`/`reflect`) and then a test for a different one (handing out a minter). I think the meaning is "we accept the `unsafe` risk; the realistic risk is something else, which a test covers", but that took me a while.
- Severity: minor.
- Suggested fix: split into two sentences in that order, and say whether a lint forbids `unsafe` near `access`.

**F75. The motivating features appear only at the very end, and the phase list adds new terms.**
- Location: 8: "and finally the features that motivated the work: apps that let people pair agents, and invitations for people who do not sign up". Also "one authentication function for all doors" and "verbs that declare their effect once".
- What confused me: the header presented the bug class as the motivation. Learning at the end that two features motivated the work changes how I read Chapters 5 to 7 (pairing holders, claims). Permits and minters are not in the phase list, so I don't know when they arrive.
- Severity: minor.
- Suggested fix: mention the two features in the header, and put permits and minters into the phase list.

### Summary and glossary

**F76. Only Chapter 1 has a "Key points" box.**
- Location: the "Key points" box after Figure 1; no other chapter has one, though the Summary looks like a merged set of them.
- Severity: minor.
- Suggested fix: add a short box to each chapter, or drop the one in Chapter 1.

(Glossary gaps are under F1.)

## Order and progression

The overall arc is right and easy to follow: today's model (Chapters 1–2), one concrete bug (3), the conditions behind it with counts (4), the proposed shape (5), how the compiler enforces it (6), where authority may still change hands (7), and what stays unsolved (8). The Today/Proposed badges and the note in the contents rail made it clear at every point whether I was reading about the present or the proposal. Chapter 2 is well scoped: it builds what Chapter 3 needs and little else.

These are the places where the order worked against me:

1. **Forward references in figures.** Figure 3 (in 5.4) uses d2 from 5.5. Figure 4 (in 6.2) uses "binding" and "store C" from 7.3. Figure 2 shows `PersonAs(v.Payer)` before the code that introduces it; this one is harmless because the code follows at once.
2. **Terms that arrive early and are explained late, or never.** "Trusted platform modules" (3, explained in 7.4). "Kernel" (4.3, never). "Reactor" (4.3, defined in 7.1). "Eval" (4.3 and 6.2, never). "Event" (1, never). "Confused deputy" (defined 4.4, used 7.2). "TokenID" (used in 3 as "the token's id", shown in 4.2).
3. **Chapter 2 is missing a step on people and roles.** Chapter 3's bug depends on "admin token acts as a member", which depends on roles, audiences and the meanings of "admin". A section 2.0 "who can sign in, and what roles they have", together with the "five things called admin" box (F9), would make Chapter 3 self-contained. Chapter 3's last inference (F20) would then be one short sentence.
4. **Chapter 5 is the densest chapter by far.** It introduces the four parts, the issuer rule, the delegate fields, limits, meet, the four holder kinds, the level function with chains, audience lowering, a figure, a worked chain and the calculator: about ten new ideas, several of them leaning on F9. I suggest splitting it: Chapter 5 "Grants and delegates" (5.1–5.3) and Chapter 6 "The level function with chains" (5.4–5.5 and the calculator), with a today→proposed mapping table (F35) between them.
5. **A "why" that comes after it was needed.** The reason no decision may depend on the door (any client can set the header) is half-given in 5.1 (F34). The reason for the issuer rule is given well in 5.2, but the formula in 5.4 then drops it (F43).
6. **6.3 claims a result that 6.4 delivers.** "This closes the gap that KernelCodeRight left open" is only true once 6.4 moves the code right into the permit, and even then it depends on a test (F59, F60). Present permits first, or move the sentence.
7. **Self-checks.** Most are good recall checks that I could answer from the text before them. Two taught me something new instead: 2.4 #2 (F15) and, mildly, 4.4 #2, whose answer sketches a fail-closed design the chapter had not described. 3 #1 asks about 403, which the chapter never mentions (F24).
8. **Header promise against Chapter 6/8 reality.** The header says the compiler rejects the bug class; 6.3 and 8 rely on a test for the root-makers. The distinction is fine, but it should be stated where the promise is made.

## What worked

These parts should stay:

- **The bug-first structure.** A real, reproduced bug in Chapter 3, followed by "how many others like it exist" in Chapter 4, gave me a reason to care about every abstraction that followed.
- **The table in Chapter 3.** Three rows (direct 404, through the app 200, `grant.ls` showing `@guest view`) made the bug obvious, and Figure 2 matched it label for label.
- **Showing `platform.go` and `actAs` side by side.** Two functions for the same purpose, one restoring scopes and one not, was the clearest possible demonstration of "easy to get wrong".
- **The level function in 2.3.** `min(max(sources), every ceiling)` as pseudo-code, then the "why max first" paragraph, then a real trace read line by line. The quoted code comment "There is no other branch, so no source can skip a ceiling" stuck with me.
- **Definitions in boxes**, especially principal, ambient authority, fail-open/fail-closed, opaque, monotone and permit. Each one was short and came with a slop example.
- **`CodeRight` as an existing precedent (4.3).** Seeing the technique already working in slop made Chapter 6 believable rather than theoretical, and the note about the lowercase `ok` field was pitched exactly right for a Go beginner.
- **The compiler-output demo in 6.1.** Real `go build` errors are more convincing than any argument. I would keep it and just fix the mapping sentence (F51).
- **6.6 going back to the bug.** Seeing the Chapter 3 code rewritten in two lines, with the same 404 outcome as path A, tied the whole proposal together.
- **The fail-safe default argument in 7.3**, which explicitly calls back to 4.2. Figure 5 is the clearest figure on the page.
- **Chapter 8's honesty.** Stating what the design does not do made me trust the rest more.
- **The calculator.** Once the experiments are fixed (F44, F45, F46), it is the best way to check my understanding of 5.4. The give/cut coloring of the trace lines is very readable.
- **The glossary with section numbers**, even though it needs more entries (F1).
- **Short, plain sentences** almost everywhere. The dense spots listed above stand out because the rest reads so easily.
