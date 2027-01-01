// Linking the account someone has at the provider: whose it is, asked before
// anything is linked, and why it can't be.

import { type Html, html } from "../html.js";
import type { Links } from "../links.js";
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
<p>Once linked, whoever signs in as <strong>${label}</strong> opens your budgets here. Go on only if that account is yours.</p>`,
    form(
      links.linkAccount,
      formToken,
      html`<input type="hidden" name="id" value="${id}">
<div class="answers"><button>Link the account</button><a class="button quiet" href="${links.howYouSignIn}">Cancel</a></div>`,
    ),
  );

export type InUse = "link-has-budgets" | "link-has-apps" | "link-in-use";

const WHY: Readonly<Record<InUse, (label: string) => Html>> = {
  "link-has-budgets": (label) =>
    html`<p><strong>${label}</strong> already has budgets of its own on this server, and two accounts with budgets can't be joined.</p>
<p>To link it, sign in with it first and remove its budgets. Then come back and link it from here. Nothing has changed so far.</p>`,
  "link-has-apps": (label) =>
    html`<p><strong>${label}</strong> already has connected apps of its own on this server, and two accounts with apps can't be joined.</p>
<p>To link it, sign in with it first and disconnect its apps. Then come back and link it from here. Nothing has changed so far.</p>`,
  "link-in-use": (label) =>
    html`<p><strong>${label}</strong> already has an account of its own on this server, with a passkey or as an admin.</p>
<p>To link it, ask another admin to remove that account first. Then come back and link it from here. Nothing has changed so far.</p>`,
};

export const cannotLinkPage = (
  links: Links,
  { why, label }: { readonly why: InUse; readonly label: string },
): Html =>
  box(
    links,
    "These accounts can't be linked yet",
    WHY[why](label),
    html`<div class="answers"><a class="button" href="${links.howYouSignIn}">Back</a></div>`,
  );
