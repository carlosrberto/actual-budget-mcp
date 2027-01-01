// A server where people sign in with a passkey, and no provider: from an empty
// one and the command's link to an AI app that reads a budget, then everything
// that lets someone in or back in. In a real Chrome, over HTTPS.
//
// The tests are in order: each goes on from the one before.

import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";
import { OAUTH_ENV } from "../../src/auth/oauth-mode.js";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENV } from "../../src/config.js";
import { createAppRows } from "../../src/connections/app-rows.js";
import { newSigningKey } from "../../src/connections/signing-key.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import { sealingKeysFrom } from "../../src/storage/key-file.js";
import { createRowSealer } from "../../src/storage/row-seal.js";
import { type Chrome, startChrome } from "../harness/chrome.js";
import { createCleanup } from "../harness/cleanup.js";
import { type HttpsFront, startHttpsFront } from "../harness/https-front.js";
import { type PageFiles, pageFiles } from "./enrolled.js";
import { context, tempRoot } from "./helpers.js";
import { freePort, type HttpServer, rawCall, startHttp } from "./http.js";
import { leakedSecrets } from "./mcp.js";
import { type PlayedApp, playedApp } from "./oauth-app.js";
import { accountsOf, whoseAccounts } from "./page-enroll.js";
import { type PasskeyBrowser, passkeyBrowser } from "./passkey-browser.js";

const DOCUMENT = "https://app.example.com/client.json";

const cleanup = createCleanup();
afterAll(() => cleanup.stop());

const { userA, userB, serverEntry, serverUrl } = context();
let chrome: Chrome;
let front: HttpsFront;
let server: HttpServer;
let files: PageFiles;
let env: Record<string, string>;
let alex: PasskeyBrowser;
let sam: PasskeyBrowser;
let alexApp: PlayedApp;
let samApp: PlayedApp;
let codes: readonly string[];
/** Nothing of these may be in the log. */
const secrets: string[] = [userA.apiKey, userB.apiKey];

const page = (path = "") => `${front.origin}/enroll${path}`;

const adminLink = async (...args: string[]) => {
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    [serverEntry, "enrollment", "admin-link", ...args],
    { env: { PATH: process.env.PATH ?? "", ...env } },
  );
  const link = stdout.trim();
  secrets.push(link.split("#")[1] ?? "?");
  return { link, stderr };
};

/** The one a page shows to be sent to someone. */
const linkShown = async (by: PasskeyBrowser) => {
  const [link = ""] = await by.textsOf("dl.copy code");
  secrets.push(link.split("#")[1] ?? "?");
  return link;
};

const codesShown = async (by: PasskeyBrowser) => {
  await by.sees("Save your recovery codes");
  const shown = await by.textsOf(".codes code");
  secrets.push(...shown);
  return shown;
};

const addBudget = async (by: PasskeyBrowser, apiKey: string, name: string) => {
  await by.sees("Your Actual key");
  await by.type("api_key", apiKey);
  await by.press("Check the key");
  await by.press(name);
  await by.sees("Connect an app");
};

/** An app their person connects from its first request to "Allow". */
const connectApp = async (by: PasskeyBrowser) => {
  const app = await cleanup.add(
    playedApp(`${front.origin}/mcp`, () => ({ document: DOCUMENT })),
  );
  await by.open((await app.begin()).href);
  return app;
};

const allow = async (by: PasskeyBrowser, app: PlayedApp) => {
  await by.press("Allow");
  await app.finish(await by.isAt(app.returnAddress));
};

/** Sam's budget, which is encrypted. */
const addSamsBudget = async () => {
  await sam.sees("Your Actual key");
  await sam.type("api_key", userB.apiKey);
  await sam.press("Check the key");
  await sam.type("encryption_password", userB.encryptionPassword ?? "");
  await sam.press("Use this budget");
  await sam.sees("Connect an app");
};

/** What its token gets at `/mcp`. */
const statusOf = async (app: PlayedApp) =>
  (
    await rawCall(`${front.origin}/mcp`, {
      Authorization: `Bearer ${app.tokens().access_token}`,
    })
  ).status;

/** Alex turns Sam's switch, and sees it turned. */
const turnSam = async (to: "Enabled" | "Disabled") => {
  await alex.press("Access of Sam Okafor");
  await expect
    .poll(() => alex.textsOf('td[data-label="State"] span'), {
      timeout: 20_000,
    })
    .toEqual(["Enabled", to]);
};

const readsOf = async (app: PlayedApp) => {
  const client = await app.connect();
  try {
    return await accountsOf(client);
  } finally {
    await client.close();
  }
};

beforeAll(async () => {
  const port = await freePort();
  front = await cleanup.add(startHttpsFront(port));
  files = await pageFiles(serverUrl);
  const keyPath = join(await tempRoot(), "signing-key");
  await writeFile(keyPath, newSigningKey(), { mode: 0o600 });
  env = {
    [ENV.httpPort]: String(port),
    [ENV.authMode]: "oauth",
    [OIDC_ENV.publicUrl]: `${front.origin}/mcp`,
    [OAUTH_ENV.signingKeyFile]: keyPath,
    [ENROLL_ENV.signIn]: "passkeys",
    ...files.env,
  };
  server = await cleanup.add(startHttp(env));
  // No document at a private address is read, so it is put where the server
  // keeps one it has read (oauth-dex.test.ts).
  files.withPeople((_, database) =>
    createAppRows({
      database,
      sealer: createRowSealer(sealingKeysFrom(files.sealingKey)),
      now: () => new Date(),
    }).keepCopy({
      app: {
        id: DOCUMENT,
        name: "An app",
        returnAddresses: ["http://localhost/callback"],
        secretHash: null,
      },
      readAt: Math.floor(Date.now() / 1000),
    }),
  );
  chrome = await cleanup.add(startChrome([front.chromeFlag]));
  alex = await passkeyBrowser(chrome);
  sam = await passkeyBrowser(chrome);
});

it("the command's link makes the first admin", async () => {
  const { link, stderr } = await adminLink();
  expect(link.startsWith(page("/join#"))).toBe(true);
  expect(stderr).not.toContain(link.split("#")[1]);
  await alex.open(link);
  await alex.sees("Set up this server");
  // Its secret isn't left in the address, for whoever looks at the screen.
  expect((await alex.isAt(page("/join"))).hash).toBe("");
  await alex.type("name", "Alex Moreno");
  await alex.press("Create a passkey");
  codes = await codesShown(alex);
  expect(codes).toHaveLength(8);
  await alex.press("I saved them");
  await addBudget(alex, userA.apiKey, "Use this budget");
});

it("an app connects, and reads their budget", async () => {
  alexApp = await connectApp(alex);
  await allow(alex, alexApp);
  expect(whoseAccounts(await readsOf(alexApp), userA, userB)).toBe("theirs");
});

it("the passkey signs in, on the way to another app", async () => {
  await alex.open(page());
  await alex.press("Sign out");
  await alex.sees("I can't use my passkey");
  const app = await connectApp(alex);
  await alex.press("Sign in with a passkey");
  await allow(alex, app);
  expect(whoseAccounts(await readsOf(app), userA, userB)).toBe("theirs");
});

it("someone invited joins, and reads their own budget alone", async () => {
  await alex.open(page("/admin"));
  await alex.press("Invite someone");
  await alex.type("name", "Sam Okafor");
  await alex.press("Create the link");
  await alex.sees("Send this link to Sam Okafor");
  await sam.open(await linkShown(alex));
  await sam.sees("You're invited");
  await sam.press("Create a passkey");
  await codesShown(sam);
  await sam.press("I saved them");
  await addSamsBudget();
  samApp = await connectApp(sam);
  await allow(sam, samApp);
  expect(whoseAccounts(await readsOf(samApp), userB, userA)).toBe("theirs");
});

it("someone stopped is out at once, and so is an app on its way", async () => {
  expect(await statusOf(samApp)).toBe(200);
  // One that they allowed, and that hasn't come for its token.
  const allowed = await connectApp(sam);
  await sam.press("Allow");
  const at = await sam.isAt(allowed.returnAddress);
  // And one that waits for them to say so.
  const asking = await connectApp(sam);
  await sam.sees("Allow");
  await alex.open(page("/admin"));
  await turnSam("Disabled");
  expect(await statusOf(samApp)).toBe(401);
  await sam.press("Allow");
  await sam.press("Sign in with a passkey");
  await sam.sees("An admin of this server stopped it.");
  await turnSam("Enabled");
  // Being let back in brings none of them back.
  expect(await statusOf(samApp)).toBe(401);
  await expect(allowed.finish(at)).rejects.toThrow();
  expect([...allowed.given, ...asking.given]).toEqual([]);
  samApp = await connectApp(sam);
  await sam.press("Sign in with a passkey");
  await allow(sam, samApp);
  expect(whoseAccounts(await readsOf(samApp), userB, userA)).toBe("theirs");
});

it("a recovery code gives a new passkey, and the budget stays", async () => {
  await alex.open(page());
  await alex.press("Sign out");
  await alex.changeDevice();
  await alex.press("I can't use my passkey");
  await alex.type("code", (codes[0] ?? "").toLowerCase());
  await alex.press("Continue");
  await alex.sees("Your code works. You'll have 7 left after this.");
  await alex.press("Create a passkey");
  await alex.sees("You have 7 of 8 codes left.");
  expect(await alex.textsOf("li.budget")).toHaveLength(1);
  expect(whoseAccounts(await readsOf(alexApp), userA, userB)).toBe("theirs");
});

it("the command gives an admin a new passkey, beside the server", async () => {
  await alex.open(page());
  await alex.press("Sign out");
  await alex.changeDevice();
  const { link, stderr } = await adminLink();
  expect(stderr).toContain("Alex Moreno");
  await alex.open(link);
  await alex.sees("Remove my old passkeys");
  await alex.press("Create a passkey");
  await codesShown(alex);
  await alex.press("I saved them");
  await alex.sees("Connect an app");
  expect(whoseAccounts(await readsOf(alexApp), userA, userB)).toBe("theirs");
});

it("a page left open asks no device, and one loaded again tells the truth", async () => {
  await alex.changeDevice();
  const { link } = await adminLink();
  await alex.open(link);
  await alex.sees("Remove my old passkeys");
  // No form waits for a device that could answer too late.
  await alex.leaveOpen(6 * 60_000);
  await alex.press("Create a passkey");
  await alex.sees("That took too long");
  expect(await alex.passkeysOnDevice()).toBe(0);
  await alex.press("Create a passkey");
  await codesShown(alex);
  expect(await alex.passkeysOnDevice()).toBe(1);
  await alex.reload();
  await alex.sees("Your passkey was created.");
});

it("a reset gives someone a new passkey, and takes their key and apps", async () => {
  await alex.open(page("/admin"));
  // Their own row has none.
  await alex.press("Reset sign-in");
  await alex.sees("Reset Sam Okafor's sign-in?");
  await alex.press("Create the link");
  await alex.sees("Send this link to Sam Okafor");
  const link = await linkShown(alex);
  expect(whoseAccounts(await readsOf(samApp), userB, userA)).toBe("theirs");
  await sam.changeDevice();
  await sam.open(link);
  await sam.press("Create a passkey");
  await codesShown(sam);
  await sam.press("I saved them");
  await sam.sees("You aren't connected yet.");
  expect(await statusOf(samApp)).toBe(401);
  await expect(readsOf(samApp)).rejects.toThrow();
  expect(whoseAccounts(await readsOf(alexApp), userA, userB)).toBe("theirs");
});

it("someone removed is out at once", async () => {
  await addSamsBudget();
  samApp = await connectApp(sam);
  await allow(sam, samApp);
  expect(await statusOf(samApp)).toBe(200);
  await alex.open(page("/admin"));
  await alex.press("Remove this user", "Sam Okafor");
  await expect
    .poll(() => alex.textsOf('td[data-label="State"] span'), {
      timeout: 20_000,
    })
    .toEqual(["Enabled"]);
  expect(await statusOf(samApp)).toBe(401);
  await sam.open(page());
  await sam.press("Sign in with a passkey");
  await sam.sees("That passkey");
});

it("the log has none of it", () => {
  const given = [alexApp, samApp].flatMap((app) => app.given);
  expect(
    leakedSecrets(server.stderr() + server.stdout(), [
      ...secrets,
      ...given.filter((one) => one !== ""),
    ]),
  ).toEqual([]);
  expect(secrets).not.toContain("?");
});
