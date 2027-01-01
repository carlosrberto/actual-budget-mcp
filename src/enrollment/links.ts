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
  signInAtProvider: "/sign-in/service",
  callback: "/callback",
  signOut: "/sign-out",
  join: "/join",
  createPasskey: "/create-passkey",
  signInOptions: "/sign-in-options",
  addPasskey: "/sign-in-options/add",
  renamePasskey: "/sign-in-options/rename",
  removePasskey: "/sign-in-options/remove",
  newCodes: "/sign-in-options/new-codes",
  linkAtProvider: "/sign-in-options/service",
  linkAccount: "/sign-in-options/link",
  unlinkAccount: "/sign-in-options/unlink",
  confirm: "/confirm",
  confirmAtProvider: "/confirm/service",
  recover: "/recover",
  replacePasskey: "/recover/create-passkey",
  key: "/key",
  budget: "/budget",
  connect: "/connect",
  connectApp: "/connect-app",
  apps: "/apps",
  disconnect: "/apps/disconnect",
  rename: "/rename",
  removeBudget: "/remove-budget",
  remove: "/remove",
  admin: "/admin",
  disable: "/admin/disable",
  enable: "/admin/enable",
  role: "/admin/role",
  reset: "/admin/reset",
  invite: "/admin/invite",
  cancelInvitation: "/admin/invite/cancel",
  adminRemove: "/admin/remove",
  writesOn: "/admin/writes-on",
  writesOff: "/admin/writes-off",
  adminApps: "/admin/apps",
  removeApp: "/admin/apps/remove",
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

/**
 * The same as a browser is, whose address may be one of its own
 * (`browserUrl`, decision 0054); where the page is, for what has to be asked
 * there; and the address the provider sends it back to.
 */
export function linksOf(
  publicUrl: string,
  browserUrl: string | null = null,
): {
  readonly links: Links;
  readonly page: URL;
  readonly redirectUri: string;
} {
  const page = new URL(browserUrl ?? publicUrl.slice(0, -MCP_PATH.length));
  const links = under(page.pathname === "/" ? "" : page.pathname);
  return { links, page, redirectUri: `${page.origin}${links.callback}` };
}

/** What says, in the address of Sign-in options, where someone comes from. */
export const PASSKEY_MADE = "made=passkey";
export const ACCOUNTS_LINKED = "made=link";

/** What names the request of an app that waits, in an address or a form. */
export const REQUEST_FIELD = "request";

/** What says, in the address to sign in at, to ask who they are again. */
export const ASK_WHO_FIELD = "ask-who";

/** As the maker of tokens makes them: nothing that an address would read. */
export const isRequestId = (text: string): boolean =>
  /^[\w-]{1,100}$/.test(text);

/** The page that asks whether to let an app in, for its request. */
export const askAt = (links: Links, requestId: string): string =>
  `${links.connectApp}?${REQUEST_FIELD}=${encodeURIComponent(requestId)}`;
