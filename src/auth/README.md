# auth

Turns a request into a principal (a person) or a refusal. One module
per auth mode (`tokens`, `oidc`, `oauth`), all behind one
interface; adding a mode must not change the others.

Knows how to recognise a person, nothing about Actual. A request
matching no one, or more than one, is refused.

- `types.ts`: the interface, `Authenticator`: a request's headers in; a
  principal's id, a refusal (its code for the log, and the 401's
  challenge), "not allowed" or "can't tell now" out; and `HttpAuth`,
  which adds the JSON documents a mode publishes.
- `mode.ts`: what a mode is to the rest of the server, `AuthMode`: its
  name, its own variables, how it is configured and how it is made.
- `modes.ts`: the list of them, the one place that names them all. A new
  mode is a module like `tokens-mode.ts` and an entry there: the settings,
  the table in docs/settings.md and what is refused with which mode follow
  from it. `main.ts` changes only if the mode needs more of the outside
  world than `AuthDeps` has (a file to read, a fetch, a clock).
- `tokens-mode.ts`, `oidc-mode.ts`, `oauth-mode.ts`: the three there are,
  each with its variables. `provider-variables.ts` has those that the last
  two share.
- `tokens-config.ts`: what the `tokens` mode is configured with, and
  what a tokens file must be for the server to start.
- `tokens.ts`: the `tokens` mode, over the tokens file's entries
  ([decision 0011](../../docs/decisions/0011-tokens-as-hashes-in-a-file.md)).
- `tokens-file.ts`: that file's format, and what a token and its hash
  are; the CLI (`src/cli/`) writes with it what the server reads.
- `oidc.ts`: the `oidc` mode
  ([decision 0016](../../docs/decisions/0016-oidc-a-resource-server.md)),
  made of the modules below.
- `provider-keys.ts`: the keys the provider signs with: found, kept, and
  read again when they may have changed.
- `limited-text.ts`: a provider's answer, up to a size.
- `access-token.ts`: a token to its claims, or why not: all that is
  checked of a JWT.
- `claim.ts`: the claims to what the configured one says of who it is, or
  a refusal. Who here that is, the directory says
  (`src/principals/directory.ts`), asked for each token.
- `oidc-sign-in.ts`: signs a person in to a page of this server's own at the
  same provider, by the authorization code flow
  ([decision 0022](../../docs/decisions/0022-the-pages-sessions-and-requests.md)).
  Gives an ID token's claims; no part of the mode, which never sees one.
- `oidc-config.ts`, `secure-url.ts`: what the mode is configured with, and
  what it refuses to start with.
- `oauth.ts`: the `oauth` mode
  ([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md)):
  a token this server made, and whether its connection is still there and
  whose it is. Making them is `src/connections/`'s.
- `resource-metadata.ts`: the document that tells a client who makes the
  tokens, for both modes that have one.
- `bearer.ts`: the one bearer token of a request, and a mode's
  challenges, for any mode whose credential is one.

Over stdio there is no request to recognise: the configuration names
the person (`main.ts`).
