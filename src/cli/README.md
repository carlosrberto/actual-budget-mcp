# cli

The program's commands besides serving, run by `src/index.ts` when the
first argument names one.

## `setup`

Connects a budget to an AI app on this computer, by asking, and changes what it
saved when run again. In `setup/`:

- `setup-command.ts`: the command, as a plain function over what the others give.
- `questions.ts`: what it needs of a terminal, and nothing of how one works.
  `terminal.ts` does it with Clack, and alone knows that library
  ([decision 0045](../../docs/decisions/0045-setup-asks-with-clack.md)).
- `address.ts`: whether an Actual server answers at an address, before a key goes
  there.
- `try-budget.ts`: opens a budget as the server would, asking again for what is
  wrong; `connect.ts`: the questions for a new one; `edit.ts`: a user's list of
  budgets with one added, changed or removed.
- `principals-text.ts`: the principals file with one user's budgets replaced, as
  text; `store.ts`: that file and the secrets' files on the disk.
- `homebrew.ts`: whether this is Homebrew's installation, and its command that an
  upgrade keeps; `node-dir.ts`: the same for the folder of this Node, for `npx`;
  `apps.ts`: how an app starts the server, as a command or as text for its file;
  `add-to-app.ts`: offers them.
- `../setup.ts` wires them to the terminal, the home folder and the workers.

Knows the principals file's format, and tries a key in a worker as the page where
people enroll does; nothing of MCP or HTTP.

## `token`

The only way tokens are administered
([decision 0011](../../docs/decisions/0011-tokens-as-hashes-in-a-file.md)).

- `token-command.ts`: `create`, `list` and `revoke`, as a plain function
  over the file, the known people, a clock and two outputs. A new token
  goes alone to stdout, once; everything else to stderr.
- `locked-file.ts`: a file changed by one process at a time and replaced
  whole.
- `index.ts` wires them to the environment and the terminal.

Knows the tokens file's format (`src/auth/tokens-file.ts`) and the
principals' ids; nothing of MCP, HTTP or Actual.

## `enrollment`

What whoever runs the server does by hand for the people who enroll
themselves.

- `enrollment-command.ts`: `new-key` prints a sealing key, alone on stdout
  ([decision 0021](../../docs/decisions/0021-keys-at-rest-are-sealed.md));
  `new-signing-key` a key that signs tokens, the same way
  ([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md));
  `admin-link [id]` a link that makes the first admin, or a new passkey for an
  admin, in one row beside a running server
  ([decision 0055](../../docs/decisions/0055-people-sign-in-with-a-passkey.md));
  `backup <path>` copies the database to a new file while a server may be
  using it, and never into the folder of either key.
- `enrollment.ts` wires them to the environment and the terminal.

Knows nothing of who is enrolled, and never opens a sealed key.

## `health`

`health.ts` asks the server its environment describes for `/health`,
from the same machine, and exits 0 if it answers. It is the image's
health check, as the image has no `curl`. It says nothing when all is
well, and reads no file.
