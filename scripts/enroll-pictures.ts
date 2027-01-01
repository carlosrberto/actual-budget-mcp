// Takes the pictures of the enrollment page that the docs show, in
// docs/images/, each in light and dark:
//   pnpm docs:pictures
// Vite runs it, as src/ is TypeScript that Node alone can't read.
// They are the page's own views, over invented data: no Actual, no provider,
// nothing saved. It needs Chrome: CHROME is its path, if it isn't found.
// Take them all again after a change to the page (website/README.md).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import type { Details } from "../src/enrollment/details.js";
import { linksOf } from "../src/enrollment/links.js";
import type {
  EnrolledBudget,
  EnrolledPerson,
} from "../src/enrollment/people.js";
import { adminAppsPage } from "../src/enrollment/views/admin-apps.js";
import { appsPage } from "../src/enrollment/views/apps.js";
import { connectPage } from "../src/enrollment/views/connect.js";
import { askPage } from "../src/enrollment/views/connect-app.js";
import { homePage } from "../src/enrollment/views/home.js";
import { howYouSignInPage } from "../src/enrollment/views/how-you-sign-in.js";
import { ICON } from "../src/enrollment/views/icon.js";
import { addPage } from "../src/enrollment/views/key.js";
import type { Layout, MenuPage } from "../src/enrollment/views/layout.js";
import { createPasskeyPage } from "../src/enrollment/views/passkeys.js";
import { type Listed, peoplePage } from "../src/enrollment/views/people.js";
import { SCRIPT } from "../src/enrollment/views/script.js";
import { STYLE } from "../src/enrollment/views/style.js";
import type { Passkey } from "../src/passkeys/accounts.js";
import { type Chrome, type Send, startChrome } from "../test/harness/chrome.js";

const FOLDER = resolve(import.meta.dirname, "../docs/images");
const ADDRESS = "https://mcp.example.com/mcp";
const ACTUAL = "https://actual.example.com";
const { links } = linksOf(ADDRESS);
const formToken = "invented";
/** The one in the menu: this version's. */
const { version } = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8"),
) as { version: string };

const layout = (label: string, menu: readonly MenuPage[]): Layout => ({
  links,
  version,
  hasApps: false,
  signedIn: { label, formToken, isAdmin: menu.includes("admin"), menu },
});
const ADMIN = layout("Alex Moreno", ["home", "key", "connect", "admin"]);

const budget = (
  syncId: string,
  name: string,
  writes: boolean,
  day: string,
): EnrolledBudget => ({
  syncId,
  name,
  writes,
  createdAt: `${day}T10:00:00.000Z`,
  changedAt: `${day}T10:00:00.000Z`,
  serverUrl: ACTUAL,
  sealed: { keyId: "", bytes: Buffer.alloc(0) },
  revision: 1,
});
const ALEX: EnrolledPerson = {
  id: "u-6f1a09c2d7e4",
  label: "Alex Moreno",
  issuer: "https://id.example.com",
  claim: "sub",
  identity: "invented",
  revision: 1,
  disabled: false,
  createdAt: "2026-12-01T10:12:00.000Z",
  changedAt: "2026-12-14T09:30:00.000Z",
  budgets: [
    budget(
      "3f0c1f52-7a0e-4a53-9f0b-1c5d2e8a7b60",
      "Household",
      true,
      "2026-12-01",
    ),
    budget("8d2e6b10-52c4-4f7d-8b8e-94a1f3c7d025", "Shop", false, "2026-12-14"),
  ],
};

const user = (
  id: string,
  label: string,
  state: Listed["state"],
  budgets: readonly (readonly [id: string, writes: boolean])[],
): Listed => ({
  id,
  label,
  state,
  budgets: budgets.map(([id, writes]) => ({ id, writes, elsewhere: false })),
  createdAt: ALEX.createdAt,
  changedAt: ALEX.changedAt,
});
const USERS = [
  user(ALEX.id, ALEX.label, "enrolled", [
    ["b-4c1f09a7d2e8", true],
    ["b-91be3370c5fa", false],
  ]),
  user("u-02be77a1c93d", "Sam Okafor", "enrolled", [["b-7d20e6b84f13", false]]),
  user("u-c55d10e8a2b6", "Robin Vale", "person-disabled", [
    ["b-0ae5c9127b6d", true],
  ]),
];

// As in the guide's connection-details.json (docs/setup/sign-in.md).
const toCopy = (label: string, value: string) => ({
  label,
  value,
  secret: false,
  note: false,
});
const DETAILS: Details = [
  {
    client: "Claude Code",
    details: [
      toCopy("Client ID", "claude-code"),
      toCopy("Callback port", "3118"),
    ],
  },
  { client: "Claude", details: [toCopy("Client ID", "claude")] },
  { client: "ChatGPT", details: [toCopy("Client ID", "chatgpt")] },
];

const home = {
  formToken,
  mayEnroll: true,
  isAllowed: true,
  serverUrl: ACTUAL,
  onward: null,
};

/** As in the mode where this server gives apps their tokens. */
const APPS_ADMIN: Layout = {
  ...layout("Alex Moreno", [
    "home",
    "key",
    "connect",
    "apps",
    "admin",
    "adminApps",
  ]),
  hasApps: true,
};
const connected = (
  appName: string,
  returnHost: string,
  since: string,
  lastUsed: string,
) => ({
  id: appName,
  appName,
  returnHost,
  since: new Date(since),
  lastUsed: new Date(lastUsed),
});

/** By the file's name; `width` is the window's. */
const PASSKEYS_ADMIN: Layout = {
  ...layout("Alex Moreno", [
    "home",
    "key",
    "connect",
    "apps",
    "howYouSignIn",
    "admin",
    "adminApps",
  ]),
  hasApps: true,
};
const passkey = (
  name: string,
  keptIn: string,
  added: string,
  used: string,
): Passkey => ({
  id: name,
  personId: ALEX.id,
  rpId: "mcp.example.com",
  name,
  keptIn,
  publicKey: new Uint8Array(),
  counter: 0,
  transports: [],
  backedUp: true,
  createdAt: Date.parse(added) / 1000,
  usedAt: Date.parse(used) / 1000,
});

const PICTURES = {
  "first-budget": {
    width: 1040,
    page: homePage(layout("Alex Moreno", ["home", "admin"]), {
      ...home,
      standing: { kind: "not-enrolled", row: null },
      budgets: null,
    }),
  },
  budgets: {
    width: 1040,
    page: homePage(ADMIN, {
      ...home,
      standing: { kind: "enrolled", row: ALEX },
      budgets: null,
    }),
  },
  "add-a-budget": {
    width: 1040,
    page: addPage(ADMIN, {
      formToken,
      budgets: null,
      person: ALEX,
      serverUrl: ACTUAL,
    }),
  },
  "connect-an-app": {
    width: 1040,
    page: connectPage(ADMIN, ADDRESS, { details: DETAILS, added: [] }),
  },
  "allow-an-app": {
    width: 720,
    page: askPage(links, {
      app: {
        id: "invented",
        appName: "Claude",
        documentHost: "claude.ai",
        isKnown: true,
        returnAddress: "https://claude.ai/api/mcp/auth_callback",
        returnHost: "claude.ai",
      },
      label: ALEX.label,
      formToken,
      budgets: ALEX.budgets,
      days: 180,
      useAnother: links.signIn,
    }),
  },
  "connected-apps": {
    width: 1040,
    page: appsPage(APPS_ADMIN, {
      formToken,
      apps: [
        connected("Claude", "claude.ai", "2026-12-14", "2026-12-31"),
        connected("Claude Code", "localhost", "2026-12-20", "2026-12-30"),
      ],
    }),
  },
  "add-an-app": {
    width: 1040,
    page: adminAppsPage(APPS_ADMIN, {
      formToken,
      apps: [
        {
          id: "5b0e7c1f9a3d4286b7e1c05f8d92a364",
          name: "Another app",
          returnAddresses: ["https://app.example.com/callback"],
          secretHash: null,
        },
      ],
    }),
  },
  "set-up-this-server": {
    width: 720,
    page: createPasskeyPage(links, {
      ask: {
        does: "create",
        options: "{}",
        sealed: "invented",
        goodForMs: 600_000,
      },
      removesOld: true,
      link: {
        id: "invented",
        hash: "invented",
        kind: "first-admin",
        personId: null,
        name: null,
        madeBy: null,
        createdAt: Date.parse("2027-01-01T13:40:00Z") / 1000,
        endsAt: Date.parse("2027-01-01T14:40:00Z") / 1000,
      },
      name: ALEX.label,
      signedInAs: null,
    }),
  },
  "how-you-sign-in": {
    width: 1040,
    page: howYouSignInPage(PASSKEYS_ADMIN, {
      formToken,
      passkeys: [
        passkey("Safari on Mac", "iCloud Keychain", "2026-12-01", "2026-12-31"),
        passkey("Edge on Windows", "Windows Hello", "2026-12-14", "2026-12-30"),
      ],
      once: "invented",
      justDone: null,
      provider: null,
      codesLeft: 7,
      now: new Date("2027-01-01T12:00:00Z"),
    }),
  },
  users: {
    width: 1280,
    page: peoplePage(ADMIN, { formToken, people: USERS, fileIds: [] }),
  },
} as const;

async function serve(): Promise<Server> {
  const files = new Map<string, readonly [type: string, text: string]>([
    [links.style, ["text/css", STYLE]],
    [links.icon, ["image/svg+xml", ICON]],
    [links.script, ["text/javascript", SCRIPT]],
    ...Object.entries(PICTURES).map(
      ([name, { page }]) => [`/${name}`, ["text/html", page.text]] as const,
    ),
  ]);
  const server = createServer((request, response) => {
    const [type, text] = files.get(request.url ?? "") ?? ["text/plain", ""];
    response.setHeader("Content-Type", `${type}; charset=utf-8`);
    response.end(text);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return server;
}

// Once the page is there, how tall it is, the menu not counted: that is as
// tall as the window.
const HEIGHT = `new Promise((done) => {
  const measure = () => done(Math.ceil(document.querySelector("main").getBoundingClientRect().bottom));
  document.readyState === "complete" ? measure() : addEventListener("load", measure);
})`;
/** The menu, with who is signed in below it, needs this much. */
const LEAST = 560;

async function take(send: Send, url: string, width: number, theme: string) {
  const size = (height: number) =>
    send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 2,
      mobile: false,
    });
  await send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: theme }],
  });
  await size(LEAST);
  await send("Page.navigate", { url });
  const { result } = await send<{ result: { value: unknown } }>(
    "Runtime.evaluate",
    {
      expression: HEIGHT,
      awaitPromise: true,
      returnByValue: true,
    },
  );
  await size(Math.max(LEAST, Number(result.value)));
  const { data } = await send<{ data: string }>("Page.captureScreenshot");
  return Buffer.from(data, "base64");
}

const server = await serve();
let chrome: Chrome | undefined;
try {
  chrome = await startChrome();
  const { send } = chrome.first;
  const { port } = server.address() as AddressInfo;
  mkdirSync(FOLDER, { recursive: true });
  for (const [name, { width }] of Object.entries(PICTURES)) {
    for (const theme of ["light", "dark"]) {
      const url = `http://127.0.0.1:${port}/${name}`;
      const file = `${name}-${theme}.png`;
      writeFileSync(join(FOLDER, file), await take(send, url, width, theme));
      process.stdout.write(`docs/images/${file}\n`);
    }
  }
} finally {
  await chrome?.stop();
  server.closeAllConnections();
  server.close();
}
process.exit();
