# Committing

What is checked in a commit, for whoever works on the server. The rules for
a message are in [AGENTS.md](../AGENTS.md#working-rules), and as code in
`commitlint.config.ts` and `scripts/commit-message.ts`.

`pnpm install` turns on two git hooks (`.husky/`):

- **`pre-commit`** runs `pnpm lint`'s script over the folder as it is, not
  over what is staged: a file that isn't in the commit can refuse it, and a
  fix that wasn't staged can hide an error. CI lints the commit itself.
- **`commit-msg`** checks the message.

Git runs neither for a revert, a cherry-pick, or what a rebase picks or
squashes, unless you reword it or finish it by hand after a conflict (git
2.56.1). A merge runs `commit-msg` alone.

The `commits` workflow checks the messages of all the new commits, those
too, on pull requests and on `main`. To do the same for a branch:

```
pnpm exec commitlint --from origin/main --verbose
```

## The message

The rules, the same in the hook and in the workflow:

- **Refused:** a subject that isn't `type: summary` or
  `type(scope): summary`, with one of the types in the error; a line that
  starts with `Co-Authored-By:`; a paragraph that starts with "Generated
  with", after an emoji or not. Inside a sentence, a list or an indented
  example, the same words pass.
- **Only a warning:** a subject over 72 characters, a capital, a final
  period.
- **Passes:** what git writes itself (`fixup!`, `squash!`, `amend!`, a
  revert, a merge), and two exact `Co-authored-by` lines, which GitHub adds
  when it squashes a bot's pull request: this repository's app's and GitHub
  Actions'.

## Merging by squash

The pull request's title and description become the commit, and nothing
checks them until they are on `main`, where they can't be changed. Whoever
merges reads them first: release-please leaves a title without a type out of
the changelog. GitHub also adds a `Co-authored-by` line for each other
author; delete a person's in the merge box. A person's pull request is
better rebased, as its commits were checked.

## What husky changes

It sets git's `core.hooksPath` to `.husky/_`, for the clone and all its
worktrees:

- **Your own hooks stop running in this clone,** those in `.git/hooks` and
  those of a global `core.hooksPath`.
- **A worktree without its own `pnpm install` has no hooks,** and commits
  without checks.
- **Off:** `git config --unset core.hooksPath`. `pnpm install` and `pnpm
  pack` turn them on again, unless `HUSKY=0` is in the environment. While it
  is, the hooks that are on don't check anything either.
- **On again:** `pnpm exec husky`, as `pnpm install` does nothing when it is
  up to date.

The hooks need Node 22.12 or newer in the `PATH`, or they refuse the commit.
For a git app that doesn't find it, set the `PATH` in
`~/.config/husky/init.sh`.
