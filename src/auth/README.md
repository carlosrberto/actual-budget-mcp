# auth

Turns a request into a principal (a person) or a refusal. One module
per auth mode (`stdio`, `tokens`, `oidc`, ...), all behind one
interface; adding a mode must not change the others.

Knows how to recognise a person, nothing about Actual. A request
matching no one, or more than one, is refused.

- `types.ts`: the interface, `Authenticator`: a request's headers in; a
  principal's id, a refusal (its code for the log, and the 401's
  challenge) or "can't tell now" out.
- `tokens.ts`: the `tokens` mode, over the tokens file's entries
  ([decision 0011](../../docs/decisions/0011-tokens-as-hashes-in-a-file.md)).
- `tokens-file.ts`: that file's format, and what a token and its hash
  are; the CLI (`src/cli/`) writes with it what the server reads.
- `bearer.ts`: the one bearer token of a request, and the challenges,
  for any mode whose credential is one.

Over stdio there is no request to recognise: the configuration names
the person (`main.ts`).
