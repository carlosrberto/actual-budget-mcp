// Where the page's parts are. This server sees them at the root, as it does
// `/mcp`; a browser, under whatever the public address has before it.

import { MCP_PATH } from "../transport/paths.js";

/** The path this server answers the page at. */
export const PAGE_PATH = "/enroll";

const PARTS = {
  home: "",
  style: "/style.css",
  icon: "/icon.svg",
  script: "/page.js",
  signIn: "/sign-in",
  callback: "/callback",
  signOut: "/sign-out",
  key: "/key",
  budget: "/budget",
  connect: "/connect",
  connectApp: "/connect-app",
  rename: "/rename",
  removeBudget: "/remove-budget",
  remove: "/remove",
  admin: "/admin",
  disable: "/admin/disable",
  enable: "/admin/enable",
  adminRemove: "/admin/remove",
  writesOn: "/admin/writes-on",
  writesOff: "/admin/writes-off",
} as const;

export type Part = keyof typeof PARTS;
export type Links = Readonly<Record<Part, string>>;

const under = (base: string) =>
  Object.fromEntries(
    Object.entries(PARTS).map(([part, path]) => [
      part,
      `${base}${PAGE_PATH}${path}`,
    ]),
  ) as Links;

/** The paths as this server is asked for them. */
export const PATHS = under("");

/** The same as a browser is, and the address the provider sends it back to. */
export function linksOf(publicUrl: string): {
  readonly links: Links;
  readonly redirectUri: string;
} {
  const { origin, pathname } = new URL(publicUrl);
  const links = under(pathname.slice(0, -MCP_PATH.length));
  return { links, redirectUri: `${origin}${links.callback}` };
}
