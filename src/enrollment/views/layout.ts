// What every page has around its own part, and the parts they share. Views
// are functions from data to HTML: they decide nothing.

import { type Content, type Html, html } from "../html.js";
import type { Links } from "../links.js";

/** What this server calls itself, on every page. */
const SERVER = "actual-budget-mcp";

export interface Layout {
  readonly links: Links;
  /** Who is signed in, when someone is. */
  readonly signedIn?: SignedIn | undefined;
}

export interface SignedIn {
  readonly label: string;
  readonly formToken: string;
  readonly isAdmin: boolean;
}

export function page(layout: Layout, title: string, ...body: Content[]): Html {
  const { links, signedIn } = layout;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="${links.style}">
</head>
<body>
<header>
<p class="server">${SERVER}</p>
${signedIn === undefined ? null : bar(links, signedIn)}
</header>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`;
}

function bar(links: Links, { label, formToken, isAdmin }: SignedIn): Html {
  return html`<span>Signed in${label === "" ? null : html` as <strong>${label}</strong>`}</span>
<nav><a href="${links.home}">Your access</a>${
    isAdmin ? html` <a href="${links.admin}">People</a>` : null
  }</nav>
${form(links.signOut, formToken, html`<button class="quiet">Sign out</button>`)}`;
}

/** Every form of the page: a POST, with the session's token. */
export function form(action: string, token: string, ...body: Content[]): Html {
  return html`<form method="post" action="${action}">
<input type="hidden" name="form_token" value="${token}">
${body}
</form>`;
}
