# enrollment

The people who enroll themselves, and the page they do it on
([what it does](../../docs/enrolling.md)). Knows people and pages,
nothing of MCP. Each module takes its clock, random bytes and log as
arguments.

- `database.ts`: opens the SQLite file, updates its schema, and holds the
  lock that keeps any other server away
  ([decision 0020](../../docs/decisions/0020-enrolled-people-in-node-sqlite.md)).
  The only module that imports `node:sqlite`, which a lint rule keeps so,
  and itself loaded only when the page is on. `backupDatabase` copies the
  file while a server uses it, in memory before to disk. `problems.ts` has what can be wrong with it,
  for whoever mustn't load it.
- `people.ts`: the people and each of their budgets, a row each
  ([decision 0042](../../docs/decisions/0042-several-budgets-on-the-page.md)):
  find, enroll, add a budget, give one a new key, rename, remove. Gives plain
  data, the credentials still sealed. Every change is a transaction and one
  revision more of the budget it changes; one that touches what is sealed
  opens that budget's key first, and isn't made when it doesn't open.
- `seal.ts`: a credential sealed to its person, its budget and the budget's
  name, and opened
  ([decision 0021](../../docs/decisions/0021-keys-at-rest-are-sealed.md)).
- `text-seal.ts`: a text that a browser keeps for this server in a cookie.
- `row-seal.ts`: a mark on a row with nothing to hide that lets someone in, so
  that whoever can write to the file can't add or change one
  ([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md)).
- `key-file.ts`: the sealing keys, one a line, each known by its id.
  `place.ts`: whether a file is in the same folder as they are.
- `list.ts`: the enrolled people as one of the directory's lists
  ([decision 0025](../../docs/decisions/0025-the-file-and-the-database-together.md)),
  read at each request. A stored key is opened only as that budget's worker
  starts; each budget's stamp digests all that its seal covers, so that a row
  changed in the file is never served by a worker of the row before, and a
  change to one budget stops that budget's work alone. A row
  whose id isn't made from who it is of is nobody's.
- `open.ts`: all of it as the server starts: what refuses to start, what is
  sealed again, and what is only warned of.
- The page, from the outside in
  ([decision 0022](../../docs/decisions/0022-the-pages-sessions-and-requests.md)):
  - `start-page.ts`, `page.ts`: put it together; the second from what it is
    given, so that a test gives it a fake provider and clock.
  - `router.ts`: a request through its checks to a route, and every answer
    with the same headers. `request-checks.ts` is the checks, as plain
    functions; `refusals.ts` what each refusal is answered with.
  - `sign-in.ts`: the step between "who is this browser?" and what asks it,
    the page or an app that is being connected. A method knows how someone
    proves who they are, and nothing of apps; it ends in `signedIn`, the one
    place that begins a session. Where they were going is a kept request's
    id, never an address. Another way to sign in is a module beside
    `provider-method.ts`.
  - `provider-method.ts`: to the provider and back
    (`../auth/oidc-sign-in.ts`). `pending-sign-in.ts` seals what is
    remembered meanwhile in the visitor's cookie; `cookies.ts` is every
    cookie.
  - Only in the `oauth` mode
    ([decision 0054](../../docs/decisions/0054-the-server-gives-apps-its-own-tokens.md)):
    `connect-app-routes.ts` asks whether to let an app in, and
    `apps-routes.ts` lists the apps someone connected, and those an admin
    added. `page-apps.ts` is all that they use of `../connections/`.
  - `enroll-routes.ts`: a pasted key is checked, one of its budgets picked and
    opened, and only then is anything stored: added to the person's budgets,
    or given to one of them as its new key. Renaming and removing one, and
    leaving. A change to one budget asks the pool for the person again
    (`refresh`), which stops what ran in it and nothing else. `standing.ts` says
    how someone stands here, and so whether any of it is for them. Actual is
    asked through `../principals/budget-checks.ts`.
  - `admin-routes.ts`: the list of people, and what an admin can do to one,
    and writes in each of their budgets
    ([decision 0024](../../docs/decisions/0024-the-admin-view.md)).
  - `rule.ts`: claims to who someone is, whether they may enroll, and
    whether they are an admin
    ([decision 0023](../../docs/decisions/0023-who-may-enroll.md)).
  - `sessions.ts`: who is signed in, and the key they pasted until they pick
    a budget, in memory. `limits.ts`: how much at once, and how often.
  - `links.ts`: the page's paths, as this server and as a browser sees them.
  - `html.ts`, `views/`: the one place text becomes markup, and each page as
    a function from data to it. `views/script.ts` is the one script
    ([decision 0044](../../docs/decisions/0044-one-script-on-the-page.md)), and
    `views/icon.ts` the one picture, the website's logo.
- `config.ts`, `variables.ts`: the settings, and what refuses to start.
  `details.ts` is one of their files: what to type in an AI app, by
  app, with values from files of their own
  ([decisions 0027](../../docs/decisions/0027-connection-details-are-a-list.md)
  and [0031](../../docs/decisions/0031-connection-details-by-client-and-from-files.md)).
