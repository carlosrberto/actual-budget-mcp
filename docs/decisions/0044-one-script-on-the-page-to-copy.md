# 0044. The page runs one script of its own, to copy a value

Date: 2026-12-29
Status: accepted; the user asked for a copy button

## Context

Connecting an app takes an address and a client ID typed exactly, so the page
should copy them. Only a script can write to the clipboard
([Clipboard API](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard/writeText)),
and the page's policy let none run (0022).

## Decision

**One script, `/enroll/copy.js`, served by this server.** The policy gains
`script-src 'self'` and nothing else: no `'unsafe-inline'`, no other site.

- **It only adds the Copy buttons.** Without scripts, or without a clipboard
  (a browser gives one over HTTPS or on this computer alone), there is no
  button, and one click still selects the value. Nothing else on the page may
  need a script.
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
