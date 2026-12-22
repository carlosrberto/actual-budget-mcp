// Every refusal of the page: what it is answered with, and what the person
// can do about it. The code is for the log. A text names no setting and
// nothing of what was sent.

import type { SignInRefusal } from "../auth/oidc-sign-in.js";
import type { ProviderProblem } from "../auth/provider-keys.js";
import type { CheckCode } from "./request-checks.js";
import type { JudgedRefusal } from "./rule.js";

export type RefusalCode =
  | CheckCode
  | SignInRefusal
  | ProviderProblem
  | JudgedRefusal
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
const ASK = "Ask whoever runs this server.";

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
  "email-not-verified": {
    status: 403,
    title: "Your email address isn't verified",
    text: "This server knows people by their address, and the service that signs them in says yours isn't verified. Verify it there, then sign in again.",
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
