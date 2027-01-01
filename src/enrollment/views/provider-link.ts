// Linking the account someone has at the provider: whose it is, asked before
// anything is linked, and why it can't be.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { type RefusalCode, refusalFor } from "../refusals.js";
import { form } from "./layout.js";
import { box } from "./passkeys.js";

/**
 * The provider may have brought back whoever used this browser last, so the
 * page names both, and nothing is linked until they say so.
 */
export const linkPage = (
  links: Links,
  {
    formToken,
    id,
    label,
    name,
  }: {
    readonly formToken: string;
    /** Of who they are at the provider: what the form says yes to. */
    readonly id: string;
    readonly label: string;
    readonly name: string;
  },
): Html =>
  box(
    links,
    "Link this account?",
    html`<p>You're signed in here as <strong>${name}</strong>, and at the sign-in service as <strong>${label}</strong>.</p>
<p>Once linked, anyone who signs in as <strong>${label}</strong> can open your budgets here. Link it only if that account is yours.</p>`,
    form(
      links.linkAccount,
      formToken,
      html`<input type="hidden" name="id" value="${id}">
<div class="answers"><button>Link the account</button><a class="button quiet" href="${links.signInOptions}">Cancel</a></div>`,
    ),
  );

export type InUse = "link-has-budgets" | "link-has-apps" | "link-in-use";

const WHY: Readonly<Record<InUse, (label: string) => Html>> = {
  "link-has-budgets": (label) => has(label, "budgets"),
  "link-has-apps": (label) => has(label, "connected apps"),
  "link-in-use": (label) =>
    html`<p><strong>${label}</strong> already has an account of its own on this server, with a passkey or as an admin.</p>
<p>To link it, ask an admin to remove that account first. Then come back and link it from here. Nothing was changed.</p>`,
};

/** That account is the one to keep: nothing of it moves to another. */
const has = (label: string, what: string) =>
  html`<p><strong>${label}</strong> already has ${what} on this server, so it can't be linked to this account.</p>
<p>If it's yours, keep using it: sign in with the sign-in service and add a passkey there. Nothing was changed.</p>`;

export const cannotLinkPage = (
  links: Links,
  { why, label }: { readonly why: InUse; readonly label: string },
): Html =>
  box(
    links,
    "These accounts can't be linked",
    WHY[why](label),
    html`<div class="answers"><a class="button" href="${links.signInOptions}">Back</a></div>`,
  );

/** What these say is of this very sign-in, and not of the service. */
const OF_THIS_SIGN_IN: ReadonlySet<RefusalCode> = new Set([
  "confirm-other-account",
  "sign-in-time-missing",
  "sign-in-time-old",
]);

/** Back from the provider, or not even there, with nothing done. */
export function unfinishedPage(
  links: Links,
  {
    problem,
    back,
  }: {
    readonly problem: RefusalCode;
    /** To confirm again; null for an account that was to be linked. */
    readonly back: string | null;
  },
): Html {
  const { status, title, text } = refusalFor(problem);
  const isOfThis = OF_THIS_SIGN_IN.has(problem);
  return box(
    links,
    isOfThis ? title : "That didn't finish",
    isOfThis
      ? html`<p>${text}</p>`
      : html`<p>${status === 503 ? "The sign-in service didn't answer properly. " : null}Nothing was changed. Go back${back === null ? " to Sign-in options" : null} and try again.</p>`,
    html`<div class="answers"><a class="button" href="${back ?? links.signInOptions}">${back === null ? "Sign-in options" : "Go back"}</a></div>`,
  );
}
