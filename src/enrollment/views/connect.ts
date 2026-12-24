// What to type in an AI client: this server's address, which every client
// needs, then the details from the file (decisions 0027 and 0031), in a box
// per client when the file names them. A value to copy is selected whole by
// one click; a note is only read; a secret waits behind a "show".

import type { ClientDetails, Detail, Details } from "../details.js";
import { type Html, html } from "../html.js";

export function connect(address: string, details: Details): Html {
  // A list that names no client is one group, without a name.
  const shared = details.find(({ client }) => client === null);
  return html`<h2>Connect your AI client</h2>
<p>Add this server to it as a remote MCP server, then sign in as you did here.</p>
<dl class="copy">
<dt>Address</dt><dd><code>${address}</code></dd>
${shared === undefined ? null : shared.details.map(item)}</dl>${
    shared === undefined && details.length > 0
      ? html`
<p>What else to type depends on your AI client.</p>${details.map(client)}`
      : null
  }`;
}

function client({ client, details }: ClientDetails): Html {
  return html`
<section class="client">
<h3>${client}</h3>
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
