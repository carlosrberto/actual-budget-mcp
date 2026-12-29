# 0045. A `setup` command asks its questions with Clack

Date: 2026-12-29
Status: accepted; the user asked for a command instead of a shell script, able to
edit the principals file too, and left the library to us

## Context

A user on their own computer needs a principals file, a key in a file only they
can read, and an entry in their AI app. By hand that is a block of shell to
paste, JSON to edit and a Sync ID to find, and a mistake in one of them shows
only when the app fails to connect.

## Decision

**`actual-budget-mcp setup` asks for what it needs and tries each answer at
once** (issue #46). Run again, it adds, changes or removes a budget.

- **It takes no arguments.** A key in one would stay in the shell's history and
  show in the list of processes. For the same reason it needs a terminal.
- **A key is tried in a worker,** as on the page where people enroll (0010), and
  the key itself says which budgets it opens.
- **The principals file is the one thing that says what is set up.** A new secret
  goes in a new file, and counts only once the principals file, replaced whole,
  names it. A step cut short changes nothing.
- **It edits one user's budgets,** and leaves the other users in the file as they
  are. It can turn writes on, after a question: whoever has this file already
  decides that (0019).
- **It never edits an AI app's file.** It runs the app's own command, shown first
  and after a yes, or prints what goes in the app's file. Without asking, it only
  looks whether Codex has the server, as Codex replaces one in silence. A mistake in such a file would break the
  user's other servers.
- **Clack draws the questions:** `@clack/prompts`, pinned, in one module behind
  an interface of ours. It has all the kinds of question here, a spinner, and
  streams that a test can give it. It is MIT, and brings four small packages.

## What this costs

Four more packages in a program that handles a key: they see what is typed at
its questions. They load only for `setup`, never in the server. On Ctrl+C during a
spinner, Clack ends the process itself with code 0, which that module corrects.

## Turned down

- **Inquirer:** as able, with about twice the packages.
- **Commander:** it reads arguments and options, and asks nothing. The commands
  here are few, with hardly any options.
- **Node's `readline` alone:** hiding what is typed, lists and editing would be
  ours to write and keep right.
- **A database instead of the file:** the server on a computer reads one small
  file at start, which a person can read and copy.
