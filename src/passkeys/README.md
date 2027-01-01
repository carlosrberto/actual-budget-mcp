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
- `kept-in.ts`: the password manager or device a passkey is in, by name, for its
  person to read.

The tests use a device in software (`../testing/authenticator.ts`), with real
keys and signatures.
