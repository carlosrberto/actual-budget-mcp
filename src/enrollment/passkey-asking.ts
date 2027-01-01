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
import { ASKED_MS, type Asked, REMEMBERED_MS } from "../passkeys/asked.js";
import type { Options, Webauthn } from "../passkeys/webauthn.js";
import type { Back } from "./back.js";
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
  /** A new passkey for whoever has a link, which goes by its hash. */
  | {
      readonly kind: "create";
      readonly hash: string;
      /** What it carries of whose it is; new for someone new. */
      readonly handle: string;
    }
  /** A new passkey for whoever has a recovery code, by its hash. */
  | { readonly kind: "recover"; readonly hash: string };

/** For the page's form: see views/passkeys.ts, and the script. */
export interface Ask {
  readonly does: "create" | "get";
  /** As the script gives them to the browser, in JSON. */
  readonly options: string;
  readonly sealed: string;
  /** How long an answer is taken, so that no device is asked for a late one. */
  readonly goodForMs: number;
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

/**
 * What was asked, and is too old to be answered: sent late, or by the script
 * before it asks a device. The page asks anew, for the same.
 */
export interface TooLate<Kind extends Purpose["kind"]> {
  readonly purpose: Extract<Purpose, { kind: Kind }>;
  readonly answer: null;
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
  /** Null for what wasn't asked, for this, in this browser. */
  answered<Kind extends Purpose["kind"]>(
    visit: Visit,
    form: Form,
    kind: Kind,
  ): Answered<Kind> | TooLate<Kind> | null;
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
      ask: {
        does,
        options,
        sealed: question.sealed,
        goodForMs: ASKED_MS,
      },
      cookie: setCookie(PASSKEY_COOKIE, question.browser, REMEMBERED_MS),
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
      const { challenge } = found;
      const purpose = found.purpose as Extract<Purpose, { kind: Kind }>;
      const answer = form[ANSWER_FIELD] ?? "";
      return challenge === null || answer === ""
        ? { purpose, answer: null }
        : { challenge, purpose, answer };
    },
    use: ({ challenge }) => asked.use(challenge),
    over: clearCookie(PASSKEY_COOKIE),
  };
}
