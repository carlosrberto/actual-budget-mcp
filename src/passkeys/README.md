# passkeys

The accounts of people who sign in to this server itself, with a passkey, and
what lets them in. Knows accounts, passkeys, recovery codes and links. Doesn't
know the page, the apps people connect, or anything of Actual. Built on
[storage](../storage/README.md), and never imports
[enrollment](../enrollment/README.md) or
[connections](../connections/README.md): a lint rule keeps it so.

- `webauthn.ts`: what a browser is asked, and whether its answer is good.
  **The only module that imports `@simplewebauthn/server`,** which a lint rule
  keeps so. What was read of it is said there: read it again before an update.
- What is kept:
  - `tables.ts`: its tables in the database.
  - `accounts.ts`: accounts, and the passkeys that open each. Each row is
    checked against its seal (`../storage/sealed-table.ts`) as it is read, and
    one that isn't whole isn't there.
  - `codes.ts`: recovery codes, by a slow hash. It says what a leaked backup
    allows.
  - `links.ts`: the links that let someone make a passkey, by hash.
  - `provider-links.ts`: which account someone opens by signing in at the
    provider, where they can do both; and whether the server's rule allowed
    them when they last did. The rule itself is the page's
    (`../enrollment/rule.ts`): its answer is kept here because the row goes with
    the account, and is checked and sealed again with the accounts' rows, all or
    nothing.
  - `kept.ts`: all of them, over one database.
- `asked.ts`: what a browser was asked, kept in its own form and bound to it;
  only which were answered is in memory.
- `browser-name.ts`: what a new passkey is called, until its person names it.
- `kept-in.ts`: the password manager or device a passkey is in, by name, for its
  person to read.

The tests use a device in software (`../testing/authenticator.ts`), with real
keys and signatures.
