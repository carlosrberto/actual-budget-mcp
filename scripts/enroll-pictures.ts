// Takes the pictures of the enrollment page that the docs show, in
// docs/images/, each in light and dark:
//   pnpm docs:pictures
// Vite runs it, as src/ is TypeScript that Node alone can't read.
// They are the page's own views, over invented data: no Actual, no provider,
// nothing saved. It needs Chrome: CHROME is its path, if it isn't found.
// Take them all again after a change to the page (website/README.md).

import { type ChildProcess, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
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
import { ICON } from "../src/enrollment/views/icon.js";
import { addPage } from "../src/enrollment/views/key.js";
import type { Layout, MenuPage } from "../src/enrollment/views/layout.js";
import { type Listed, peoplePage } from "../src/enrollment/views/people.js";
import { SCRIPT } from "../src/enrollment/views/script.js";
import { STYLE } from "../src/enrollment/views/style.js";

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
      signInAgain: links.signIn,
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

function chromePath(): string {
  const found = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((path) => path !== undefined && existsSync(path));
  if (found === undefined) throw new Error("no Chrome: set CHROME to its path");
  return found;
}

type Send = (method: string, params?: object) => Promise<Answer>;
interface Answer {
  readonly data?: string;
  readonly result?: { readonly value?: unknown };
}

/** Chrome writes the port it took in its profile, once it listens. */
async function portOf(profile: string): Promise<string> {
  const file = join(profile, "DevToolsActivePort");
  for (let tries = 0; tries < 100; tries++) {
    const port = existsSync(file) && readFileSync(file, "utf8").split("\n")[0];
    if (port) return port;
    await wait(100);
  }
  throw new Error("Chrome didn't start");
}

/** Chrome's one tab, by the DevTools protocol. */
async function connect(profile: string): Promise<Send> {
  const list = await fetch(`http://127.0.0.1:${await portOf(profile)}/json`);
  const tabs = (await list.json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const tab = tabs.find(({ type }) => type === "page");
  if (tab === undefined) throw new Error("Chrome has no tab");
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener("open", done));
  const waiting = new Map<number, (message: string) => void>();
  socket.addEventListener("message", ({ data }) => {
    const { id } = JSON.parse(String(data));
    waiting.get(id)?.(String(data));
    waiting.delete(id);
  });
  let last = 0;
  return (method, params = {}) =>
    new Promise((done, fail) => {
      const id = ++last;
      waiting.set(id, (message) => {
        const { result, error } = JSON.parse(message);
        if (error) fail(new Error(`${method}: ${error.message}`));
        else done(result);
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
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
  const { result } = await send("Runtime.evaluate", {
    expression: HEIGHT,
    awaitPromise: true,
    returnByValue: true,
  });
  await size(Math.max(LEAST, Number(result?.value)));
  const { data = "" } = await send("Page.captureScreenshot");
  return Buffer.from(data, "base64");
}

const profile = mkdtempSync(join(tmpdir(), "pictures-"));
const server = await serve();
let chrome: ChildProcess | undefined;
try {
  chrome = spawn(
    chromePath(),
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--hide-scrollbars",
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const send = await connect(profile);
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
  if (chrome?.pid !== undefined && chrome.exitCode === null) {
    const ended = new Promise((done) => chrome?.once("exit", done));
    chrome.kill();
    await ended;
  }
  server.closeAllConnections();
  server.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit();
