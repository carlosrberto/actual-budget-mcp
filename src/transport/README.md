# transport

Speaks MCP to the client: stdio, or Streamable HTTP. Every
request goes the whole path, in order: `auth/` turns it into a
principal or a refusal, `principals/` maps that principal to its
credential and budgets (or refuses it), and only then does the
principal's worker run the tool from `tools/`. No shortcut from auth
to tools.

Knows MCP, nothing about people or Actual.

- `mcp-server.ts` builds an MCP server from the tool registry: each
  tool's schemas and hints, its answer as structured content and the
  same JSON as text, a `ToolFailure` as an `isError` result with its
  code and message. It logs tool, outcome and duration, never
  arguments or answers.
- `icon.ts`: the logo, which goes out with the server's name.
- `sdk-logger.ts`: the logger always passed to the SDK, whose default
  writes `debug` to stdout.
- `stdio.ts` serves it over stdio with the SDK's `serveStdio`, which
  serves both the 2025 protocol and 2026-07-28.
- `http.ts` serves it over HTTP, stateless, on `/mcp`
  ([decision 0012](../../docs/decisions/0012-stateless-http-on-node-http.md)):
  checks `Host`, `Origin` and the path, asks the `access` it is given
  who may go on, and only then lets the SDK's handler read the body.

- `pages.ts`: pages for a browser under one path, when the server is given
  any (`src/enrollment/`): a request as plain data in, an answer out. They
  are asked after the `Host` and `Origin` checks, and everything else about
  who may ask is theirs.
- `handed-over.ts`: requests that something else answers whole, when the
  server is given it (`src/connections/`, which makes tokens): which ones,
  and the handler. They are asked after the `Host` and `Origin` checks.
- `answer.ts`: how a request whose body nobody used is answered.

The checks of `http.ts`, in order; the first that fails is the answer:

```mermaid
flowchart TD
    R[request] --> H{Host allowed?}
    H -- no --> E1[403]
    H -- yes --> O{Origin absent or allowed?}
    O -- no --> E2[403]
    O -- yes --> G{path is the pages'?}
    G -- yes --> E9[the pages answer]
    G -- no --> X{one that is handed over?}
    X -- yes --> E10[the maker of tokens answers]
    X -- no --> P{path is /mcp?}
    P -- no --> D{GET of /health, or of a document the auth mode publishes?}
    D -- yes --> E3[200, the document]
    D -- no --> E4[404, not logged]
    P -- yes --> A{access: who is it?}
    A -- refused --> E5[401 and a challenge]
    A -- forbidden --> E6[403]
    A -- can't tell --> E7[503]
    A -- allowed --> T[remove the token from the request]
    T --> S{declared size within 256 KiB?}
    S -- no --> E8[413]
    S -- yes --> K[the person's SDK handler reads the body]
```

- `Host`, then `Origin`: 403 if not allowed. No `Origin` is fine: most
  clients that aren't a browser send none. One is allowed by the
  server's own names, or by itself
  ([decision 0017](../../docs/decisions/0017-origins-have-their-own-setting.md)).
  `/token` and `/revoke` take any: an app in a browser calls them from its
  own site, and no cookie counts there.
- The path: anything but `/mcp` is a 404, the one refusal not logged,
  unless it is a `GET` of a document the auth mode publishes, or of
  `/health` (`paths.ts`), which says only that the server answers.
- `access`: 401 with the mode's challenge for no good credential, 403
  for someone not allowed, 503 when it can't tell.
- The token is then removed from the request, and a body that declares
  more than 256 KiB is a 413. The SDK's handler stops one that didn't
  declare its size, and answers what isn't MCP (400, 405, 406, 415).

Over HTTP, `src/http-access.ts` is that `access`: the auth mode, then
the pool, then one handler per person over their budgets' sources.

Over stdio there is one person and no auth mode: `main.ts` takes
the principal from the configuration, asks the pool (`principals/`) for
their sources, and wires them in; the log it hands the server names that
principal.
