# 0055. People sign in to this server itself, with a passkey

Date: 2027-01-01
Status: accepted; the design and its choices were confirmed in issue #62.
Supersedes "the page needs a provider", which [0026](0026-the-page-needs-oidc.md)
and [0054](0054-the-server-gives-apps-its-own-tokens.md) take as given, for the
`oauth` mode

## Context

Since [0054](0054-the-server-gives-apps-its-own-tokens.md) this server gives apps
its own tokens, and a provider only says who someone is. For a household, running
a provider for that alone is most of the work of the setup, and most of what can
be set up wrong.

Saying who someone is means keeping accounts, and a way back in for whoever loses
theirs. A mistake there lets someone into a budget.

Read for this, at the versions used:

- **WebAuthn Level 3:** 7.1 and 7.2, what a server checks of a new passkey and of
  an answer; 6.1.1, a counter that may stay at 0 for a passkey that is synced;
  14.6.2 and 14.6.3, what a server gives away about who has an account.
- **@simplewebauthn/server 14.2.1,** its source: it checks all of those but
  whether a challenge was used before, and whose the passkey is, which are ours.

## Decision

**`ACTUAL_ENROLL_SIGN_IN=passkeys`,** in the `oauth` mode: no provider, no
password, and accounts of this server's own. The default, `provider`, is as it
was.

**Passkeys only.** A password is what gets guessed, reused and typed on the wrong
page. A passkey works at one address alone. User verification is required, so a
device somebody finds isn't enough.

**The library is behind one module,** pinned exactly, which a lint rule keeps.
Nothing of it runs in the browser: the page's own script has the few lines that
are needed ([0044](0044-one-script-on-the-page.md)).

**An account is a person like any other.** Who they are is an issuer no provider
can have, `passkey`, and 128 random bits. So their id, the seal of their Actual
key and their apps work as for anyone else, and nothing but the sign-in knows
which it is. An account says nothing of a budget: it is there before one, and
after the last is removed.

**Nobody can open an account by themselves.** Each comes from a link:

| link | who makes it | good for | gives |
| --- | --- | --- | --- |
| the first admin | the command, while there is no admin | an hour | an account, as an admin |
| an invitation | an admin | a day | an account |
| a reset | an admin | a day | a new passkey for someone; all they had goes |
| a new passkey for an admin | the command | an hour | a new passkey; all they had stays |

- **Its secret is after the `#`,** which no browser sends, so no proxy's log has
  it. Only its SHA-256 is kept.
- **A browser may keep the whole address on disk,** in its history and in what it
  restores its tabs from. The page takes the secret off the address and out of the
  tab's history, and can't reach those files. What protects a link is that it works
  once, and for a while. It isn't bound to the first browser that opens it: people
  open one on a device and finish on another.
- **Opening it uses nothing up.** Programs open links before people do. It is
  used in the transaction that keeps the passkey.
- **The command needs the server's own files,** sealing key included: whoever can
  run it could already open every budget.
- **The links an admin made end with their role.**

**A challenge is kept by the browser, not here.** It is sealed in the page's form,
with what it is for, and bound to the browser by a cookie. Anyone can ask for the
sign-in page, and with challenges in memory a flood of them would push out those
of people signing in. What is in memory is which were used, and an answer counts
as used only once its signature is good: so a stranger can't fill that either.

**It is good for ten minutes, and the page asks no device after about five,** as
someone may take the rest to answer: a passkey would be made that this server
doesn't take, and stay in their device. The form still says what it was for, for a
day, in the same browser, so the page asks anew and nobody starts again.

**The binding is what stops a forged sign-in:** without it, someone could have
another person's browser send an answer of their own, and that person would add
their Actual key to a stranger's account.

**Recovery codes:** eight for each person, each good once, for a new passkey and
nothing else.

- **60 random bits and a slow hash** (scrypt), as people copy them by hand. One
  salt for the database: a code says nothing of whose it is, so with a salt for
  each, one try would cost a scrypt for every code there is.
- **Nobody is locked out by wrong codes.** A count would have to be everyone's,
  and any stranger could then stop everyone from recovering. A guess has one
  chance in 2^60 for each code there is, and two are checked at once.
- **A short line waits for those two places,** for a few seconds, so a small
  burst stops nobody. A bigger one turns some away for a moment, and a flood that
  goes on keeps people out: it keeps the line full, and someone with a
  good code is told to try again. This server sees one address for everyone, the
  proxy's, so only the proxy can hold that back. Signing in isn't held up by it.

**A reset deletes the person's Actual keys.** An admin makes the link, and could
open it themselves: with the keys there, they would read that person's budget.
Recovery by the person's own code deletes nothing.

**An admin who can sign in always stays.** The last one can't be removed, disabled
or made a user, asked in the transaction that would do it. Whether someone is an
admin is read at each request, not when they signed in.

**What lets someone in, or can't be undone, takes the passkey again,** unless it
was used in the last five minutes; so does disabling an admin, and disabling
anyone else doesn't, as it has to be quick. Enabling them undoes it, but for
their apps, which they connect again. So a session left open isn't an account
taken over. It is asked for inviting, enabling, removing, a
reset and a role, and for one's own passkeys and codes.

**Someone stopped is out at their next request,** whatever was under way: whether
they are is asked each time, as whether they are an admin is.

**The library sees only a passkey's own statement.** What its maker says of it may
have certificates, and parsing those is where the library's advisories were. None
is asked for, so only the forms that have none are let through: `none`, and
`packed` without `x5c`. Any other is refused before the library is called.

**The rows of accounts, passkeys, codes and links have a seal,** as the apps' rows
have (0054): whoever can write to the file, and has no sealing key, can't add a
passkey to someone's account, nor make anyone an admin. They can still:

- **let in someone an admin stopped:** `people.disabled` has no seal;
- **put back a whole row as it was,** with its seal: an admin's from before they
  were made a user, a passkey removed since, or a link already used, within its
  day.

**The command refuses another key file than the server's,** by the keys of all that
is sealed. Before anything is, it can't know, and its link then has a key that the
server doesn't: the server removes that link as it starts, and says so, rather
than not starting for it.

**With people of a provider enrolled, it doesn't start.** None of them could sign
in, and their apps would stop. A warning in the log would be read after that.
Refusing loses nothing: putting the settings back is the way out.

**The principals file can't be used with it.** Nobody in it could sign in.

## What each thing gives

| who has | gets |
| --- | --- |
| the database, or a backup of it | names, and which passkeys there are: public keys, which sign nobody in |
| one recovery code | that person's account, and budgets, until it is used |
| a link that nobody opened yet | an account with no budget; for an admin's own, that admin's account |
| the sealing key and a way to write to the database | everything, as before |

**A restored backup brings back** the passkeys removed since, and the codes used
since. The docs on backups say to look at both.

## Alternatives

- **Passwords, with or without a second factor.** More to keep, and to be
  stolen, for people whose devices all have passkeys.
- **Links by email.** It needs a mail server, and hands the accounts to whoever
  reads the mail.
- **The first to open the page becomes the admin.** On the internet that may be
  anyone.
- **Ten wrong codes stop everyone's for a while.** See above.
- **Challenges in the database:** a write for each stranger who opens the page.
- **A provider inside the image.** All of its settings, and its updates, would be
  ours.

## Consequences

- Accounts, and a way back into them, are this server's to get right.
- A passkey is tied to the name in `ACTUAL_PUBLIC_URL`. Changing it means a new
  passkey for everyone.
- Apps that open a window of their own may not let a page use passkeys. The page
  says so, and to connect in a browser.
- An update of `@simplewebauthn/server` is read before it is taken: the comments
  in `src/passkeys/` say what each part relies on.
- A server can't have both ways yet. The accounts leave room for it: who someone
  is at a provider goes in a table of its own. Two things hold for that step:
  - **From a provider to passkeys goes through both,** so that each person adds a
    passkey while they can still sign in at the provider. Going straight there
    would leave them with no way in, which is why the server refuses to start.
  - **An entry of the principals file whose issuer isn't a URL never matches an
    account.** `passkey` is a name that anyone can write in that file, and
    entries there must only ever be people of a provider.
