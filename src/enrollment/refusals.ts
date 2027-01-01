// Every refusal of the page: what it is answered with, and what the person
// can do about it. The code is for the log. A text names no setting and
// nothing of what was sent.

import type { SignInRefusal } from "../auth/oidc-sign-in.js";
import type { ProviderProblem } from "../auth/provider-keys.js";
import type { PageRefusal } from "../connections/authorization-server.js";
import { NAME_RULE } from "../principals/budget-names.js";
import type { LimitCode } from "./check-limits.js";
import type {
  NotArrived,
  NotLinked,
  NotUnlinked,
} from "./provider-accounts.js";
import type { CheckCode } from "./request-checks.js";
import type { JudgedRefusal } from "./rule.js";

export type RefusalCode =
  | CheckCode
  | SignInRefusal
  | ProviderProblem
  | JudgedRefusal
  | LimitCode
  | NotArrived
  | NotLinked
  | NotUnlinked
  | "confirm-other-account"
  | "sign-in-time-missing"
  | "sign-in-time-old"
  | "reset-in-the-file"
  | "not-allowed"
  | "in-the-file"
  | "person-disabled"
  | "row-broken"
  | "admins-only"
  | "no-such-person"
  | "nothing-to-allow"
  | "person-damaged"
  | "no-key-checked"
  | "no-such-budget"
  | "bad-budget-name"
  | "needs-budget-name"
  | "same-budget-name"
  | "not-an-api-key"
  | "key-refused"
  | "key-opens-nothing"
  | "budget-not-there"
  | "needs-encryption-password"
  | "wrong-encryption-password"
  | "actual-unreachable"
  | "actual-too-slow"
  | "actual-rate-limited"
  | "check-failed"
  | "method-not-allowed"
  | "sign-in-not-started"
  | "too-many-sign-ins"
  | "passkey-refused"
  | "passkey-not-made"
  | "passkey-not-kept"
  | "passkey-not-asked"
  | "link-over"
  | "link-missing"
  | "link-cut"
  | "recovery-code-refused"
  | "no-such-passkey"
  | "last-passkey"
  | "last-admin"
  | "not-to-yourself"
  | "no-such-role"
  | "no-such-invitation"
  | "bad-passkey-name"
  | "name-missing"
  | "enrollment-unreadable"
  | PageRefusal
  | "no-such-connection"
  | "no-such-app"
  | "bad-app-name"
  | "bad-return-address"
  | "page-failed";

export interface Refusal {
  readonly status: number;
  readonly title: string;
  readonly text: string;
}

const AGAIN = "Go back to the start and try again.";
// "The server admin" is who has its configuration and its log; "an admin of
// this server" is anyone who has the page's list of people.
const ASK = "Ask the server admin for help.";

const FORGED: Refusal = {
  status: 403,
  title: "That request was refused",
  text: `It didn't come from this page. ${AGAIN}`,
};
const NOT_SIGNED_IN: Refusal = {
  status: 403,
  title: "Signing in didn't work",
  text: "This sign-in was already used, took too long, or was started in another window. Start it again.",
};
const PROVIDER_AWAY: Refusal = {
  status: 503,
  title: "Signing in isn't possible now",
  text: `The sign-in service didn't answer properly. Try again in a while; if it keeps happening, ${ASK.toLowerCase()}`,
};
const NOT_SET_UP: Refusal = {
  status: 403,
  title: "Signing in didn't work",
  text: `The sign-in service didn't send what this server needs to know who you are. ${ASK}`,
};

const CANNOT_LINK = "These accounts can't be linked";
const IN_USE: Refusal = {
  status: 409,
  title: CANNOT_LINK,
  text: "The other one is already used on this server. Nothing was changed.",
};

const REFUSALS: Readonly<Record<RefusalCode, Refusal>> = {
  "host-not-public": {
    status: 403,
    title: "Not at this address",
    text: "This page is only at the server's public address.",
  },
  "cross-site": FORGED,
  "origin-not-ours": FORGED,
  "not-a-form": FORGED,
  "unexpected-field": FORGED,
  "bad-form-token": FORGED,
  "body-too-large": {
    status: 413,
    title: "Too much was sent",
    text: `That's more than this page ever asks for. ${AGAIN}`,
  },
  "method-not-allowed": {
    status: 405,
    title: "That request isn't supported",
    text: AGAIN,
  },

  "sign-in-not-started": NOT_SIGNED_IN,
  "answer-not-ours": NOT_SIGNED_IN,
  "code-refused": NOT_SIGNED_IN,
  "expired-token": NOT_SIGNED_IN,
  "sign-in-declined": {
    status: 403,
    title: "You weren't signed in",
    text: "The sign-in service said no, or you cancelled. Start again, or sign in with another account.",
  },
  "too-many-sign-ins": {
    status: 503,
    title: "Too many people at once",
    text: "A lot of people are signing in right now. Try again in a few seconds.",
  },
  "passkey-refused": {
    status: 403,
    title: "That passkey doesn't work here",
    text: "That passkey doesn't work here. It may have been removed. Try another one.",
  },
  "passkey-not-made": {
    status: 403,
    title: "The passkey wasn't created",
    text: "The passkey wasn't created, or this server can't use it. Try again, or use another device or password manager.",
  },
  "passkey-not-kept": {
    status: 409,
    title: "The passkey wasn't saved",
    text: "This server has that passkey already, or you have as many as it keeps for one person. Nothing was changed.",
  },
  "passkey-not-asked": {
    status: 403,
    title: "The passkey wasn't created",
    text: "It took too long, or was started in another window. Start again, from your link or your recovery code.",
  },
  "link-missing": {
    status: 400,
    title: "Open your link again",
    text: "Copy the whole link and open it again.",
  },
  "link-cut": {
    status: 400,
    title: "Part of the link is missing",
    text: "Copy the whole link and open it again. It's long, so it may take up more than one line where you found it. Opening a part doesn't use it up.",
  },
  "link-over": {
    status: 403,
    title: "This link doesn't work",
    text: "It was already used, or it's too old. Ask the server admin for a new one.",
  },
  "no-such-passkey": {
    status: 409,
    title: "That passkey isn't here any more",
    text: "It was removed after the page was opened. Reload the page.",
  },
  "last-passkey": {
    status: 409,
    title: "This is your only passkey",
    text: "Without it you couldn't sign in. Add another one first, then remove this one.",
  },
  "account-unlinked": {
    status: 403,
    title: "Sign in with your passkey",
    text: "That account isn't linked any more. Sign in with your passkey, then link it again in How you sign in. If you didn't create a new passkey, ask an admin to reset your sign-in again.",
  },
  "link-damaged": {
    status: 403,
    title: "You can't sign in that way",
    text: `This server's record of that account is damaged. Sign in with your passkey if you have one. ${ASK}`,
  },
  "linked-and-in-the-file": {
    status: 403,
    title: "This account is set up twice",
    text: "It's linked to your account here and is also in the server's configuration file, so you can't sign in with it. Sign in with your passkey, or ask the server admin to take it out of the file.",
  },
  "already-linked": {
    status: 409,
    title: CANNOT_LINK,
    text: "Your account is linked already. To link another one, unlink that one first, in How you sign in.",
  },
  "link-in-the-file": {
    status: 409,
    title: CANNOT_LINK,
    text: "That account's access is set in the server's configuration file, so it can't be linked. Nothing was changed. Ask the server admin to take it out of the file first.",
  },
  "link-not-the-same": {
    status: 409,
    title: CANNOT_LINK,
    text: "Your account here was made by signing in at the sign-in service, so it can be linked with only that same account. Nothing was changed.",
  },
  "link-not-allowed": {
    status: 409,
    title: CANNOT_LINK,
    text: "The sign-in service said that this account is no longer allowed, so nothing else can be linked to it. Ask an admin to let you in.",
  },
  "link-of-another": {
    status: 409,
    title: CANNOT_LINK,
    text: "That account is already linked to someone else here. Nothing was changed.",
  },
  "link-disabled": {
    status: 409,
    title: CANNOT_LINK,
    text: "An admin stopped that account's access, so it can't be linked. Nothing was changed.",
  },
  // With a page of their own, which says whose it is.
  "link-has-budgets": IN_USE,
  "link-has-apps": IN_USE,
  "link-in-use": IN_USE,
  "not-linked": {
    status: 409,
    title: "That account isn't linked",
    text: "It was unlinked after the page was opened. Go back to How you sign in.",
  },
  "last-way-in": {
    status: 409,
    title: "You have no passkey",
    text: "Without one, you couldn't sign in once that account is unlinked. Add a passkey first.",
  },
  "confirm-other-account": {
    status: 403,
    title: "That's another account",
    text: "You signed in with a different account from the one linked here. Nothing was changed. Go back and try again.",
  },
  "sign-in-time-missing": {
    status: 403,
    title: "This server can't tell that it's you",
    text: "The sign-in service didn't say when you signed in, and this change needs a fresh sign-in. Nothing was changed. Use a passkey if you have one, or ask the server admin for help.",
  },
  "sign-in-time-old": {
    status: 403,
    title: "Sign in again at the sign-in service",
    text: "It brought you back without asking you to sign in, and this change needs a fresh sign-in. Nothing was changed. Sign out there, then go back and try again.",
  },
  "reset-in-the-file": {
    status: 409,
    title: "There is nothing to reset here",
    text: "Their access is set in the server's configuration file. Take them out of it first, or ask the server admin to.",
  },
  "recovery-code-refused": {
    status: 403,
    title: "That code doesn't work",
    text: "That code doesn't work. Check it, or try another: each works once.",
  },
  "last-admin": {
    status: 409,
    title: "You're the only admin",
    text: "Without an admin, nobody could invite or remove anyone. Make another user an admin first.",
  },
  "not-to-yourself": {
    status: 409,
    title: "You can't do that to your own account",
    text: "Ask another admin. Your own passkeys and recovery codes are in How you sign in.",
  },
  "no-such-role": {
    status: 400,
    title: "That isn't a role here",
    text: "Go back to the page, and press its button again.",
  },
  "no-such-invitation": {
    status: 409,
    title: "That invitation isn't here any more",
    text: "It was used or cancelled, or it's too old. Reload the page.",
  },
  "bad-passkey-name": {
    status: 422,
    title: "The passkey needs a name",
    text: "Go back and type one, so that you can tell it from your others.",
  },
  "name-missing": {
    status: 422,
    title: "Type your name",
    text: "Type your name, so that the server admin knows who you are.",
  },
  "client-refused": PROVIDER_AWAY,
  "provider-unreachable": PROVIDER_AWAY,
  "provider-misconfigured": PROVIDER_AWAY,
  "key-not-known-yet": PROVIDER_AWAY,
  "bad-id-token": NOT_SET_UP,
  "malformed-token": NOT_SET_UP,
  "algorithm-not-allowed": NOT_SET_UP,
  "unknown-key": NOT_SET_UP,
  "bad-signature": NOT_SET_UP,
  "wrong-token-type": NOT_SET_UP,
  "id-token": NOT_SET_UP,
  "wrong-issuer": NOT_SET_UP,
  "wrong-audience": NOT_SET_UP,
  "token-not-valid-yet": NOT_SET_UP,
  "claim-missing": NOT_SET_UP,
  "identity-is-a-list": NOT_SET_UP,
  "identity-not-plain-text": NOT_SET_UP,
  "email-not-verified": {
    status: 403,
    title: "Your email address isn't verified",
    text: "This server identifies people by email address, and the sign-in service says yours isn't verified. Verify it there, then sign in again.",
  },

  "not-allowed": {
    status: 403,
    title: "You can't enroll here",
    text: "This server doesn't let you in with the account you signed in with. Ask the server admin to let you in, or sign out and sign in with another account.",
  },
  "in-the-file": {
    status: 403,
    title: "Your access is set in the server's configuration",
    text: "Your key and budget are set in the server's configuration, not on this page. Ask the server admin to change them.",
  },
  "person-disabled": {
    status: 403,
    title: "Your access was stopped",
    text: "An admin of this server stopped it. Ask an admin to start it again.",
  },
  "row-broken": {
    status: 409,
    title: "This can't be changed here",
    text: "Your record on this server is damaged. Ask an admin of this server to remove you; then you can enroll again.",
  },

  "admins-only": {
    status: 403,
    title: "Only for admins",
    text: "You aren't an admin of this server. If you were just made one, sign out and sign in again.",
  },
  "no-such-person": {
    status: 409,
    title: "That user isn't here",
    text: "They left or were removed after you opened the list. Reload the list.",
  },
  "nothing-to-allow": {
    status: 409,
    title: "They have no key here",
    text: "They removed their key, so there's no budget to turn write tools on for.",
  },
  "person-damaged": {
    status: 409,
    title: "That can't be changed",
    text: "Their record was changed or damaged outside this server. Remove them; then they can enroll again.",
  },

  "no-such-budget": {
    status: 409,
    title: "That budget isn't here any more",
    text: "It was removed after the page was opened. Reload the page.",
  },
  "bad-budget-name": {
    status: 422,
    title: "That name can't be used",
    text: `A budget's name must be ${NAME_RULE}. Go back and type another.`,
  },
  "needs-budget-name": {
    status: 422,
    title: "Name your budgets",
    text: "With more than one, each needs a name, which your AI app calls it by. Go back, and type a name for each.",
  },
  "same-budget-name": {
    status: 422,
    title: "You have a budget by that name",
    text: "Each of your budgets needs a name of its own, one that doesn't differ from another only in capitals or spaces. Go back and type another.",
  },

  "too-many-keys": {
    status: 429,
    title: "Too many keys",
    text: "You checked several keys in a short time. Wait ten minutes, then try again.",
  },
  "check-under-way": {
    status: 429,
    title: "One at a time",
    text: "Something you sent is still being checked. Wait for it to finish.",
  },
  "too-many-checks": {
    status: 503,
    title: "Too many people at once",
    text: "This server is busy checking other people's keys. Try again in a minute.",
  },
  "no-key-checked": {
    status: 409,
    title: "Paste your key again",
    text: "A pasted key is kept for only ten minutes and a few tries, and yours has expired.",
  },
  "not-an-api-key": {
    status: 422,
    title: "That isn't an API key",
    text: "An Actual API key starts with actual_, followed by 43 letters and digits. Don't type your Actual password here. To make a key, open Actual's Settings, General, Security, API keys.",
  },
  "key-refused": {
    status: 422,
    title: "Actual refused that key",
    text: "It may be mistyped, deleted, or from another Actual server. Make a new one in Actual's Settings, General, Security, API keys.",
  },
  "key-opens-nothing": {
    status: 422,
    title: "That key opens no budget",
    text: "The budgets it was made for no longer exist. Make a new key in Actual and choose your budget for it.",
  },
  "budget-not-there": {
    status: 422,
    title: "That budget can't be opened with this key",
    text: "It may have just been deleted. Check your key again and pick one of the budgets it opens.",
  },
  "needs-encryption-password": {
    status: 422,
    title: "This budget needs its password",
    text: "It has end-to-end encryption. Pick it again and type the encryption password Actual asks for on a new device.",
  },
  "wrong-encryption-password": {
    status: 422,
    title: "That password doesn't open the budget",
    text: "Use the budget's encryption password, the one Actual asks for on a new device, not the password you sign in to Actual with.",
  },
  "actual-unreachable": {
    status: 503,
    title: "Actual didn't answer",
    text: `This server couldn't reach the Actual server. Nothing was changed. Try again in a while; if it keeps happening, ${ASK.toLowerCase()}`,
  },
  "actual-too-slow": {
    status: 503,
    title: "Actual took too long",
    text: `The Actual server didn't answer in time. Nothing was changed. Try again in a while; if it keeps happening, ${ASK.toLowerCase()}`,
  },
  "actual-rate-limited": {
    status: 503,
    title: "Actual is busy",
    text: "The Actual server had too many requests in a short time. Nothing was changed. Try again in a minute.",
  },
  "check-failed": {
    status: 503,
    title: "The check didn't work",
    text: `Something failed while checking with Actual. Nothing was changed. Try again; if it keeps happening, ${ASK.toLowerCase()}`,
  },

  "app-unknown": {
    status: 400,
    title: "This server doesn't know that app",
    text: "The client ID it gave is neither the address of its own description nor one from this server. If you typed it in the app, check it on the page Connect an app.",
  },
  "app-unreadable": {
    status: 503,
    title: "That app can't be checked now",
    text: "This server couldn't read the app's own description, at the address the app gave. Nothing was allowed. Try again from the app in a while.",
  },
  "app-not-allowed": {
    status: 403,
    title: "This server doesn't take that app",
    text: `Only some apps can be connected here, and this isn't one of them. ${ASK}`,
  },
  "return-address-refused": {
    status: 400,
    title: "That app was stopped",
    text: "It asked to send you on to an address that isn't one of its own, so nothing was allowed. If an admin of this server added the app, the return address they typed may be wrong.",
  },
  "request-malformed": {
    status: 400,
    title: "The app's request can't be used",
    text: "Something in it is missing, or isn't what this server takes. Nothing was allowed. Update the app, then try again from there.",
  },
  "request-over": {
    status: 400,
    title: "Start again from your app",
    text: "This request was already answered, took too long, or was started in another browser. Nothing more was allowed. Go back to your AI app and connect again.",
  },
  unavailable: {
    status: 503,
    title: "Connecting isn't possible now",
    text: `Something this server needs didn't work. Nothing was allowed. Try again from the app in a while; if it keeps happening, ${ASK.toLowerCase()}`,
  },
  "no-such-connection": {
    status: 409,
    title: "That app isn't connected",
    text: "It was disconnected after the page was opened. Reload the page.",
  },
  "no-such-app": {
    status: 409,
    title: "That app isn't here any more",
    text: "It was removed after the page was opened. Reload the page.",
  },
  "bad-app-name": {
    status: 422,
    title: "The app needs a name",
    text: "Go back and type one: it's what users see when they are asked to let the app in.",
  },
  "bad-return-address": {
    status: 422,
    title: "That return address can't be used",
    text: "It must be the whole address, as the app's own documentation has it: with https://, or http:// for localhost or 127.0.0.1, or a scheme of the app's own, such as app://. Go back and check it.",
  },

  "enrollment-unreadable": {
    status: 503,
    title: "This doesn't work now",
    text: `This server can't read or save its list of enrolled people. Nothing was changed. ${ASK}`,
  },
  "page-failed": {
    status: 500,
    title: "Something went wrong",
    text: AGAIN,
  },
};

/** Where people sign in to this server itself, and no service is asked. */
const WITH_ACCOUNTS: Partial<Readonly<Record<RefusalCode, Refusal>>> = {
  "sign-in-not-started": {
    status: 403,
    title: "That took too long",
    text: "That took too long, or was started in another window. Try again.",
  },
  // Who is one is asked at each request.
  "admins-only": {
    status: 403,
    title: "Only for admins",
    text: "You aren't an admin of this server. If you were just made one, reload the page.",
  },
};

export function refusalFor(
  code: RefusalCode,
  { hasAccounts }: { readonly hasAccounts?: boolean | undefined } = {},
): Refusal {
  return (hasAccounts ? WITH_ACCOUNTS[code] : undefined) ?? REFUSALS[code];
}
