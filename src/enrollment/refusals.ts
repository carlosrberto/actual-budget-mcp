// Every refusal of the page: what it is answered with, and what the person
// can do about it. The code is for the log. A text names no setting and
// nothing of what was sent.

import type { SignInRefusal } from "../auth/oidc-sign-in.js";
import type { ProviderProblem } from "../auth/provider-keys.js";
import type { LimitCode } from "./limits.js";
import type { CheckCode } from "./request-checks.js";
import type { JudgedRefusal } from "./rule.js";

export type RefusalCode =
  | CheckCode
  | SignInRefusal
  | ProviderProblem
  | JudgedRefusal
  | LimitCode
  | "not-allowed"
  | "in-the-file"
  | "person-disabled"
  | "row-broken"
  | "admins-only"
  | "no-such-person"
  | "nothing-to-allow"
  | "person-damaged"
  | "no-key-checked"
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
  | "enrollment-unreadable"
  | "page-failed";

export interface Refusal {
  readonly status: number;
  readonly title: string;
  readonly text: string;
}

const AGAIN = "Go back to the start of this page and try again.";
// "The server admin" is who has its configuration and its log; "an admin of
// this server" is anyone who has the page's list of people.
const ASK = "Ask the server admin for help.";

const FORGED: Refusal = {
  status: 403,
  title: "That request was refused",
  text: `It didn't come from this page as it should have. ${AGAIN}`,
};
const NOT_SIGNED_IN: Refusal = {
  status: 403,
  title: "Signing in didn't work",
  text: "This sign-in was already used, took too long, or was started in another window. Start it again.",
};
const PROVIDER_AWAY: Refusal = {
  status: 503,
  title: "Signing in isn't possible now",
  text: `The service that signs people in didn't answer as it should. Try again in a while; if it goes on, ${ASK.toLowerCase()}`,
};
const NOT_SET_UP: Refusal = {
  status: 403,
  title: "Signing in didn't work",
  text: `The service that signs people in doesn't say what this server needs to know who you are. ${ASK}`,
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
    title: "That was too much",
    text: `What was sent is larger than anything this page asks for. ${AGAIN}`,
  },
  "method-not-allowed": {
    status: 405,
    title: "Not like this",
    text: AGAIN,
  },

  "sign-in-not-started": NOT_SIGNED_IN,
  "answer-not-ours": NOT_SIGNED_IN,
  "code-refused": NOT_SIGNED_IN,
  "expired-token": NOT_SIGNED_IN,
  "sign-in-declined": {
    status: 403,
    title: "You weren't signed in",
    text: "The service that signs people in said no, or you did. You can start again, or sign in as someone else.",
  },
  "too-many-sign-ins": {
    status: 503,
    title: "Too many people at once",
    text: "Many are signing in at this moment. Start again in a few seconds.",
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
    text: "This server knows people by their address, and the service that signs them in says yours isn't verified. Verify it there, then sign in again.",
  },

  "not-allowed": {
    status: 403,
    title: "You can't enroll here",
    text: "This server doesn't let you in with the account you signed in with. Ask the server admin to let you in, or sign out and sign in as someone else.",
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
    text: "What this server has about you was damaged. Ask an admin of this server to remove you; then you can enroll again.",
  },

  "admins-only": {
    status: 403,
    title: "Only for admins",
    text: "You aren't an admin of this server. If you were just made one, sign out and in again.",
  },
  "no-such-person": {
    status: 409,
    title: "That person isn't here",
    text: "They left, or were removed, since you opened the list. Open it again.",
  },
  "nothing-to-allow": {
    status: 409,
    title: "They have no key here",
    text: "They removed it, so there is no budget to turn write tools on for.",
  },
  "person-damaged": {
    status: 409,
    title: "That can't be changed",
    text: "What this server has about them was changed or damaged outside of it. Remove them; then they can enroll again.",
  },

  "too-many-keys": {
    status: 429,
    title: "Too many keys",
    text: "You had several keys checked in a short time. Wait ten minutes, then try again.",
  },
  "check-under-way": {
    status: 429,
    title: "One at a time",
    text: "Something you sent is still being checked. Wait for it to end.",
  },
  "too-many-checks": {
    status: 503,
    title: "Too many people at once",
    text: "This server is checking other people's keys. Try again in a minute.",
  },
  "no-key-checked": {
    status: 409,
    title: "Paste your key again",
    text: "The key you pasted is kept for ten minutes and a few tries only, and it is gone.",
  },
  "not-an-api-key": {
    status: 422,
    title: "That isn't an API key",
    text: "An Actual API key is actual_ and 43 letters and digits after it. Don't type your Actual password here. You make a key in Actual: Settings, General, Security, API keys.",
  },
  "key-refused": {
    status: 422,
    title: "Actual refused that key",
    text: "It may be mistyped, deleted, or made on another Actual server. Make another in Actual: Settings, General, Security, API keys.",
  },
  "key-opens-nothing": {
    status: 422,
    title: "That key opens no budget",
    text: "The budgets it was made for are gone. Make another key in Actual, and choose your budget for it.",
  },
  "budget-not-there": {
    status: 422,
    title: "That budget can't be opened with this key",
    text: "It may have been deleted a moment ago. Check your key again, and pick from what it opens.",
  },
  "needs-encryption-password": {
    status: 422,
    title: "This budget needs its password",
    text: "It has end-to-end encryption. Pick it again, and type the encryption password that Actual asks for on a new device.",
  },
  "wrong-encryption-password": {
    status: 422,
    title: "That password doesn't open the budget",
    text: "It must be the budget's encryption password, which Actual asks for on a new device; not the one you sign in to Actual with.",
  },
  "actual-unreachable": {
    status: 503,
    title: "Actual didn't answer",
    text: `This server couldn't reach the Actual server. Nothing was changed. Try again in a while; if it goes on, ${ASK.toLowerCase()}`,
  },
  "actual-too-slow": {
    status: 503,
    title: "Actual took too long",
    text: `The Actual server didn't answer in time. Nothing was changed. Try again in a while; if it goes on, ${ASK.toLowerCase()}`,
  },
  "actual-rate-limited": {
    status: 503,
    title: "Actual is busy",
    text: "The Actual server had too many requests in a short time. Nothing was changed. Try again in a minute.",
  },
  "check-failed": {
    status: 503,
    title: "The check didn't work",
    text: `Something failed while checking with Actual. Nothing was changed. Try again; if it goes on, ${ASK.toLowerCase()}`,
  },

  "enrollment-unreadable": {
    status: 503,
    title: "This doesn't work now",
    text: `The server can't read or write who is enrolled. Nothing was changed. ${ASK}`,
  },
  "page-failed": {
    status: 500,
    title: "Something went wrong",
    text: AGAIN,
  },
};

export function refusalFor(code: RefusalCode): Refusal {
  return REFUSALS[code];
}
