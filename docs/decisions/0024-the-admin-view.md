# 0024. Admins see people, not budgets, and can only take access away or allow writes

Date: 2026-12-22
Status: accepted by default, with the user away; the choices to confirm are
listed on #21. Not built yet: [the plan](../plans/self-service.md)

## Context

Whoever runs the server must be able to see who is enrolled and stop someone
at once, without opening the database by hand. An admin's session is worth
more than anybody's, so it should be able to do little.

## Decision

- **`ACTUAL_ENROLL_ADMINS`** lists who is one, as values of the same claim as
  the rule (0023). It is required: without one nobody could be stopped from
  the page. An admin needn't be enrolled, nor be allowed to enroll.
- **The list shows,** per person: the name the provider gave at their last
  sign-in to the page, their id as in the log, enrolled or disabled, writes on
  or off, and when they enrolled and last changed something. People of the
  principals file are listed by id, as not changed here. Never a key, a budget's
  name or a Sync ID.
- **An admin can** disable, enable and remove a person, and turn their writes
  on or off. An admin can't enroll someone, see or replace a key, or change
  whose a row is.
- **Disabled outlives the key.** A disabled person can remove their key; the
  row stays, empty, so that they can't enroll again until enabled. Removing
  deletes the row: if the rule still allows them, they may come back. The page
  says which is for what.
- **It acts at once.** The person's running worker is stopped, their page
  sessions end, and the next request finds the row as it is. A change being
  made at that moment ends as `write-unconfirmed` (0019).
- **The name shown is a label.** It is never compared with anything. The id
  beside it is what an admin's form sends.
- **Whether someone is an admin is decided at sign-in,** and lasts as long as
  the session, an hour at most. Each action is a log line with both ids.

## Alternatives

- **Commands instead of a page.** They need a shell on the server, and another
  process writing to the database. The `enrollment` command only makes a key
  and a backup.
- **When a person last used the server.** A write for each request, and it
  tells an admin about someone's habits.
- **Asking to sign in again before each action.** Not every provider honours
  it; the session is short instead.

## Consequences

- Whoever manages the claim at the provider can make themselves an admin, and
  then turn writes on. They can't read a budget by it.
- An admin can disable themselves, and still get in to undo it.
- With the provider down nobody can be disabled from the page. Stopping the
  server is what is left.
