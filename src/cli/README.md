# cli

The program's commands besides serving, run by `src/index.ts` when the
first argument names one.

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
  `backup <path>` copies the database to a new file while a server may be
  using it, and never into the sealing key's folder.
- `enrollment.ts` wires them to the environment and the terminal.

Knows nothing of who is enrolled, and never opens a sealed key.

## `health`

`health.ts` asks the server its environment describes for `/health`,
from the same machine, and exits 0 if it answers. It is the image's
health check, as the image has no `curl`. It says nothing when all is
well, and reads no file.
