# auth

Turns a request into a principal (a person) or a refusal. One module
per auth mode (`tokens`, `oidc`), all behind one
interface; adding a mode must not change the others.

Knows how to recognise a person, nothing about Actual. A request
matching no one, or more than one, is refused.

- `types.ts`: the interface, `Authenticator`: a request's headers in; a
  principal's id, a refusal (its code for the log, and the 401's
  challenge), "not allowed" or "can't tell now" out; and `HttpAuth`,
  which adds the JSON documents a mode publishes.
- `index.ts`: the modes, in one place: what each is configured with, and
  `createAuth`, which makes it. A new mode is a module, a case here and
  an entry of `AUTH_MODES` in `src/config.ts`; the transport doesn't
  change. `main.ts` does only if the mode needs more of the outside
  world than `AuthDeps` has (a file to read, a fetch, a clock).
- `tokens-config.ts`: what the `tokens` mode is configured with, and
  what a tokens file must be for the server to start.
- `tokens.ts`: the `tokens` mode, over the tokens file's entries
  ([decision 0011](../../docs/decisions/0011-tokens-as-hashes-in-a-file.md)).
- `tokens-file.ts`: that file's format, and what a token and its hash
  are; the CLI (`src/cli/`) writes with it what the server reads.
- `oidc.ts`: the `oidc` mode
  ([decision 0016](../../docs/decisions/0016-oidc-a-resource-server.md)),
  made of the three below; and the document that tells a client where to
  sign in.
- `provider-keys.ts`: the keys the provider signs with: found, kept, and
  read again when they may have changed.
- `access-token.ts`: a token to its claims, or why not: all that is
  checked of a JWT.
- `claim.ts`: the claims to one person, or a refusal.
- `oidc-config.ts`, `secure-url.ts`: what the mode is configured with, and
  what it refuses to start with.
- `bearer.ts`: the one bearer token of a request, and a mode's
  challenges, for any mode whose credential is one.

Over stdio there is no request to recognise: the configuration names
the person (`main.ts`).
