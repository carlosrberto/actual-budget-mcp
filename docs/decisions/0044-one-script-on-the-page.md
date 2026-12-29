# 0044. The page runs one script of its own, to copy a value and choose a theme

Date: 2026-12-29
Status: accepted; the user asked for copy buttons and a theme switch

## Context

Connecting an app takes an address and a client ID typed exactly, so the page
should copy them. Only a script can write to the clipboard
([Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText)),
and the page's policy let none run (0022). A theme other than the
system's, kept for the next visit, takes one too, or a cookie and a form.

## Decision

**One script, `/enroll/page.js`, served by this server.** The policy gains
`script-src 'self'` and nothing else: no `'unsafe-inline'`, no other site.

- **It only adds the copy buttons and the theme switch.** Without scripts
  neither is there: one click still selects a value, and the page follows the
  system's theme. A browser gives a clipboard over HTTPS or on this computer
  alone; elsewhere there are no copy buttons. Nothing else on the page may
  need a script.
- **The theme is the one thing it keeps,** in the browser's `localStorage`.
- **It asks nothing of the network,** which `default-src 'none'` refuses it.

## What this costs

Text that got past the escaping could now name a script of this server, but
not write one: a script within the page stays refused, and `nosniff` refuses
any answer that isn't sent as JavaScript, which this file alone is. The
escaping stays the first defence, as in 0022.

## Turned down

- **A hash or a nonce for a script within the page:** more to keep right, for
  the same script.
- **No button:** one click selects a value already, but nothing says so.
