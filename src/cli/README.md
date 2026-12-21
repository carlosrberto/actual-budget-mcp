# cli

The `token` command, the only way tokens are administered
([decision 0011](../../docs/decisions/0011-tokens-as-hashes-in-a-file.md)).
`src/index.ts` runs it when the program's first argument is `token`.

- `token-command.ts`: `create`, `list` and `revoke`, as a plain function
  over the file, the known people, a clock and two outputs. A new token
  goes alone to stdout, once; everything else to stderr.
- `locked-file.ts`: a file changed by one process at a time and replaced
  whole.
- `index.ts` wires them to the environment and the terminal.

Knows the tokens file's format (`src/auth/tokens-file.ts`) and the
principals' ids; nothing of MCP, HTTP or Actual.
