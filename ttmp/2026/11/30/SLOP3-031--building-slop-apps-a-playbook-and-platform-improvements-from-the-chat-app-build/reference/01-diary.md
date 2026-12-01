---
Title: Diary
Ticket: SLOP3-031
Status: active
Topics:
    - slop
    - apps
    - agent
    - documentation
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-11-30T20:14:54.500453828-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Goal

<!-- What is the purpose of this reference document? -->

## Context

<!-- Provide background context needed to use this reference -->

## Quick Reference

<!-- Provide copy/paste-ready content, API contracts, or quick-look tables -->

## Usage Examples

<!-- Show how to use this reference in practice -->

## Related

<!-- Link to related documents or resources -->

## Step 1: Ticket set up while the chat app is being built

The user asked for a ticket that studies the SLOP3-030 chat-app build so its experience can become a playbook for building slop apps or show what to improve. The build was already running in a subagent. I created SLOP3-031 with a design doc that states the questions and the method before any findings exist, and asked the builder to keep a running friction log so the evidence is recorded as it happens rather than reconstructed afterwards.

### Prompt Context
**User prompt (verbatim):** "Create a new docmgr ticket, design doc, and keep a detailed fdiary. We'll want to use their experience to write a playbook or figure out if things can be improved"

**Assistant interpretation:** "Their experience" is the chat-app builder's (SLOP3-030). Set up a ticket to analyse that build and turn it into a playbook and an improvement list; keep a detailed diary of this analysis.

**Inferred user intent:** Make the next app cheaper to build, by documenting the path that works and fixing what got in the way.

**Commit (code):** N/A (ticket docs only)

### What I did
- `docmgr ticket create-ticket --ticket SLOP3-031 …`; topic `documentation` added to the vocabulary; design doc 01 and this diary.
- Sent the builder (SLOP3-030) an addition to its task: a "Friction log" section at the end of its diary, one bullet per event (goal, where it looked, whether the docs answered, what it did instead, cost, what would have saved it), including misleading errors quoted exactly and things that worked first time.
- Wrote the design doc's questions (discovery, sufficiency, errors, platform shape, testing, cost) and method (diary and friction log, go-minitrace transcript analysis, commits, the end-to-end run), with findings, playbook and improvements left for when the build reports.
- Confirmed `go-minitrace` is installed (`/home/manuel/go/bin/go-minitrace`).

### Why
- A friction log written during the build is more reliable than a summary written after it; the transcript is the check on both.

### What worked
- N/A yet

### What didn't work
- N/A yet

### What I learned
- One platform constraint is already known from the design: `agent` sessions are per person per store, so the bot runs in the asker's page and writes into shared data.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- Whether the builder's friction log is influenced by being asked for it mid-task (it was told not to change how it builds).

### What should be done in the future
- When SLOP3-030 reports: analyse its transcript with go-minitrace, compare with the friction log, write findings, playbook and ranked improvements.

### Code review instructions
- N/A

### Technical details
- Builder branch: task/slop3-030-chat-app (worktree /home/manuel/code/wesen/slop-worktrees/slop3-030).
