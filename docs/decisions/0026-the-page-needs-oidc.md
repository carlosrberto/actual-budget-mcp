# 0026. The page needs the `oidc` mode; `tokens` stays with the command

Date: 2026-12-22
Status: accepted by default, with the user away; the choices to confirm are
listed on #21. Not built yet: [the plan](../plans/self-service.md)

## Context

In the `tokens` mode there is no provider: nothing knows who a browser belongs
to until they have a token. The page could issue tokens, or not exist.

## Decision

- **`tokens` gets no page.** `ACTUAL_ENROLL_` variables with it refuse to start,
  with a message that names the mode the page needs.
- **`tokens` works as before,** with the principals file and the `token` command
  (0011).
- **The page is not an auth mode.** It is a module beside them, which asks the
  `oidc` mode for its issuer, keys and claim. A later mode that can sign a
  browser in could offer it the same.

## Alternatives

- **A page that gives a signed-in person a token of ours,** for clients that
  can only send a fixed header. It needs a provider all the same, so both modes
  at once, and 0011 keeps HTTP from ever making a token. It can come later, as
  a decision of its own.
- **A page opened with a token or a one-time code.** Whoever runs the server
  would be handing out secrets again, which is what the page removes.

## Consequences

- A deployment without a provider adds people by hand.
- A client that can't sign in needs a deployment in the `tokens` mode.
