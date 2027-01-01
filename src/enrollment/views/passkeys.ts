// The pages for someone who signs in to this server itself, before they are
// signed in: signing in, opening a link, creating a passkey, and the recovery
// codes. The script (script.ts) does what only a browser can: it asks for the
// passkey, and takes a link's secret off the address.

import type { Link, LinkKind } from "../../passkeys/links.js";
import { type Content, type Html, html } from "../html.js";
import type { Links } from "../links.js";
import { ANSWER_FIELD, ASKED_FIELD, type Ask } from "../passkey-asking.js";
import { type RefusalCode, refusalFor } from "../refusals.js";
import { document, mark, SERVER } from "./layout.js";
import { timeOf } from "./times.js";

/** A page of one thing to do. `title` is null for the server's own name. */
export const box = (
  links: Links,
  title: string | null,
  ...body: Content[]
): Html =>
  document(
    links,
    {
      title: title ?? `Sign in: ${SERVER}`,
      looks: title === null ? "sign-in" : "sign-in ask",
    },
    html`<header></header>
<main>
${mark(links)}
<h1>${title ?? SERVER}</h1>
${body}
</main>`,
  );

export const problemNote = (problem: RefusalCode | undefined) =>
  problem === undefined
    ? null
    : html`<p class="note problem">${refusalFor(problem, { hasAccounts: true }).text}</p>`;

/** What went wrong in the browser, which the script says. */
const SAID = html`<p class="note problem" role="alert" data-said hidden></p>`;

/**
 * A form that the script sends with a passkey's answer. Its button does
 * nothing without the script, so it can't be pressed until the script is there.
 */
export function passkeyForm(
  action: string,
  { does, options, sealed, goodForMs }: Ask,
  button: string,
  ...fields: Content[]
): Html {
  return html`${SAID}<form method="post" action="${action}" data-passkey="${does}" data-options="${options}" data-good-for="${goodForMs}">
<input type="hidden" name="${ASKED_FIELD}" value="${sealed}">
<input type="hidden" name="${ANSWER_FIELD}" value="">
${fields}
<button disabled>${button}</button>
</form>
<noscript><p class="note problem">A passkey needs JavaScript, which is off in this browser. Turn it on for this page, then reload it.</p></noscript>`;
}

export function signInPage(
  links: Links,
  {
    ask,
    problem,
    providerAddress,
  }: {
    readonly ask: Ask;
    readonly problem?: RefusalCode | undefined;
    /** Where to sign in at the provider; null where there is none. */
    readonly providerAddress: string | null;
  },
): Html {
  return box(
    links,
    null,
    html`<p>Sign in to connect a budget, or to manage the ones your AI app can already use.</p>
${problemNote(problem)}${passkeyForm(links.signIn, ask, "Sign in with a passkey")}
${providerAddress === null ? null : another(providerAddress)}<p><a href="${links.recover}">I can't use my passkey</a></p>
${
  providerAddress === null
    ? html`<p class="hint">New here? Ask the server admin for an invitation.</p>
`
    : null
}<template data-no-passkeys>${
      providerAddress === null
        ? NO_PASSKEYS
        : html`<h1>Passkeys don't work in this window</h1>
<p>Your app opened a window that can't use passkeys. You can still sign in another way, or connect the app in your browser instead.</p>
${another(providerAddress)}`
    }</template>`,
  );
}

const another = (providerAddress: string) =>
  html`<p><a class="button quiet" href="${providerAddress}">Sign in another way</a></p>
`;

const NO_PASSKEYS = html`<h1>You can't sign in from this window</h1>
<p>Your app opened a window that can't use passkeys.</p>
<p>Connect the app in your browser instead. For Claude, go to <strong>claude.ai</strong>, add this server there, and it also works in the app on your phone.</p>`;

const aboutTo = (isOfOthers: boolean) =>
  html`You're about to change ${isOfOthers ? "someone's access" : "how you sign in"}.`;

/** For someone without a passkey. */
export const confirmAtProviderPage = (
  links: Links,
  {
    providerAddress,
    isOfOthers,
    cancel,
  }: {
    readonly providerAddress: string;
    readonly isOfOthers: boolean;
    readonly cancel: string;
  },
): Html =>
  box(
    links,
    "Confirm it's you",
    html`<p>${aboutTo(isOfOthers)} Sign in again to go on.</p>
<div class="answers"><a class="button" href="${providerAddress}">Sign in again</a><a class="button quiet" href="${cancel}">Cancel</a></div>`,
  );

export function confirmPage(
  links: Links,
  {
    ask,
    formToken,
    problem,
    isOfOthers,
    cancel,
    providerAddress,
  }: {
    /** Where to do it at the provider instead; null for who can't. */
    readonly providerAddress: string | null;
    readonly ask: Ask;
    readonly formToken: string;
    readonly problem?: RefusalCode | undefined;
    /** It is about someone else's access, not how they sign in themselves. */
    readonly isOfOthers: boolean;
    readonly cancel: string;
  },
): Html {
  return box(
    links,
    "Confirm it's you",
    html`<p>${aboutTo(isOfOthers)} Use your passkey again to go on.</p>`,
    problemNote(problem),
    passkeyForm(
      links.confirm,
      ask,
      "Use my passkey",
      html`<input type="hidden" name="form_token" value="${formToken}">`,
    ),
    providerAddress === null
      ? null
      : html`<p><a href="${providerAddress}">Can't use your passkey? Sign in again instead</a></p>`,
    html`<div class="answers"><a class="button quiet" href="${cancel}">Cancel</a></div>`,
  );
}

/** What a link's address shows, until the script sends its secret. */
export function openingPage(links: Links): Html {
  return box(
    links,
    "Opening your link",
    html`<form method="post" action="${links.join}" data-secret>
<input type="hidden" name="secret" value="">
</form>
<noscript><p class="note problem">This link needs JavaScript, which is off in this browser. Turn it on for this page, then open the link again.</p></noscript>`,
  );
}

export function linkOverPage(links: Links): Html {
  return box(
    links,
    "This link doesn't work",
    html`<p>It was already used, or it's too old. Ask the server admin for a new one.</p>
<p>If you already have a passkey, <a href="${links.signIn}">sign in</a>.</p>`,
  );
}

const WHAT_IS_IT = html`<details><summary>What is a passkey?</summary>
<p class="hint">It's how your phone or computer signs you in, with your fingerprint, your face or the PIN you unlock it with. There is no password to remember.</p>
</details>`;

const nameField = (name: string) => html`<label for="name">Your name</label>
<input type="text" id="name" name="name" value="${name}" autocomplete="name" maxlength="100" required>`;

/**
 * Checked as it is first shown: whoever lost a device should have to do
 * nothing. Shown again, it is as they left it.
 */
export const removeOld = (
  isOn: boolean,
) => html`<p><label class="check"><input type="checkbox" name="remove"${isOn ? html` checked` : null}> Remove my old passkeys</label></p>
<p class="hint">Keep this on if you lost a device. Your budgets and connected apps stay as they are.</p>`;

interface Words {
  readonly title: string;
  readonly says: Html;
  readonly fields: (name: string, removesOld: boolean) => Html | null;
  readonly after: (name: string, link: Link) => Html;
}

const notThem = (name: string) =>
  html`<p class="hint">Not ${name}? Don't go on, and tell the person who sent you the link.</p>`;

const WORDS: Readonly<Record<LinkKind, Words>> = {
  "first-admin": {
    title: "Set up this server",
    says: html`<p>Create a passkey to become the server admin. You'll sign in with it from now on.</p>`,
    fields: nameField,
    after: (_name, { endsAt }) =>
      html`${WHAT_IS_IT}<p class="hint">This link works once, until ${timeOf(endsAt)}.</p>`,
  },
  invitation: {
    title: "You're invited",
    says: html`<p>Create a passkey, then connect your Actual budget to your AI app. You'll sign in with this passkey from now on.</p>`,
    fields: nameField,
    after: (_name, { name }) =>
      html`${WHAT_IS_IT}${name === null ? null : notThem(name)}`,
  },
  reset: {
    title: "Create a new passkey",
    says: html`<p>An admin of this server reset your sign-in. You'll sign in with this passkey from now on.</p>
<p class="note problem">Creating it deletes your old passkeys, recovery codes and saved Actual keys, and disconnects your apps. You'll need to connect your budgets again.</p>`,
    fields: () => null,
    after: notThem,
  },
  "admin-recovery": {
    title: "Create a new passkey",
    says: html`<p>You'll sign in with this passkey from now on.</p>`,
    fields: (_name, removesOld) => removeOld(removesOld),
    after: (name) =>
      html`<p class="hint">It's for <strong>${name}</strong>, an admin of this server.</p>`,
  },
};

/** Before a passkey made here starts another person's session. */
export const signedInNote = (name: string | null) =>
  name === null
    ? null
    : html`<p class="note">This browser is signed in as <strong>${name}</strong>. Creating this passkey signs them out.</p>`;

export interface CreatePasskey {
  readonly ask: Ask;
  readonly link: Link;
  readonly name: string;
  readonly removesOld: boolean;
  readonly problem?: RefusalCode | undefined;
  /** Who is signed in to this browser now, when it is someone else. */
  readonly signedInAs: string | null;
}

export function createPasskeyPage(
  links: Links,
  { ask, link, name, removesOld, problem, signedInAs }: CreatePasskey,
): Html {
  const { title, says, fields, after } = WORDS[link.kind];
  return box(
    links,
    title,
    says,
    signedInNote(signedInAs),
    problemNote(problem),
    passkeyForm(
      links.createPasskey,
      ask,
      "Create a passkey",
      fields(name, removesOld),
    ),
    after(name, link),
  );
}

export function codesPage(
  links: Links,
  { codes, next }: { readonly codes: readonly string[]; readonly next: string },
): Html {
  return box(
    links,
    "Save your recovery codes",
    html`<p>If you lose your passkey, one of these codes lets you create a new one. Each code works once.</p>
<ul class="codes" role="list">${codes.map((code) => html`<li><code>${code}</code></li>`)}</ul>
<p class="note">Keep them somewhere safe, such as a password manager. You won't see them again.</p>
<div class="answers"><a class="button" href="${next}">I saved them</a><button type="button" class="quiet" data-copy-codes hidden>Copy the codes</button></div>`,
  );
}
