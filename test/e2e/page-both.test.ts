// A server where people sign in with a passkey or at a provider, here Keycloak,
// which says when someone signed in: each way opens the same account, with the
// same budget and the same app. In a real Chrome, over HTTPS.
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
import { startChrome } from "../harness/chrome.js";
import { createCleanup } from "../harness/cleanup.js";
import { type HttpsFront, startHttpsFront } from "../harness/https-front.js";
import {
  ADMINS,
  CONTAINER_HOOK_MS,
  ENROLLERS,
  emailOf,
  type OidcProvider,
  PAGE_CLIENT_ID,
  PAGE_CLIENT_SECRET,
  type PersonName,
  startKeycloak,
} from "../harness/oidc-providers.js";
import { type PageFiles, pageFiles } from "./enrolled.js";
import { context, tempRoot } from "./helpers.js";
import { freePort, type HttpServer, startHttp } from "./http.js";
import { leakedSecrets } from "./mcp.js";
import { type PlayedApp, playedApp } from "./oauth-app.js";
import { accountsOf, whoseAccounts } from "./page-enroll.js";
import { type PasskeyBrowser, passkeyBrowser } from "./passkey-browser.js";

const DOCUMENT = "https://app.example.com/client.json";
const SERVICE_SAYS = "Sign in to your account";

const cleanup = createCleanup();
afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

const { userA, userB, serverEntry, serverUrl } = context();
let front: HttpsFront;
let provider: OidcProvider;
let server: HttpServer;
let files: PageFiles;
let env: Record<string, string>;
/** In the group at the provider, and someone with an account of this server's. */
let kim: PasskeyBrowser;
let alex: PasskeyBrowser;
let kimApp: PlayedApp;
let alexApp: PlayedApp;
const secrets: string[] = [userA.apiKey, userB.apiKey, PAGE_CLIENT_SECRET];

const page = (path = "") => `${front.origin}/enroll${path}`;
const how = (by: PasskeyBrowser) => by.open(page("/how-you-sign-in"));

/** Types what the provider asks for, and is sent back. */
const signInThere = async (by: PasskeyBrowser, name: PersonName) => {
  await by.sees(SERVICE_SAYS);
  for (const [field, value] of Object.entries(provider.form(name))) {
    await by.type(field, value);
  }
  await by.press("Sign In");
  await by.isAt(front.origin);
};

/** The provider asks again for whoever it knows: their password alone. */
const signInThereAgain = async (by: PasskeyBrowser, name: PersonName) => {
  await by.isAt(new URL(provider.issuer).origin);
  await by.type("password", provider.form(name).password ?? "");
  await by.press("Sign In");
  await by.isAt(front.origin);
};

const addBudget = async (by: PasskeyBrowser, apiKey: string) => {
  await by.sees("Your Actual key");
  await by.type("api_key", apiKey);
  await by.press("Check the key");
};

const connectApp = async (by: PasskeyBrowser) => {
  const app = await cleanup.add(
    playedApp(`${front.origin}/mcp`, () => ({ document: DOCUMENT })),
  );
  await by.open((await app.begin()).href);
  await by.press("Allow");
  await app.finish(await by.isAt(app.returnAddress));
  return app;
};

const readsOf = async (app: PlayedApp) => {
  const client = await app.connect();
  try {
    return await accountsOf(client);
  } finally {
    await client.close();
  }
};
const kimReads = async () => whoseAccounts(await readsOf(kimApp), userA, userB);
const alexReads = async () =>
  whoseAccounts(await readsOf(alexApp), userB, userA);

const keepCodes = async (by: PasskeyBrowser) => {
  await by.sees("Save your recovery codes");
  secrets.push(...(await by.textsOf(".codes code")));
  await by.press("I saved them");
};

const signOut = async (by: PasskeyBrowser) => {
  await by.open(page());
  await by.press("Sign out");
  await by.sees("Sign in another way");
};

beforeAll(async () => {
  const port = await freePort();
  front = await cleanup.add(startHttpsFront(port));
  const publicUrl = `${front.origin}/mcp`;
  provider = await cleanup.add(startKeycloak(publicUrl, page("/callback")));
  files = await pageFiles(serverUrl);
  const keyPath = join(await tempRoot(), "signing-key");
  await writeFile(keyPath, newSigningKey(), { mode: 0o600 });
  const secretPath = join(await tempRoot(), "client-secret");
  await writeFile(secretPath, `${PAGE_CLIENT_SECRET}\n`, { mode: 0o600 });
  env = {
    [ENV.httpPort]: String(port),
    [ENV.authMode]: "oauth",
    [OIDC_ENV.publicUrl]: publicUrl,
    [OIDC_ENV.oidcIssuer]: provider.issuer,
    [OAUTH_ENV.signingKeyFile]: keyPath,
    [ENROLL_ENV.signIn]: "both",
    [ENROLL_ENV.clientId]: PAGE_CLIENT_ID,
    [ENROLL_ENV.clientSecretFile]: secretPath,
    [ENROLL_ENV.allowed]: ENROLLERS,
    [ENROLL_ENV.admins]: ADMINS,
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
  const chrome = await cleanup.add(startChrome([front.chromeFlag]));
  kim = await passkeyBrowser(chrome);
  alex = await passkeyBrowser(chrome);
}, CONTAINER_HOOK_MS);

it("someone of the provider's gets in there, and adds a budget and an app", async () => {
  await kim.open(page());
  await kim.press("Sign in another way");
  await signInThere(kim, "user-a");
  await addBudget(kim, userA.apiKey);
  await kim.press("Use this budget");
  await kim.sees("Connect an app");
  kimApp = await connectApp(kim);
  expect(await kimReads()).toBe("theirs");
});

it("a passkey they add opens the same account", async () => {
  await how(kim);
  await kim.sees(`Linked to ${emailOf("user-a")}.`);
  await kim.press("Add a passkey");
  await kim.press("Create a passkey");
  await keepCodes(kim);
  await kim.sees("You have 8 of 8 codes left.");
  await signOut(kim);
  await kim.press("Sign in with a passkey");
  await kim.sees("Connect an app");
  expect(await kim.textsOf("li.budget")).toHaveLength(1);
  expect(await kimReads()).toBe("theirs");
});

it("unlinked, the provider lets them in no more, and their passkey does", async () => {
  await how(kim);
  await kim.press("Unlink it");
  await kim.sees("Link my account");
  expect(await kimReads()).toBe("theirs");
  await signOut(kim);
  await kim.press("Sign in another way");
  await kim.sees("Sign in with your passkey, then link it again");
  await kim.open(page());
  await kim.press("Sign in with a passkey");
  await kim.sees("Connect an app");
});

it("linked again, both open the account as it was", async () => {
  await how(kim);
  await kim.press("Link my account");
  await signInThereAgain(kim, "user-a");
  await kim.sees("Link this account?");
  await kim.press("Link the account");
  await kim.sees("Your accounts are linked.");
  expect(await kimReads()).toBe("theirs");
});

it("two accounts with budgets are never joined", async () => {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [serverEntry, "enrollment", "admin-link"],
    { env: { PATH: process.env.PATH ?? "", ...env } },
  );
  const link = stdout.trim();
  secrets.push(link.split("#")[1] ?? "?");
  await alex.open(link);
  await alex.type("name", "Alex Moreno");
  await alex.press("Create a passkey");
  await keepCodes(alex);
  await addBudget(alex, userB.apiKey);
  await alex.type("encryption_password", userB.encryptionPassword ?? "");
  await alex.press("Use this budget");
  await alex.sees("Connect an app");
  alexApp = await connectApp(alex);
  await how(alex);
  await alex.press("Link my account");
  await signInThere(alex, "user-a");
  // It is linked to the account it is of, which has a budget.
  await alex.sees("These accounts can't be linked yet");
  await alex.press("Back");
  await alex.sees("Link my account");
  expect([await kimReads(), await alexReads()]).toEqual(["theirs", "theirs"]);
});

it("someone invited links theirs, and opens their account there", async () => {
  await alex.press("Link my account");
  await alex.isAt(new URL(provider.issuer).origin);
  // Keycloak knows who was here last, and lets one say they are another.
  await alex.press("Restart login");
  await signInThere(alex, "user-b");
  await alex.sees("Link this account?");
  await alex.sees(emailOf("user-b"));
  await alex.press("Link the account");
  await alex.sees("You can sign in with it too.");
  await signOut(alex);
  await alex.press("Sign in another way");
  await alex.sees("Alex Moreno");
  expect(await alex.textsOf("li.budget")).toHaveLength(1);
  expect(await alexReads()).toBe("theirs");
});

it("who lost their passkey replaces it, with the provider alone", async () => {
  await signOut(kim);
  await kim.changeDevice();
  await kim.press("Sign in another way");
  await kim.sees("Connect an app");
  // Keycloak said they signed in less than five minutes ago, so the page would
  // ask only later. This is where it would send them.
  await kim.open(page("/confirm?to=passkeys"));
  await kim.press("I can't use my passkey: sign in again instead");
  await signInThereAgain(kim, "user-a");
  await kim.isAt(page("/how-you-sign-in"));
  await kim.press("Remove");
  await kim.sees("It's your only passkey");
  await kim.press("Remove this passkey");
  await kim.sees("You have none yet.");
  await kim.press("Add a passkey");
  await kim.press("Create a passkey");
  await keepCodes(kim);
  await signOut(kim);
  await kim.press("Sign in with a passkey");
  await kim.sees("Connect an app");
  expect(await kimReads()).toBe("theirs");
});

it("the log has none of it", () => {
  const given = [kimApp, alexApp].flatMap((app) => app.given);
  expect(
    leakedSecrets(server.stderr() + server.stdout(), [
      ...secrets,
      ...given.filter((one) => one !== ""),
    ]),
  ).toEqual([]);
  expect(secrets).not.toContain("?");
});
