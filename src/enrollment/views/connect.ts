// What to type in an AI app: this server's address, which every client
// needs, then the details from the file (decisions 0027 and 0031), in a box
// per client when the file names them. A value to copy is selected whole by
// one click; a note is only read; a secret waits behind a "show".

import type { ClientDetails, Detail, Details } from "../details.js";
import { type Html, html } from "../html.js";
import { type Layout, page } from "./layout.js";

export const connectPage = (
  layout: Layout,
  address: string,
  details: Details,
): Html => page(layout, "connect", "Connect an app", connect(address, details));

export function connect(address: string, details: Details): Html {
  // The list's details that name no client go with the address; the file
  // never mixes both kinds, but neither is dropped if it did.
  const shared = details.filter(({ client }) => client === null);
  const named = details.filter(({ client }) => client !== null);
  return html`<p>Add this server to your AI app as a remote MCP server, then sign in as you did here.</p>
<dl class="copy">
<dt>Address</dt><dd><code>${address}</code></dd>
${shared.map(({ details }) => details.map(item))}</dl>${
    named.length > 0
      ? html`
<p>What else to type depends on your AI app.</p>${named.map(client)}`
      : null
  }`;
}

/** Named by its heading; the id is its place, so it is unique and plain. */
function client({ client, details }: ClientDetails, index: number): Html {
  const id = `client-${index + 1}`;
  return html`
<section class="client" aria-labelledby="${id}">
<h2 id="${id}">${client ?? ""}</h2>
<dl class="copy">
${details.map(item)}</dl>
</section>`;
}

function item({ label, value, secret, note }: Detail): Html {
  return html`<dt>${label}</dt><dd>${
    note
      ? value
      : secret
        ? html`<details><summary>Show</summary><code>${value}</code></details>`
        : html`<code>${value}</code>`
  }</dd>
`;
}
