// Forms that were sent and did what they are for, where doing it again would do
// harm: a page that shows a secret once answers the form itself, so loading it
// again sends the form again. That would make another invitation, or put an end
// to the link or the codes that were just saved.
//
// A form is known by a value that is in it alone: one made for it, or what it
// asks a device. Kept by its hash, for as long as a session can last, and for
// whoever is signed in, so nobody fills this from outside.

import { createHash } from "node:crypto";
import type { RandomBytes } from "../storage/key-file.js";
import { LIFE_MS } from "./sessions.js";

/** The field with the value made for a form. */
export const ONCE_FIELD = "once";
const MAX_FORMS = 10_000;

export interface SentForms {
  /** A value for a new form. */
  fresh(): string;
  /** Whether this person sent it before, and it did what it is for. */
  wasSent(form: string, personId: string): boolean;
  note(form: string, personId: string): void;
}

const hashOf = (form: string) =>
  createHash("sha256").update(form).digest("base64url");

export function createSentForms(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): SentForms {
  /** The oldest first. */
  const sent = new Map<
    string,
    { readonly personId: string; readonly at: number }
  >();
  return {
    fresh: () => deps.random(16).toString("base64url"),
    wasSent: (form, personId) => sent.get(hashOf(form))?.personId === personId,
    note(form, personId) {
      const at = deps.now().getTime();
      for (const [hash, one] of sent) {
        if (at - one.at < LIFE_MS && sent.size < MAX_FORMS) break;
        sent.delete(hash);
      }
      sent.set(hashOf(form), { personId, at });
    },
  };
}
