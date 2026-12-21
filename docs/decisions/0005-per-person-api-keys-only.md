# 0005. A person's Actual credential is an API key scoped to their budgets

Date: 2026-12-21
Status: accepted

Closes the plan's open question on how a person's Actual credential is
provided.

## Context

Phase 1 built the adapter with two credentials: an Actual server API
key and the server password. The review (#2) pointed out what the
password is in Actual 26.12.0:

- In password mode the server has one user, who owns every budget on
  it. The password opens any budget by changing the sync id: the "one
  master login, separation in code" shape the plan rejects.
- An API key (new in 26.12) is made by a user for chosen budgets. The
  server accepts it on five sync routes only (list, file info,
  download, sync, the encryption key), checks each against the key's
  budgets, and refuses it everywhere else, including upload, reset and
  delete (sync-server 26.12.0, `src/app-sync.ts`,
  `src/util/validate-budget-session.ts`).

## Decision

- The adapter accepts one credential: an API key (`actual_` and 43
  base64url characters). `ActualCredential` has no other kind, and a
  configuration naming any other kind, a password included, is refused
  with a message that says why and what to make instead.
- A person's key is made while signed in as them, scoped to the budgets
  they use through this server.
- Docs (phase 3) say how to make one, and that the key is the person's
  credential: rotating means making a new key and revoking the old.

## Alternatives

- **Keep the password where the server has one person.** It would be
  correct there, but the server can't tell, and a configuration that is
  safe on one deployment and not on another is a trap.
- **Accept both and warn.** A warning is easy to miss, and invariant 1
  is not a warning.

## Consequences

- One person, one key, one or more budgets the server itself limits it
  to: a mistake in this server's mapping can at worst use the wrong
  key, and that key still reaches only its own budgets.
- Changing the server password deletes that user's API keys (sync-server
  `changePassword`): every person on a password-mode server must make a
  new key after it. The docs must say so.
- With OpenID multi-user (later), each person makes keys as themselves;
  nothing here changes.
- The e2e harness still uses the server password, but only to set up
  the test server and make the keys; the adapter never sees it.
