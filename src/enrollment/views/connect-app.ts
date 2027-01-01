// What someone is asked when an app wants to reach their budgets. An app
// chooses its name itself, so what stands out is what it can't choose: the
// address its description is at, and the one the browser goes back to.

import { isThisComputer } from "../../connections/apps.js";
import type { ConnectRequest } from "../../connections/authorization-server.js";
import { type Html, html } from "../html.js";
import { type Links, REQUEST_FIELD } from "../links.js";
import { access, document, form, mark } from "./layout.js";

export interface AskView {
  readonly app: ConnectRequest;
  /** Who is signed in, as the provider calls them. */
  readonly label: string;
  readonly formToken: string;
  /** Null for someone of the principals file, whose budgets aren't here. */
  readonly budgets:
    | readonly { readonly name: string | null; readonly writes: boolean }[]
    | null;
  readonly days: number;
  /** Where to sign in with another account. */
  readonly useAnother: string;
}

export function askPage(links: Links, view: AskView): Html {
  const { app, label, formToken, budgets, days, useAnother } = view;
  return document(
    links,
    { title: `Let ${app.appName} in?`, looks: "sign-in ask" },
    html`<header></header>
<main>
${mark(links)}
<h1>Let ${app.appName} reach your ${(budgets?.length ?? 2) > 1 ? "budgets" : "budget"}?</h1>
<dl>
<dt>${app.documentHost === null ? "Who it is" : "Who it is, by its address"}</dt>
<dd>${
      app.documentHost === null
        ? "An app that an admin of this server added"
        : html`<strong class="host">${app.documentHost}</strong>`
    }</dd>
<dt>Where you go next</dt>
<dd>${
      isThisComputer(app.returnHost)
        ? html`An app on this computer (<strong>${app.returnHost}</strong>)`
        : html`<strong class="host">${app.returnHost}</strong>`
    }</dd>
<dt>What it can do</dt>
<dd>${may(budgets)}</dd>
</dl>
${warning(app)}<p class="hint">Only go on if you were connecting this app yourself, just now. It stays connected for up to ${days} ${days === 1 ? "day" : "days"}, or until you disconnect it on the page Connected apps.</p>
${form(
  links.connectApp,
  formToken,
  html`<input type="hidden" name="${REQUEST_FIELD}" value="${app.id}">
<div class="answers"><button name="answer" value="allow">Allow</button>
<button class="quiet" name="answer" value="refuse">Don't allow</button></div>`,
)}
<p class="hint">Signed in${label === "" ? null : html` as <strong>${label}</strong>`}. <a href="${useAnother}">Use another account</a></p>
</main>`,
  );
}

function may(budgets: AskView["budgets"]): Html {
  if (budgets === null) {
    return html`Reach the budgets this server has for you, to read them, and to change those where your write tools are on`;
  }
  return html`<ul class="reach" role="list">
${budgets.map(
  ({ name, writes }) =>
    html`<li>${name ?? "No name yet"} ${access(writes)}</li>\n`,
)}</ul>`;
}

/** For an app whose maker this server doesn't know, or that goes elsewhere. */
function warning({ documentHost, isKnown, returnHost }: ConnectRequest) {
  if (isKnown || documentHost === null) return null;
  const elsewhere = returnHost !== documentHost && !isThisComputer(returnHost);
  return html`<p class="note problem">This server doesn't know this app, and anyone can make one with any name. Allow it only if you trust <strong>${documentHost}</strong>${
    elsewhere ? html` and <strong>${returnHost}</strong>` : null
  } with what is in your budget.</p>
`;
}
