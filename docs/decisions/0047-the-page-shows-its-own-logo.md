# 0047. The page shows its own logo, and one sign-in page suits everyone

Date: 2026-12-29
Status: accepted; the user asked for both. Refines what
[0022](0022-the-pages-sessions-and-requests.md) and
[0044](0044-one-script-on-the-page.md) say of the page's policy

## Context

The page where people sign in was written for someone new, with the steps to
connect a first budget. It is also where people come back to add a budget, copy
what an app needs or manage users, and the server can't tell which until they
sign in. The browser's tab had no icon, as the page's policy refused every
picture.

## Decision

**The sign-in page says what suits both,** in one box, with no steps. The steps
come after it, for whoever has no budget yet: the key, the budget, connected.

**One picture, `/enroll/icon.svg`, served by this server:** the website's logo,
in the tab and beside the server's name. The policy gains `img-src 'self'`.

## What this costs

Text that got past the escaping could now show a picture of this server, which
has only this one. Another site's stays refused, so a picture can't tell anyone
that the page was opened, nor carry anything out in its address.

## Turned down

- **The logo within the page,** as SVG or a `data:` address: the tab's icon would
  need `img-src data:`, which allows any picture written in the page.
- **Remembering who was here** in a cookie, to greet them otherwise: something
  more to keep about people, for a sentence.
