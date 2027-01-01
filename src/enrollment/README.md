# enrollment

The people who enroll themselves, and the page they do it on
([what it does](../../docs/enrolling.md)). Knows people and pages,
nothing of MCP. Each module takes its clock, random bytes and log as
arguments.

The database, its keys and its seals are in [storage](../storage/README.md),
and the apps people connect in [connections](../connections/README.md). This
folder uses both, and neither knows it.

- `migrations.ts`: the tables of people and budgets, and the order in which
  every layer's tables came into the database.
- `people.ts`: the people and each of their budgets, a row each
  ([decision 0042](../../docs/decisions/0042-several-budgets-on-the-page.md)):
  find, enroll, add a budget, give one a new key, rename, remove. Gives plain
  data, the credentials still sealed. Every change is a transaction and one
  revision more of the budget it changes; one that touches what is sealed
  opens that budget's key first, and isn't made when it doesn't open.
- `seal.ts`: a credential sealed to its person, its budget and the budget's
  name, and opened
  ([decision 0021](../../docs/decisions/0021-keys-at-rest-are-sealed.md)).
- `place.ts`: whether a file is in the same folder as the sealing keys.
- `list.ts`: the enrolled people as one of the directory's lists
  ([decision 0025](../../docs/decisions/0025-the-file-and-the-database-together.md)),
  read at each request. A stored key is opened only as that budget's worker
  starts; each budget's stamp digests all that its seal covers, so that a row
  changed in the file is never served by a worker of the row before, and a
  change to one budget stops that budget's work alone. A row
  whose id isn't made from who it is of is nobody's.
- `open.ts`: all of it as the server starts: the database, its keys, and what is
  sealed again. `make-ready.ts` is what a start then does with the people it
  finds: who gets an account, what refuses to start, and what is only warned of.
- `admin-link.ts`: the link that the `enrollment admin-link` command makes
  beside a running server.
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
  - `provider-method.ts`: signing in at the provider. `provider-trip.ts` is the
    way there and back (`../auth/oidc-sign-in.ts`), and `pending-sign-in.ts`
    seals what the browser went for, in its cookie; `../cookies.ts` is every
    cookie.
  - Only where people sign in to this server itself, over
    [passkeys](../passkeys/README.md):
    - `start-passkeys-page.ts` puts the page together, as `start-page.ts` does
      with a provider.
    - `passkey-asking.ts`: what a browser is asked, in the page's form, and the
      cookie that binds it to this browser.
    - `passkey-method.ts`: signing in, a method beside `provider-method.ts`.
    - `passkey-checks.ts`: whether an answer is good: whose passkey it is from,
      or what to keep of a new one.
    - `recover-routes.ts`: from a recovery code to a new passkey.
    - `all-or-nothing.ts`: a transaction that a refusal undoes.
    - `confirm-routes.ts`: asks someone signed in for their passkey again,
      before they let someone in or do what can't be undone, unless they used it
      in the last five minutes. `back.ts` is where they go back to.
    - `sent-forms.ts`: forms that do what they are for once, though the page
      they answered with is loaded again.
    - `account-log.ts`: the log's line for a change to an account.
    - `account-holders.ts`: what an account says of its person at each request.
    - `sign-in-options-routes.ts`: their own passkeys and recovery codes, and the
      account at the provider, where there is one.
    - Where they also sign in at a provider
      ([decision
      0055](../../docs/decisions/0055-people-sign-in-with-a-passkey.md)):
      - `start-both-page.ts` adds the provider to what `start-passkeys-page.ts`
        puts together.
      - `provider-accounts.ts`: which account a sign-in there opens, and linking
        and unlinking one, each in a transaction.
      - `in-file.ts`: whether the principals file says anything of someone.
      - `provider-routes.ts`: the trips there, to sign in, to link an account or
        to confirm it is them. An answer is good only for what it was asked for.
    - `users-routes.ts`: the admin's view, in place of that of
      `admin-routes.ts`: everyone with an account, invitations, admins, and a
      link for someone who can't sign in. `account-people.ts` is what an admin
      does to an account and to what its person enrolled, in one transaction;
      an admin who can sign in always stays.
    - `join-routes.ts`: from a link to a passkey and the recovery codes. What a
      link gives, and the link's end, are one transaction.
    - `account-holders.ts`: what an account says of its person now. Whether
      they are an admin is read at each request.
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
  - `visitor.ts`: someone signed in, as the rule or their account says, and what
    only their session knows. `rule.ts`: claims to who someone is, whether they
    may enroll, and
    whether they are an admin
    ([decision 0023](../../docs/decisions/0023-who-may-enroll.md)).
  - `sessions.ts`: who is signed in, and the key they pasted until they pick
    a budget, in memory. `check-limits.ts`: how many pasted keys are checked
    at once, and how often for one person.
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
