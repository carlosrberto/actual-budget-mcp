// The apps an admin added by hand, and the form that adds one.

import { type Html, html } from "../html.js";
import { form, type Layout, page } from "./layout.js";

export interface AdminAppsView {
  readonly formToken: string;
  readonly apps: readonly {
    readonly id: string;
    readonly name: string;
    readonly returnAddresses: readonly string[];
    /** There when it has a secret; never shown. */
    readonly secretHash: string | null;
  }[];
}

export function adminAppsPage(
  layout: Layout,
  { formToken, apps }: AdminAppsView,
): Html {
  const { links } = layout;
  return page(
    layout,
    "adminApps",
    "Added apps",
    html`<p>Claude, Claude Code and ChatGPT connect with just the server's address, so you don't
need to add them here. Add an app only if it asks for a client ID. Your users will find
the ID under Connect an app.</p>`,
    apps.map(
      ({ id, name, returnAddresses, secretHash }, index) =>
        html`<section class="client" aria-labelledby="app-${index + 1}">
<h2 id="app-${index + 1}">${name}</h2>
<dl class="copy">
<dt>Client ID</dt><dd><code>${id}</code></dd>
</dl>
<dl>
<dt>Return address</dt><dd>${returnAddresses[0] ?? ""}</dd>
<dt>Client secret</dt><dd>${
          secretHash === null
            ? "None"
            : "It has one, shown when the app was added. If it is lost, remove the app and add it again."
        }</dd>
</dl>
<details class="remove"><summary>Remove</summary>
<p>Every user who connected it is disconnected at once.</p>
${form(
  links.removeApp,
  formToken,
  html`<input type="hidden" name="id" value="${id}">
<button class="danger">Remove this app</button>`,
)}
</details>
</section>
`,
    ),
    html`<h2>Add an app</h2>
${form(
  links.adminApps,
  formToken,
  html`<label for="app-name">Name</label>
<input id="app-name" name="name" type="text" required maxlength="60" autocomplete="off" aria-describedby="app-name-hint">
<p class="hint" id="app-name-hint">Your users see this name when they are asked to allow the app.</p>
<label for="app-return">Return address</label>
<input id="app-return" name="return_address" type="text" required autocomplete="off" spellcheck="false" placeholder="https://app.example.com/callback" aria-describedby="app-return-hint">
<p class="hint" id="app-return-hint">Where the app sends people after they sign in. Copy it exactly from the app's documentation, which may call it a redirect URI or a callback URL.</p>
<label for="app-secret">Client secret</label>
<select id="app-secret" name="secret" aria-describedby="app-secret-hint">
<option value="no">None</option>
<option value="yes">Make one</option>
</select>
<p class="hint" id="app-secret-hint">Choose "Make one" only if the app requires a secret.</p>
<button>Add the app</button>`,
)}`,
  );
}

export const addedAppPage = (
  layout: Layout,
  { id, secret }: { readonly id: string; readonly secret: string },
): Html =>
  page(
    layout,
    "adminApps",
    "The app was added",
    html`<p class="note problem">Copy the secret now: this server keeps only what it needs to check it, and can't show it again.</p>
<dl class="copy">
<dt>Client ID</dt><dd><code>${id}</code></dd>
<dt>Client secret</dt><dd><code>${secret}</code></dd>
</dl>
<p><a href="${layout.links.adminApps}">Back to the added apps</a></p>`,
  );
