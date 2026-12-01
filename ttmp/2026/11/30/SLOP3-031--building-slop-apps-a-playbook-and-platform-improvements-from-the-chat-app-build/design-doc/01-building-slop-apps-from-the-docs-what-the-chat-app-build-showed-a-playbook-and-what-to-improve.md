---
Title: 'Building slop apps from the docs: what the chat-app build showed, a playbook, and what to improve'
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - agent
    - documentation
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "An agent built a multi-participant chat app with an @llm bot (SLOP3-030) from slop's help pages. This document studies that build as evidence: where the documentation answered the builder, where it had to read source or guess, which errors misled it, and which platform limits shaped the design. From that it derives a playbook for building slop apps and a ranked list of documentation and platform improvements."
LastUpdated: 2026-11-30T20:14:47.445361383-05:00
WhatFor: "Writing the slop app-building playbook; deciding which docs, examples, error messages and platform features to improve"
WhenToUse: "Before writing a new slop app or a help page about app building; when prioritizing developer-experience work"
---

# Building slop apps from the docs: what the chat-app build showed, a playbook, and what to improve

## Executive Summary

<!-- Provide a high-level overview of the design proposal -->

## Problem Statement

<!-- Describe the problem this design addresses -->

## Proposed Solution

<!-- Describe the proposed solution in detail -->

## Design Decisions

<!-- Document key design decisions and rationale -->

## Alternatives Considered

<!-- List alternative approaches that were considered and why they were rejected -->

## Implementation Plan

<!-- Outline the steps to implement this design -->

## Open Questions

<!-- List any unresolved questions or concerns -->

## References

<!-- Link to related documents, RFCs, or external resources -->

# Building slop apps from the docs

slop apps are a page (HTML and JavaScript), an `app.json` manifest that declares capabilities, optional actors (server code), and rules that decide who may read and write the app's data. Someone building an app learns all of this from the help pages (`slop help …`, `pkg/doc/topics`) and the example apps in `apps/`. Whether that material is enough is an empirical question, and the SLOP3-030 chat app gives a concrete case to answer it with.

In SLOP3-030 an agent with no prior knowledge of the app model was asked to build "a simple multi-participant chat with a llm chat bot you can address with @llm, use the 'agent' framework. allow the people joining to set their name", with access through invite links that stop after a number of uses. The task touches most of what an app author meets: the manifest, the page runtime, the document database and its rules, live updates, the `agent` capability and its billing, guests, invites, and testing against a server with a fake model. This document uses that build as evidence.

> [!summary]
> - **Evidence:** the builder's diary and its running friction log (SLOP3-030 `reference/`), its full transcript analysed with go-minitrace (help pages read, source files opened, failed attempts), the commits, and the end-to-end test.
> - **Outputs:** a playbook for building a slop app (the order of steps, the decisions, the checks), and a ranked list of improvements to help pages, examples, error messages and the platform.
> - **Status:** the build is running; sections 3 to 6 are filled in when it reports.

## 1. Questions

1. **Discovery.** Which help pages and examples did the builder read, in what order, and which did it never find? Did `slop help` lead it to the right page, or did it search the source tree?
2. **Sufficiency.** For each decision (manifest, data layout, rules, live updates, agent sessions, names for guests, testing), did the documentation answer it, partly answer it, or not at all? What did the builder do instead?
3. **Errors.** Which error messages did it meet, and did each one say what was wrong and what to do (the `fix` line convention)? Quote the misleading ones.
4. **Platform shape.** Which limits of the platform forced design choices? Known candidate: `agent` sessions belong to one person, so a shared bot must run in the asking person's page and write its answer into shared data, which lets a participant forge a bot message. Are there others (rules that cannot express "own documents", no server-side agent for a store, guest identity tied to a cookie)?
5. **Testing.** How hard was it to test an app end to end (a local server, `--llm fake`, logging a CLI in, invites, two browsers)? What would a harness or recipe save?
6. **Cost.** Roughly how many tool calls and how much time went to learning versus building?

## 2. Method

| Evidence | Where | What it gives |
| --- | --- | --- |
| Builder diary and friction log | SLOP3-030 `reference/01-diary-building-the-chat-app.md` (or as created) | the builder's own account, one friction bullet per event, written as it happened |
| Transcript | the builder's Claude Code transcript (JSONL), analysed with `go-minitrace` and the transcript-doc-friction-analysis queries (`doc-consumption`, `source-probes`, `failure-triage`, `episodes`) | what it actually read and ran, independent of its own account |
| Code and commits | branch `task/slop3-030-chat-app` | what the app needed, file by file |
| End-to-end run | SLOP3-030 `scripts/` | whether the invite, names, live updates and `@llm` worked as built |

The two accounts are compared: where the friction log and the transcript disagree (a page it says it read but never opened, or source it read and did not mention), the transcript is taken as the record. The analysis scripts and their outputs go in this ticket's `scripts/`.

## 3. Findings

*To be written from the evidence.*

## 4. The playbook

*To be written: the steps of building a slop app in the order that works, with the decisions and checks at each step, and pointers to the help pages that answer them.*

## 5. Improvements, ranked

*To be written: documentation, examples, error messages, tooling and platform changes, each with the evidence that motivates it and its cost.*

## 6. Open questions

*To be written.*
