// The pages, each as a function from data to HTML.

import type { Html } from "../html.js";
import { html } from "../html.js";
import type { Refusal } from "../refusals.js";
import { type Layout, page } from "./layout.js";

const TITLE = "Connect your budget";

export function signedOutPage(layout: Layout): Html {
  return page(
    layout,
    TITLE,
    html`<p>Here you give this server access to your Actual budget, so that your
AI client can answer from it. You sign in, paste an API key you make in
Actual, and pick the budget.</p>
<p><a class="button" href="${layout.links.signIn}">Sign in</a></p>`,
  );
}

export function signedInPage(layout: Layout): Html {
  return page(layout, TITLE, html`<p>You are signed in.</p>`);
}

export function refusalPage(layout: Layout, refusal: Refusal): Html {
  return page(
    layout,
    refusal.title,
    html`<p class="note problem">${refusal.text}</p>
<p><a href="${layout.links.home}">Back to the start</a></p>`,
  );
}
