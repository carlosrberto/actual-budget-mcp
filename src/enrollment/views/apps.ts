// The apps someone let in, each with a button to end that.

import { type Html, html } from "../html.js";
import { form, type Layout, page } from "./layout.js";

export interface AppsView {
  readonly formToken: string;
  readonly apps: readonly {
    readonly id: string;
    readonly appName: string;
    readonly returnHost: string;
    readonly since: Date;
    readonly lastUsed: Date;
  }[];
}

const day = (at: Date) => at.toISOString().slice(0, 10);

export function appsPage(layout: Layout, { formToken, apps }: AppsView): Html {
  const { links } = layout;
  return page(
    layout,
    "apps",
    "Connected apps",
    apps.length === 0
      ? html`<p class="note">No app is connected. To connect one, add this server in your AI app.</p>`
      : html`<p>These apps reach your budgets. One you don't know, or no longer use, is
better disconnected: it stops working at once.</p>
<ul class="budgets" role="list">
${apps.map(
  ({ id, appName, returnHost, since, lastUsed }, index) =>
    html`<li class="budget" aria-labelledby="app-${index + 1}">
<div class="title"><h2 id="app-${index + 1}">${appName}</h2></div>
<p class="hint">${returnHost}. Connected ${day(since)}, last renewed ${day(lastUsed)}.</p>
${form(
  links.disconnect,
  formToken,
  html`<input type="hidden" name="id" value="${id}">
<button class="danger" aria-label="Disconnect ${appName}, connected ${day(since)}">Disconnect</button>`,
)}
</li>
`,
)}</ul>`,
  );
}
