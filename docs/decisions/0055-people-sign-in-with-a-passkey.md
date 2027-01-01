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
password, and accounts of this server's own. With `both`, a provider beside them:
[below](#a-provider-and-passkeys). The default, `provider`, is as it was.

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
| a reset | an admin | a day | a new passkey for someone; all they had goes, and the link to a provider |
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

**With passkeys alone, it doesn't start while someone of a provider has a budget or
an app and no passkey.** They couldn't sign in, and their apps would stop. A warning
in the log would be read after that. Refusing loses nothing: `both` is the way out.
An account with nothing in it, as anyone has who signed in once, is only counted in a
warning.

**The principals file can't be used with passkeys alone.** Nobody in it could sign
in.

## A provider and passkeys

With `both`, a person has one account, and either way in opens it.

**Who a person is never changes, so no link moves a budget or an app.** Someone the
provider's rule lets in is who they are there: the same id, seal and apps as with a
provider alone. Someone invited is of this server's own issuer. What a passkey or a
link does is point at that person. So turning `both` on gives everyone enrolled an
account and a link, and turning it off leaves them as they were.

**Who they are at the provider is a row of its own,** sealed as the others: the
issuer, the claim, its value, and whose account it opens. A link to another issuer,
or by another claim, counts for nothing.

**Linking needs both proofs, in one session:** signed in here, with a passkey used in
the last five minutes, and then signed in at the provider, asked with `prompt=login`
and a `max_age`, and no longer ago than that by its `auth_time`.
Never a name or an email address. The provider may bring back whoever used that
browser last, so the page names both accounts and links nothing until the person says
so.

**What a browser went to the provider for is sealed in its cookie:** to sign in, to
link, or to show it is them. An answer for one is none for another, and the last two
are only for the very session that asked.

**Two accounts that have something are never joined,** and one linked to another
person is refused, never moved. What can give way is an account with no budget, no
app, no passkey and no admin's mark: the one someone got by signing in at the
provider once, before linking. It is removed, and its sessions end.

**An account that came from the provider links only to who it is there.** Otherwise
someone the rule stopped would sign in by a colleague's account, whom the rule allows,
and be let in again under their own name. An account of an invitation can link any that
nobody else has. So can one of a provider set before, unless that one refused it when
last heard of, or no answer can be read: an admin lets such a person in again by
removing them and inviting them.

**An account at the provider that was unlinked opens nothing.** It isn't given a new
account either: who it is there is a person here already, and the page says to sign in
with the passkey and link it again.

**A reset takes the link away,** in the same transaction as the keys, the apps, the
passkeys and the codes. With the link left, an admin could use the reset's link
themselves, and have a passkey on an account whose owner goes on signing in at the
provider and pastes their key again. Without it, no sign-in there opens that account:

- **An account that came from the provider:** its owner is refused there, and is told
  what it means.
- **An account of an invitation:** who its owner is at the provider is nobody here any
  more. If the rule allows them, they get a new, empty account, which that passkey
  doesn't open. The page doesn't say why it is empty; the docs do.

A second reset puts the other passkey out. So a reset is for
everyone, also for someone who only had the provider and lost that account. The
command's link for an admin is the server admin's, who can read the budgets anyway: it
keeps the budgets, and the link.

**The last way in stays.** Unlinking needs a passkey, and the only passkey can be
removed only with an account linked. Its recovery codes go with it, as a code makes a
passkey, and the page says so first. A first passkey comes with codes.

**Either way in shows that it is them,** where a passkey is asked for again. Each opens
the account, so asking for one in particular would protect nothing, and would lock out
whoever lost their passkey and has only the provider. The provider may answer
without asking anything, so it counts only if it is the linked account and its
`auth_time` (OpenID Connect Core 1.0, 2) is at most five minutes old. Without one the
change is refused, and so is a first passkey after an ordinary sign-in. oauth4webapi
3.8.9 checks `auth_time` only when it is given a `max_age`, and with a tolerance for
the clock, so this server reads it itself.

**Who the rule let in, and who was invited, stay told apart,** by the issuer of the
person:

- **Someone invited** isn't under the provider's rule, whatever account they link.
- **Someone of the rule** who leaves the group goes on, with their passkey and their
  apps, until they sign in at the provider again. This server asks the provider
  nothing in between. That sign-in's answer is kept and holds for their passkey too:
  they can add no budget, and their apps end, as with a provider alone. Back in the
  group, their next sign-in there undoes it, but for the apps.
- **An answer that says nothing of the group,** such as an ID token with no `groups`
  at all, counts as not being in it, and ends their apps. So it does with a provider
  alone.
- **A missing or damaged row of that answer** means not allowed, and ends no apps: only
  the provider's answer does.

So disabling someone here is what stops them, by both ways at once. The page and the
docs say so.

**With passkeys alone afterwards, there is no provider to ask.** So the first start
disables everyone who came by the rule and was refused when last heard of, or of whom
no answer can be read, and the log says how many. Otherwise their passkey would let
them in again. It is noted beside that answer, so that it is done once and an admin's
Enable lasts; a new answer from the provider starts it over.

This is the one exception to "an admin who can sign in always stays": the last admin
with the mark is disabled too, if the rule refused them. Letting them in because nobody
else is an admin would be to guess. The log then says that no admin is left, and the
command makes the first admin again, who can enable the others.

**Someone who isn't allowed gets no account,** and nothing of them is kept. Nor does
someone in the principals file, whose access is set there: they are a guest, who can
add no passkey, also if they had an account before. Someone who had a passkey before
they were put in the file keeps it, as it opens the same person. An account at the
provider that is in the file, and linked to another person, is refused: it would be two
people.

**Someone who enrolled while who they are there was linked to another account** has
budgets that no sign-in opens: it can happen by going from `both` to `provider` and
back. They are neither joined nor guessed at: the start warns, and once the account is
unlinked, the next start gives them one.

**An admin is one by the mark on their account, however they sign in, or by their
group,** only in a session that began at the provider, while it is linked and no newer answer
says otherwise. A passkey
says nothing of a group. Another admin can give them the mark too, and take it back,
which leaves what the group gives. An admin by the group alone isn't the admin who always
stays, as this server hears of the group only when they sign in.

**An entry of the principals file can't match an account of this server's own.** Its
people are of `ACTUAL_OIDC_ISSUER`, which has to be a URL, and `passkey` isn't one.

## What each thing gives

| who has | gets |
| --- | --- |
| the database, or a backup of it | names, and which passkeys there are: public keys, which sign nobody in |
| one recovery code | that person's account, and budgets, until it is used |
| a link that nobody opened yet | an account with no budget; for an admin's own, that admin's account |
| the sealing key and a way to write to the database | everything, as before |

**A restored backup brings back** the passkeys removed since, the codes used since,
and the accounts unlinked since. The docs on backups say to look at them.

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
- From a provider to passkeys goes through `both`, so that each person adds a passkey
  while they can still sign in at the provider.
- With `both`, whoever has someone's account at the provider can sign in as them, add
  a passkey and take the old one away. So could they with a provider alone. Unlinking
  it is how a person closes that door.
- A provider that sends no `auth_time` can't be used to add a passkey, to link an
  account, nor to confirm.
