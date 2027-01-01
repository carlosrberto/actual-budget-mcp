// The `oauth` mode, with people who sign in at Dex: AI apps connect with this
// server's address, get its own tokens, and stay connected with the provider
// stopped. An access token lasts a minute here, so that a test can wait for
// its end.
//
// This server reads no app's document at a private address, as a test's would
// be (src/connections/careful-fetch.test.ts), so the document is put in the
// database as the server keeps one it has read.
//
// The tests are in order: each goes on from the one before.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OAUTH_ENV } from "../../src/auth/oauth-mode.js";
import { ENV } from "../../src/config.js";
import { createAppRows } from "../../src/connections/app-rows.js";
import {
  newSigningKey,
  SIGNING_ALGORITHM,
  signingKeyFrom,
} from "../../src/connections/signing-key.js";
import { sealingKeysFrom } from "../../src/enrollment/key-file.js";
import { createRowSealer } from "../../src/enrollment/row-seal.js";
import { createCleanup } from "../harness/cleanup.js";
import {
  CONTAINER_HOOK_MS,
  type OidcProvider,
  type PersonName,
  startDex,
} from "../harness/oidc-providers.js";
import { Browser } from "./browser.js";
import { context, tempRoot } from "./helpers.js";
import { freePort, rawCall, startHttp } from "./http.js";
import { leakedSecrets } from "./mcp.js";
import { type Identity, type PlayedApp, playedApp } from "./oauth-app.js";
import {
  DEX_PAGE,
  type PageServer,
  signedIn,
  startPageServer,
} from "./page.js";
import { accountsOf, enroll, whoseAccounts } from "./page-enroll.js";
import { claimsOf } from "./sign-in.js";

const DOCUMENT = "https://app.example.com/client.json";
/** Past the minute of an access token, and of a replaced refresh token. */
const A_MINUTE_MS = 64_000;

const cleanup = createCleanup();
afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

/** One that a test may stop before the end. */
function stoppedOnce(provider: OidcProvider): OidcProvider {
  let stopped: Promise<void> | undefined;
  return {
    ...provider,
    stop: () => {
      stopped ??= provider.stop();
      return stopped;
    },
  };
}

/** The server in the `oauth` mode, with user A and user B enrolled. */
async function startOauthServer(browserHost?: string): Promise<PageServer> {
  const { userA, userB } = context();
  const keyPath = join(await tempRoot(), "signing-key");
  await writeFile(keyPath, newSigningKey(), { mode: 0o600 });
  const port = await freePort();
  const page = await startPageServer(
    cleanup,
    async ({ callback }) => stoppedOnce(await startDex(port, callback)),
    ({ browserUrl }) => ({
      ...DEX_PAGE,
      [ENV.authMode]: "oauth",
      [OAUTH_ENV.signingKeyFile]: keyPath,
      [OAUTH_ENV.tokenMinutes]: "1",
      ...(browserHost === undefined
        ? {}
        : { [OAUTH_ENV.browserUrl]: browserUrl }),
    }),
    browserHost === undefined ? {} : { browserHost },
  );
  await enroll(await signedIn(page, "user-a"), userA.apiKey, userA);
  await enroll(await signedIn(page, "user-b"), userB.apiKey, userB);
  const { files } = page;
  files.withPeople((_, database) =>
    createAppRows({
      database,
      sealer: createRowSealer(sealingKeysFrom(files.sealingKey)),
      now: () => new Date(),
    }).keepCopy({
      app: {
        id: DOCUMENT,
        name: "An app",
        // As an app on someone's computer has it: with whatever port.
        returnAddresses: ["http://localhost/callback"],
        secretHash: null,
      },
      readAt: Math.floor(Date.now() / 1000),
    }),
  );
  return page;
}

const byDocument = (): Identity => ({ document: DOCUMENT });

/** An app, connected by someone from its first request to their "Allow". */
async function connectedBy(
  { publicUrl, provider }: Pick<PageServer, "publicUrl" | "provider">,
  name: PersonName,
  identityAt: Parameters<typeof playedApp>[1] = byDocument,
): Promise<{ readonly app: PlayedApp; readonly browser: Browser }> {
  const app = await cleanup.add(playedApp(publicUrl, identityAt));
  const browser = new Browser();
  await browser.open((await app.begin()).href);
  await browser.submit(provider.form(name));
  expect(browser.page.html).toContain(">Allow</button>");
  await browser.submit({ answer: "allow" }, "/connect-app");
  await app.finish(browser.page.url);
  return { app, browser };
}

describe("apps with this server's own tokens", () => {
  const { userA, userB, userD } = context();
  let page: PageServer;
  let own: PlayedApp;
  const apps: PlayedApp[] = [];
  const secrets: string[] = [];
  const logs: string[] = [];

  const connect = async (name: PersonName) => {
    const { app } = await connectedBy(page, name);
    apps.push(app);
    return app;
  };
  const statusWith = async (accessToken: string) =>
    (
      await rawCall(page.publicUrl, {
        Authorization: `Bearer ${accessToken}`,
      })
    ).status;
  const statusOf = (app: PlayedApp) => statusWith(app.tokens().access_token);
  /** A renewal by hand, with what the app had. */
  const renew = async (refreshToken: string | undefined) => {
    const answer = await fetch(new URL("/token", page.publicUrl), {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken ?? "",
        client_id: DOCUMENT,
        resource: page.publicUrl,
      }),
    });
    const body = (await answer.json()) as Record<string, string>;
    secrets.push(
      ...[body.access_token, body.refresh_token].filter(
        (token) => token !== undefined,
      ),
    );
    return { status: answer.status, body };
  };
  const subjectOf = (app: PlayedApp) =>
    String(claimsOf(app.tokens().access_token).sub);
  const connectionOf = (app: PlayedApp) =>
    String(claimsOf(app.tokens().access_token).connection);

  beforeAll(async () => {
    page = await startOauthServer();
  }, CONTAINER_HOOK_MS);

  it("one that says who it is connects with the address alone, to its person's budget", async () => {
    own = await connect("user-a");
    const ofB = await connect("user-b");
    const answers = [
      await accountsOf(await own.connect()),
      await accountsOf(await ofB.connect()),
    ];
    expect(whoseAccounts(answers[0] ?? "", userA, userB)).toBe("theirs");
    expect(whoseAccounts(answers[1] ?? "", userB, userA)).toBe("theirs");
    expect(claimsOf(own.tokens().access_token)).toMatchObject({
      aud: page.publicUrl,
      iss: new URL(page.publicUrl).origin,
    });
  });

  it("one an admin added connects with the ID the page shows, and its secret", async () => {
    const admin = await signedIn(page, "admin-d");
    const app = await connectedBy(page, "user-a", async (returnAddress) => {
      await admin.open(`${page.pageUrl}/admin/apps`);
      await admin.submit(
        { name: "Another app", return_address: returnAddress, secret: "yes" },
        "/admin/apps",
      );
      const secret = /<code>([\w-]{43})<\/code>/.exec(admin.page.html)?.[1];
      secrets.push(secret ?? "no secret was shown");
      const user = await signedIn(page, "user-a");
      await user.follow("Connect an app");
      const clientId = /\b[0-9a-f]{32}\b/.exec(user.page.html)?.[0];
      return { clientId: clientId ?? "?", secret: secret ?? null };
    });
    apps.push(app.app);
    const answer = await accountsOf(await app.app.connect());
    expect(whoseAccounts(answer, userA, userB)).toBe("theirs");
    await admin.open(`${page.pageUrl}/admin/apps`);
    await admin.submit({}, "/admin/apps/remove");
    expect(await statusOf(app.app)).toBe(401);
  });

  it("someone of the principals file connects one to the budget they have there", async () => {
    const app = await connect("admin-d");
    const answer = await accountsOf(await app.connect());
    expect(whoseAccounts(answer, userD, userA, userB)).toBe("theirs");
  });

  it("a person who says no gives it nothing", async () => {
    const app = await cleanup.add(playedApp(page.publicUrl, byDocument));
    const browser = new Browser();
    await browser.open((await app.begin()).href);
    await browser.submit(page.provider.form("user-a"));
    await browser.submit({ answer: "refuse" }, "/connect-app");
    const { searchParams } = browser.page.url;
    expect(searchParams.get("error")).toBe("access_denied");
    expect(searchParams.has("code")).toBe(false);
  });

  it("a request sent to someone else's browser can't be allowed there", async () => {
    const app = await cleanup.add(playedApp(page.publicUrl, byDocument));
    const mine = new Browser();
    await mine.open((await app.begin()).href);
    const ask = mine.seen.find((text) =>
      text.startsWith(`${page.pageUrl}/connect-app?request=`),
    );
    const theirs = await signedIn(page, "user-b");
    await theirs.open(ask ?? "");
    expect(theirs.page.status).toBe(400);
    expect(theirs.page.html).not.toContain(">Allow</button>");
  });

  it("disconnecting one ends it at once, and no other", async () => {
    const app = await connect("user-a");
    expect(await statusOf(app)).toBe(200);
    const browser = await signedIn(page, "user-a");
    await browser.follow("Connected apps");
    await browser.submit({}, "/apps/disconnect", (form) =>
      form.includes(connectionOf(app)),
    );
    expect(await statusOf(app)).toBe(401);
    expect(await renew(app.tokens().refresh_token)).toEqual({
      status: 400,
      body: expect.objectContaining({ error: "invalid_grant" }),
    });
    expect(await statusOf(own)).toBe(200);
  });

  it("one that someone allowed just before they were stopped never begins", async () => {
    const app = await cleanup.add(playedApp(page.publicUrl, byDocument));
    const browser = new Browser();
    await browser.open((await app.begin()).href);
    await browser.submit(page.provider.form("user-b"));
    await browser.submit({ answer: "allow" }, "/connect-app");
    expect(browser.page.url.searchParams.has("code")).toBe(true);
    const admin = await signedIn(page, "admin-d");
    await admin.open(`${page.pageUrl}/admin`);
    const [theirs] = apps
      .map(subjectOf)
      .filter((id) => id !== "admin-d" && id !== subjectOf(own));
    const press = (name: string) =>
      admin.submit({}, `/admin/${name}`, (form) =>
        form.includes(`value="${theirs}"`),
      );
    await press("disable");
    await press("enable");
    expect(admin.page.status).toBe(200);
    await expect(app.finish(browser.page.url)).rejects.toThrow();
    expect(app.given).toEqual([]);
  });

  it.each(["disable", "remove"])(
    "an admin's %s ends every one of a person's at once",
    async (action) => {
      const app = await connect("user-b");
      expect(await statusOf(app)).toBe(200);
      const id = String(claimsOf(app.tokens().access_token).sub);
      const admin = await signedIn(page, "admin-d");
      await admin.open(`${page.pageUrl}/admin`);
      const press = (name: string) =>
        admin.submit({}, `/admin/${name}`, (form) =>
          form.includes(`value="${id}"`),
        );
      await press(action);
      expect(admin.page.status).toBe(200);
      expect(await statusOf(app)).toBe(401);
      expect((await renew(app.tokens().refresh_token)).body.error).toBe(
        "invalid_grant",
      );
      // Being let back in doesn't bring the app back.
      if (action === "disable") {
        await press("enable");
        expect(await statusOf(app)).toBe(401);
      }
    },
  );

  it("a row given to another person in the database lets nobody in", async () => {
    const id = connectionOf(own);
    const giveTo = (person: string) =>
      page.files.withPeople((_, database) =>
        database.run(
          "UPDATE connections SET person_id = :person WHERE id = :id",
          { person, id },
        ),
      );
    const theirs = String(claimsOf(own.tokens().access_token).sub);
    expect(giveTo("admin-d")).toBe(1);
    expect(await statusOf(own)).toBe(401);
    giveTo(theirs);
    expect(await statusOf(own)).toBe(200);
  });

  it("the database without the signing key isn't enough to make a token", async () => {
    const { privateKey } = signingKeyFrom(newSigningKey());
    const claims = claimsOf(own.tokens().access_token);
    const forged = await new SignJWT(claims)
      .setProtectedHeader({ alg: SIGNING_ALGORITHM, typ: "at+jwt" })
      .sign(privateKey);
    expect(await statusWith(forged)).toBe(401);
  });

  it(
    "they go on past the minute, a restart, and with the provider gone; a replaced token used then ends its connection",
    async () => {
      const twice = await connect("user-a");
      const client = await own.connect();
      const before = own.tokens();
      const replaced = twice.tokens().refresh_token;
      // At once, as an app with two windows does.
      const both = await Promise.all([renew(replaced), renew(replaced)]);
      expect(both.map(({ status }) => status)).toEqual([200, 200]);
      for (const { body } of both) {
        expect(await statusWith(body.access_token ?? "")).toBe(200);
      }

      await page.provider.stop();
      logs.push(page.server.stderr());
      await page.server.stop();
      const server = await cleanup.add(startHttp(page.env));
      page = { ...page, server };
      await delay(A_MINUTE_MS);

      expect(await statusWith(before.access_token)).toBe(401);
      expect(whoseAccounts(await accountsOf(client), userA, userB)).toBe(
        "theirs",
      );
      expect(own.tokens().access_token).not.toBe(before.access_token);
      expect(own.tokens().refresh_token).not.toBe(before.refresh_token);
      expect(own.sentToBrowser()).toBe(1);

      const [one] = both;
      const renewed = await renew(one?.body.refresh_token);
      expect(renewed.status).toBe(200);
      expect(await renew(replaced)).toEqual({
        status: 400,
        body: expect.objectContaining({ error: "invalid_grant" }),
      });
      // Whoever has the newest of it, the app or a thief, is out too.
      expect(await statusWith(renewed.body.access_token ?? "")).toBe(401);
      expect((await renew(renewed.body.refresh_token)).status).toBe(400);
      expect(await statusOf(own)).toBe(200);
    },
    A_MINUTE_MS + 60_000,
  );

  it("no token or secret is in the log or the database", async () => {
    const all = [...secrets, ...apps.flatMap(({ given }) => given)];
    expect(all.length).toBeGreaterThan(20);
    expect(all.every((secret) => secret.length >= 43)).toBe(true);
    logs.push(page.server.stderr());
    expect(leakedSecrets(logs.join("\n"), all)).toEqual([]);
    const kept = await readFile(page.files.databasePath, "latin1");
    expect(leakedSecrets(kept, all)).toEqual([]);
    expect(page.server.stdout()).toBe("");
  });
});

describe("with an address of the browser's own", () => {
  let page: PageServer;
  beforeAll(async () => {
    page = await startOauthServer("127.0.0.1");
  }, CONTAINER_HOOK_MS);

  it("an app connects with the public addresses alone, and the browser opens none of them", async () => {
    const { userA, userB } = context();
    // The app's side of it is oauth-app.ts, which asks for nothing else.
    const { app, browser } = await connectedBy(page, "user-a");
    const answer = await accountsOf(await app.connect());
    expect(whoseAccounts(answer, userA, userB)).toBe("theirs");
    const { origin } = new URL(page.publicUrl);
    const opened = browser.seen.filter((text) => /^https?:\/\//.test(text));
    expect(opened.length).toBeGreaterThan(5);
    expect(opened.filter((url) => url.startsWith(`${origin}/`))).toEqual([]);
  });

  it("the public address has none of the browser's pages", async () => {
    const { origin } = new URL(page.publicUrl);
    for (const path of [
      "/authorize",
      "/enroll",
      "/enroll/connect-app",
      "/enroll/apps",
    ]) {
      const answer = await fetch(`${origin}${path}`, { redirect: "manual" });
      expect([path, answer.status]).toEqual([path, 404]);
    }
  });
});
