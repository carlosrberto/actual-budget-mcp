# 0027. What a client needs to connect is a list from a file, shown once enrolled

Date: 2026-12-22
Status: accepted; taken by default, and confirmed by the user on #21
The list's shape and its secrecy as a whole superseded by
[0031](0031-connection-details-by-client-and-from-files.md): grouped by AI
client, and a value may be in a file of its own.

## Context

With a provider that doesn't let clients register themselves, each person
types a client ID, and maybe a secret, into their AI client. Whoever runs the
server has been sending them by hand. The server doesn't know these values: it
only verifies tokens (0016), and what is needed differs by provider and client.

## Decision

- **`ACTUAL_ENROLL_DETAILS_FILE`,** optional: JSON, strict, a list of
  `{ "label", "value", "secret"? }`. The page shows them in order, as text,
  under the server's address, which it knows. It attaches no meaning to any.
- **It is a secret as a whole.** Read once at start, never logged; an error
  names the entry's place in the list, not its text.
- **Shown only to someone signed in who is enrolled and not disabled,** or who
  is in the principals file. One marked `secret` is behind a "show" that needs
  no script (`<details>`), against somebody looking over a shoulder.
- **It isn't the page's own client.** `ACTUAL_ENROLL_CLIENT_ID` and its secret
  are the server's, and are never shown.

## Alternatives

- **Settings named client ID and client secret.** They fit two providers of
  today, and not a note such as "choose Advanced first".
- **Registering a client per person at the provider.** Each provider has its own
  way, and the server would hold a credential to administer it.
- **Markdown or HTML.** Text to sanitize, for a few values.

## Consequences

- A client secret given to several people is known to all of them. It
  identifies the application, never the person: a budget still takes that
  person's own sign-in.
- Changing the file takes a restart, and doesn't reach clients already set up.
