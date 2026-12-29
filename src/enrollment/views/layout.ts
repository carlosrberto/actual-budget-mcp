// What every page has around its own part, and the parts they share. Views
// are functions from data to HTML: they decide nothing.

import { type Content, type Html, html } from "../html.js";
import type { Links } from "../links.js";

/** What this server calls itself, on every page. */
const SERVER = "Actual Budget MCP";

/** The pages of the menu, in its order, by the part of the address. */
const PAGES = {
  home: "Budgets",
  key: "Add a budget",
  connect: "Connect an app",
  admin: "Users",
} as const;

export type MenuPage = keyof typeof PAGES;

export interface Layout {
  readonly links: Links;
  /** Who is signed in, when someone is. */
  readonly signedIn?: SignedIn | undefined;
}

export interface SignedIn {
  readonly label: string;
  readonly formToken: string;
  readonly isAdmin: boolean;
  /** The pages there are for them. */
  readonly menu: readonly MenuPage[];
}

/** `at`: the page of the menu this is, if it is one. */
export function page(
  layout: Layout,
  at: MenuPage | null,
  title: string,
  ...body: Content[]
): Html {
  const { links, signedIn } = layout;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="stylesheet" href="${links.style}">
<script src="${links.script}" defer></script>
</head>
<body${signedIn === undefined ? null : html` class="with-menu"`}>
<header>
<p class="server">${SERVER}</p>
${signedIn === undefined ? null : menu(links, signedIn, at)}
</header>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>
`;
}

function menu(links: Links, signedIn: SignedIn, at: MenuPage | null): Html {
  const { label, formToken } = signedIn;
  const own = signedIn.menu.filter((part) => part !== "admin");
  const item = (part: MenuPage) =>
    html`<li><a href="${links[part]}"${
      part === at ? html` aria-current="page"` : null
    }>${PAGES[part]}</a></li>\n`;
  return html`<nav aria-label="Pages">
<p id="menu-own">Your access</p>
<ul role="list" aria-labelledby="menu-own">
${own.map(item)}</ul>${
    signedIn.menu.includes("admin")
      ? html`
<p id="menu-server">Manage the server</p>
<ul role="list" aria-labelledby="menu-server">
${item("admin")}</ul>`
      : null
  }
</nav>
<div class="who"><span>Signed in${label === "" ? null : html` as <strong>${label}</strong>`}</span>
${form(links.signOut, formToken, html`<button class="quiet">Sign out</button>`)}</div>`;
}

/** Every form of the page: a POST, with the session's token. */
export function form(action: string, token: string, ...body: Content[]): Html {
  return html`<form method="post" action="${action}">
<input type="hidden" name="form_token" value="${token}">
${body}
</form>`;
}

/** What an AI app may do with a budget, in a word or three. */
export const access = (writes: boolean) =>
  writes
    ? html`<span class="badge can-write">Read and write</span>`
    : html`<span class="badge">Read-only</span>`;
