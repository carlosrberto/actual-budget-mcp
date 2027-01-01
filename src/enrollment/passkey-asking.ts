// Asking a browser for a passkey, and reading what it sends back: what goes in
// the page's form, the cookie that binds it to this browser
// (../passkeys/asked.ts), and the two fields of the answer. Whether an answer
// is good is for whoever asked to check, with the challenge given here.

import {
  clearCookie,
  cookieOf,
  PASSKEY_COOKIE,
  setCookie,
} from "../cookies.js";
import type { Passkey } from "../passkeys/accounts.js";
import { ASKED_MS, type Asked } from "../passkeys/asked.js";
import type { Options, Webauthn } from "../passkeys/webauthn.js";
import type { Back } from "./confirm-routes.js";
import type { Form } from "./request-checks.js";
import type { Visit } from "./router.js";
import type { Next } from "./sign-in.js";

/** What an answer is for: plain data, sealed in the form with the challenge. */
export type Purpose =
  | { readonly kind: "sign-in"; readonly next: Next }
  /** Someone signed in, who is about to change who can sign in. */
  | {
      readonly kind: "confirm";
      readonly personId: string;
      readonly back: Back;
    }
  /** Another passkey for someone signed in. */
  | { readonly kind: "add"; readonly personId: string }
  /** A new passkey, by what lets them have one. */
  | {
      readonly kind: "create";
      readonly by: Ticket;
      /** What it carries of whose it is; new for someone new. */
      readonly handle: string;
    };

/** What lets someone who isn't signed in create a passkey, by its hash. */
export interface Ticket {
  readonly kind: "link";
  readonly hash: string;
}

/** For the page's form: see views/passkeys.ts, and the script. */
export interface Ask {
  readonly does: "create" | "get";
  /** As the script gives them to the browser, in JSON. */
  readonly options: string;
  readonly sealed: string;
}

/** The form's fields: what was asked, and the answer the script puts there. */
export const ASKED_FIELD = "asked";
export const ANSWER_FIELD = "answer";
export const ASKING_FIELDS = [ASKED_FIELD, ANSWER_FIELD] as const;

export interface AskedOf {
  readonly ask: Ask;
  /** To be set with the page that has the form. */
  readonly cookie: string;
}

export interface Answered<Kind extends Purpose["kind"]> {
  readonly challenge: string;
  readonly purpose: Extract<Purpose, { kind: Kind }>;
  readonly answer: string;
}

export interface Asking {
  toUse(
    visit: Visit,
    purpose: Purpose,
    among?: readonly Passkey[],
  ): Promise<AskedOf>;
  toCreate(
    visit: Visit,
    purpose: Purpose,
    who: {
      readonly name: string;
      readonly handle: string;
      readonly have: readonly Passkey[];
    },
  ): Promise<AskedOf>;
  /** Null for what wasn't asked, for this, in this browser, a while ago. */
  answered<Kind extends Purpose["kind"]>(
    visit: Visit,
    form: Form,
    kind: Kind,
  ): Answered<Kind> | null;
  /** Counts an answer that was good as used; false when it was before. */
  use(answered: { readonly challenge: string }): boolean;
  /** The cookie's end, once there is nothing left to answer. */
  readonly over: string;
}

export function createAsking(deps: {
  readonly asked: Asked<Purpose>;
  readonly webauthn: Pick<Webauthn, "toUse" | "toCreate">;
}): Asking {
  const { asked, webauthn } = deps;
  const browserOf = ({ request }: Visit) =>
    cookieOf(request.headers, PASSKEY_COOKIE);

  const ask = async (
    visit: Visit,
    purpose: Purpose,
    does: Ask["does"],
    optionsFor: (challenge: string) => Promise<Options>,
  ): Promise<AskedOf> => {
    const question = asked.ask(purpose, browserOf(visit));
    const options = JSON.stringify(await optionsFor(question.challenge));
    return {
      ask: { does, options, sealed: question.sealed },
      cookie: setCookie(PASSKEY_COOKIE, question.browser, ASKED_MS),
    };
  };

  return {
    toUse: (visit, purpose, among) =>
      ask(visit, purpose, "get", (challenge) =>
        webauthn.toUse({
          challenge,
          ...(among === undefined ? {} : { among }),
        }),
      ),
    toCreate: (visit, purpose, who) =>
      ask(visit, purpose, "create", (challenge) =>
        webauthn.toCreate({ challenge, ...who }),
      ),
    answered<Kind extends Purpose["kind"]>(
      visit: Visit,
      form: Form,
      kind: Kind,
    ) {
      const found = asked.open(form[ASKED_FIELD] ?? "", browserOf(visit));
      if (found === null || found.purpose.kind !== kind) return null;
      return {
        challenge: found.challenge,
        purpose: found.purpose as Extract<Purpose, { kind: Kind }>,
        answer: form[ANSWER_FIELD] ?? "",
      };
    },
    use: ({ challenge }) => asked.use(challenge),
    over: clearCookie(PASSKEY_COOKIE),
  };
}
