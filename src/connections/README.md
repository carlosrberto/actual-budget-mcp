# connections

The apps people connect, and the tokens this server gives them, in the `oauth`
mode
([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md)).
Knows apps, codes, tokens and connections. Doesn't know how someone signed in:
it is told who a person is, and that they allowed an app. Nor anything of MCP,
or of Actual. Built on [storage](../storage/README.md), and never imports
[enrollment](../enrollment/README.md), which uses it: a lint rule keeps it so.

```mermaid
flowchart LR
    R["/authorize, /token, /revoke"] --> S["authorization-server.ts"]
    S <--> L["oidc-provider"]
    L --> A["storage.ts:<br/>its adapter"]
    A --> M["expiring.ts:<br/>codes"]
    S --> W["waiting-requests.ts:<br/>in the browser's cookie"]
    A --> F["app-finder.ts"]
    A --> H["held-writes.ts"]
    H --> C["connections.ts"]
    F --> D["app-rows.ts"]
    F --> G["careful-fetch.ts"]
    C --> DB[("the database")]
    D --> DB
    T["../auth/oauth.ts:<br/>each request to /mcp"] --> C
```

- `terms.ts`: the scope, and how long each thing lasts.
- What is kept:
  - `tables.ts`: its tables in the database.
  - `connections.ts`: connections and their refresh tokens, by hash. Each row
    is checked against its seal (`../storage/row-seal.ts`) as it is read, and
    one that isn't whole isn't there. Which of the tokens that replaced one goes
    on is decided here, and `stolen-tokens.test.ts` has each way it can go.
  - `app-rows.ts`: the apps an admin added, and the copies of apps' documents.
  - `kept.ts`: both, over one database, and what is removed as time goes by.
  - `expiring.ts`: what is only in memory, for a while and up to a number.
  - `waiting-requests.ts`: the requests that wait for their person, in the
    person's browser: nothing a stranger asks for is kept here.
- `holder.ts`: whose a connection is now: the same person, by id and by who
  they are at the provider.
- Apps:
  - `apps.ts`: what an app is, what it is called, and where it may be sent
    back to.
  - `document.ts`: what may be the address of an app's document, and what one
    says.
  - `careful-fetch.ts`, `name-lookup.ts`, `public-address.ts`: reads a document
    at an address that a stranger gave.
  - `app-finder.ts`: a client ID to its app, by the copy or, only for someone
    who connects it, by reading it.
- Making tokens:
  - `authorization-server.ts`: oidc-provider, and all that is around it. **The
    only module that imports it,** which a lint rule keeps so. Its interface is
    a request to answer, and a person who allows or refuses an app.
  - `storage.ts`: what the library keeps its things in, made of the modules
    above. Knows its shapes, and doesn't import it.
  - `held-writes.ts`: a request's writes, all kept before its answer or none.
  - `authorization-query.ts`: what an app asks, as the library is given it.
  - `signing-key.ts`: the key that signs, and a new one.
  - `addresses.ts`, `metadata.ts`: where each part is, and what the server says
    of itself.
- `start.ts`: puts it together. Loaded, with oidc-provider, only in its mode.

What a client can't be told now is an error that ends as a 503. It is never an
`invalid_grant` or an `invalid_client`, at which an app throws its tokens away.
The tests run it over HTTP and a real database file
(`../testing/connected-app.ts`), with a database that can be made to fail.
