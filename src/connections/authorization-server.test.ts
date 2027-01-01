// The maker of tokens as apps and attackers meet it: over HTTP, on a real
// database file, with oidc-provider as it is. Only the apps' documents, the
// people and the time are the test's own.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { decodeJwt, decodeProtectedHeader } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createApp,
  createBrowser,
  holdersIn,
  LOCAL_APP,
  LOCAL_BACK,
  PUBLIC_URL,
  personAs,
  rowSealerOf,
  startTestServer,
  type TestServer,
  type TestServerOptions,
  WEB_APP,
  WEB_BACK,
} from "../testing/connected-app.js";
import { tempDirs } from "../testing/temp-dir.js";
import { takes } from "./addresses.js";
import { isReturnAddress } from "./apps.js";
import { hashOf } from "./connections.js";

const newDir = tempDirs("abm-tokens-");
const running: TestServer[] = [];
const printed: unknown[] = [];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date"],
    now: new Date("2027-01-01T10:00:00Z"),
  });
  printed.length = 0;
  for (const way of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, way).mockImplementation((...args) => {
      printed.push(args);
    });
  }
});
afterEach(async () => {
  for (const one of running.splice(0)) await one.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  // The library says so on the console when a default of its own is used.
  expect(printed).toEqual([]);
});

const start = async (options: Partial<TestServerOptions> = {}) => {
  const path = options.path ?? join(newDir(), "people.sqlite");
  const t = await startTestServer({ path, ...options });
  running.push(t);
  return { ...t, path };
};
const stop = async (t: TestServer) => {
  const [one] = running.splice(
    running.findIndex(({ local }) => local === t.local),
    1,
  );
  await one?.close();
};
const codes = (t: TestServer) => t.logged.map(({ code }) => code);

describe("connecting an app", () => {
  it("gives it a token for this address alone, and one to renew it with", async () => {
    const t = await start();
    const app = createApp(t);
    const back = await app.allowed();
    expect(back.origin + back.pathname).toBe(WEB_BACK);
    expect(back.searchParams.get("state")).toBe("the-state");
    expect(back.searchParams.get("iss")).toBe("https://mcp.example.com");

    const { status, body, headers } = await app.redeem(
      back.searchParams.get("code") ?? "",
    );
    expect(status).toBe(200);
    expect(headers.get("cache-control")).toBe("no-store");
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    const token = body.access_token ?? "";
    expect(decodeProtectedHeader(token)).toMatchObject({
      alg: "ES256",
      typ: "at+jwt",
    });
    const [listed] = t.connections.listOf("person-a");
    expect(decodeJwt(token)).toMatchObject({
      iss: "https://mcp.example.com",
      aud: PUBLIC_URL,
      sub: "person-a",
      client_id: WEB_APP,
      scope: "budget",
      connection: listed?.id,
    });
    expect(listed).toMatchObject({
      appName: "An app",
      appId: WEB_APP,
      returnHost: "app.example.com",
    });
    expect(codes(t)).toEqual(["connected"]);
  });

  it("asks the person every time, whatever the app asks for", async () => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    await app.allowed("person-a", browser);
    for (const more of [
      {},
      { prompt: "consent" },
      { prompt: "login" },
      { scope: undefined },
      { scope: "openid email something-else" },
      { nonce: "a-nonce", max_age: "0" },
    ]) {
      expect(await app.ask(browser, more)).not.toBe("");
    }
  });

  it("says no to an app that wants no page, without asking anyone", async () => {
    const t = await start({ allowedApps: [WEB_APP] });
    const app = createApp(t);
    const response = await createBrowser(t).go(
      app.authorizeUrl({ prompt: "none" }),
    );
    const back = new URL(response.headers.get("location") ?? "");
    expect(back.searchParams.get("error")).toBe("consent_required");
    expect(back.searchParams.get("iss")).toBe("https://mcp.example.com");
  });

  it.each([
    ["no page", { prompt: "none" }],
    ["no PKCE", { code_challenge: undefined }],
    ["another server's address", { resource: "https://other.example.com/mcp" }],
    ["more than a cookie holds", { state: "s".repeat(4000) }],
  ])(
    "sends nobody on to an app nobody stands for, when it asks for %s",
    async (_what, more) => {
      const t = await start();
      const response = await createBrowser(t).go(
        createApp(t).authorizeUrl(more),
      );
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toBe("<p>request-malformed</p>");
    },
  );

  it("tells it when the person says no", async () => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    const next = await t.server.refuse(await app.ask(browser), browser.id());
    const response = await browser.go(next ?? "");
    const back = new URL(response.headers.get("location") ?? "");
    expect(back.searchParams.get("error")).toBe("access_denied");
    // The page's line says who it was; nothing failed.
    expect(t.logged).toEqual([]);
    expect(back.searchParams.get("iss")).toBe("https://mcp.example.com");
    expect(holdersIn(t.connections)).toEqual([]);
  });

  it("shows what is asked, with the app's own address and where it goes", async () => {
    const t = await start();
    const browser = createBrowser(t);
    const asked = await t.server.requestOf(
      await createApp(t).ask(browser),
      browser.id(),
    );
    expect(asked).toMatchObject({
      appName: "An app",
      documentHost: "app.example.com",
      isKnown: false,
      returnAddress: WEB_BACK,
      returnHost: "app.example.com",
    });
  });

  it.each([
    ["claude.ai", "https://claude.ai/callback", true],
    ["claude.ai", "http://localhost/callback", true],
    ["claude.ai", "https://elsewhere.example.com/callback", false],
    ["claude.ai.example.com", "https://claude.ai/callback", false],
  ])(
    "knows a maker by its own host: %s, back to %s",
    async (host, back, known) => {
      const id = `https://${host}/oauth/client`;
      const t = await start({
        documents: {
          [id]: JSON.stringify({ client_id: id, redirect_uris: [back] }),
        },
      });
      const browser = createBrowser(t);
      const request = await createApp(t, id, back).ask(browser);
      const asked = await t.server.requestOf(request, browser.id());
      expect(asked?.isKnown).toBe(known);
    },
  );

  it("starts a connection only once the app turns in its code", async () => {
    const t = await start();
    const app = createApp(t);
    const back = await app.allowed();
    expect(holdersIn(t.connections)).toEqual([]);
    await app.redeem(back.searchParams.get("code") ?? "");
    expect(holdersIn(t.connections)).toEqual(["person-a"]);
  });

  it("goes by the public address, whatever the request says of itself", async () => {
    const t = await start({ publicUrl: "https://example.com/actual/mcp" });
    expect(t.addresses).toMatchObject({
      issuer: "https://example.com/actual",
      token: "https://example.com/actual/token",
      metadataPath: "/.well-known/oauth-authorization-server/actual",
    });
    const app = createApp(t);
    const browser = createBrowser(t);
    const response = await fetch(
      `${t.local}/authorize${new URL(app.authorizeUrl()).search}`,
      {
        redirect: "manual",
        headers: { "x-forwarded-host": "evil.example.com" },
      },
    );
    expect(response.status).toBe(303);
    const pair = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith("__Host-"))
      ?.split(";", 1)[0]
      ?.split("=");
    browser.cookies.set(pair?.[0] ?? "", pair?.[1] ?? "");
    const request = new URL(
      response.headers.get("location") ?? "",
      t.local,
    ).searchParams.get("request");
    const next = await t.server.refuse(request ?? "", browser.id());
    expect(next).toMatch(/^https:\/\/example\.com\/actual\/authorize\//);
  });

  it("sends the browser to the address of its own, when it has one", async () => {
    const t = await start({
      browserUrl: "https://budget.internal.example.com",
    });
    const app = createApp(t);
    const browser = createBrowser(t);
    const next = await t.server.refuse(await app.ask(browser), browser.id());
    expect(next).toMatch(
      /^https:\/\/budget\.internal\.example\.com\/authorize/,
    );
    expect(t.addresses.token).toBe("https://mcp.example.com/token");
  });

  it("answers a browser nowhere else then, and an app as ever", async () => {
    const t = await start({ browserUrl: "https://budgets.example.net" });
    const app = createApp(t);
    const browser = createBrowser(t);
    const request = await app.ask(browser);
    const next = await t.server.refuse(request, browser.id());
    for (const address of [next ?? "", app.authorizeUrl()]) {
      const atPublic = await browser.go(address, "mcp.example.com");
      expect([atPublic.status, await atPublic.text()]).toEqual([404, ""]);
      expect((await browser.go(address, "budgets.example.net")).status).toBe(
        303,
      );
    }
    const { refresh } = await app.connect();
    expect((await app.renew(refresh)).status).toBe(200);
  });
});

describe("a request someone else could send", () => {
  it("is allowed only in the browser that brought it", async () => {
    const t = await start();
    const app = createApp(t);
    const attackers = createBrowser(t);
    const request = await app.ask(attackers);
    const person = { id: "person-a", identity: "x" };
    const victims = createBrowser(t);
    await app.ask(victims);
    for (const browser of [null, victims.id(), "made-up"]) {
      expect(await t.server.requestOf(request, browser)).toBeNull();
      expect(await t.server.allow(request, browser, person)).toBeNull();
      expect(await t.server.refuse(request, browser)).toBeNull();
    }
    expect(await t.server.requestOf(request, attackers.id())).not.toBeNull();
  });

  it("can be answered in two tabs of one browser, once each", async () => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    const one = await app.ask(browser);
    const two = await app.ask(browser);
    for (const request of [one, two]) {
      expect(await t.server.refuse(request, browser.id())).not.toBeNull();
      expect(await t.server.refuse(request, browser.id())).toBeNull();
    }
  });

  it("is allowed once, by two presses too", async () => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    const request = await app.ask(browser);
    // Both came with the cookie as it was before either was answered.
    const person = { id: "person-a", identity: "x" };
    const both = await Promise.all([
      t.server.allow(request, browser.id(), person),
      t.server.allow(request, browser.id(), person),
    ]);
    expect(both.filter((next) => next !== null)).toHaveLength(1);
    expect(await t.server.refuse(request, browser.id())).toBeNull();
  });

  it("waits in its own browser, whatever number of others come", async () => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    const request = await app.ask(browser);
    for (let count = 0; count < 1100; count += 1) {
      await createBrowser(t).go(app.authorizeUrl());
    }
    expect(await t.server.requestOf(request, browser.id())).not.toBeNull();
  });

  it("is over after a quarter of an hour", async () => {
    const t = await start();
    const browser = createBrowser(t);
    const request = await createApp(t).ask(browser);
    pass(15 * MINUTE);
    expect(await t.server.requestOf(request, browser.id())).toBeNull();
  });

  it.each([
    ["another path", "https://app.example.com/callback/evil"],
    ["another host", "https://evil.example.com/callback"],
    ["a port", "https://app.example.com:8443/callback"],
    ["a query", "https://app.example.com/callback?to=evil"],
    ["plain http", "http://app.example.com/callback"],
    ["this computer, which isn't the app's", "http://localhost/callback"],
  ])("isn't sent back to what isn't the app's: %s", async (_what, address) => {
    const t = await start();
    const response = await createBrowser(t).go(
      createApp(t).authorizeUrl({ redirect_uri: address }),
    );
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.text()).toBe("<p>return-address-refused</p>");
  });

  it("may have any port on the person's computer, and nothing else of its own", async () => {
    const t = await start();
    const app = createApp(t, LOCAL_APP, LOCAL_BACK);
    const browser = createBrowser(t);
    for (const [address, fine] of [
      ["http://localhost:49152/callback", true],
      ["http://localhost/callback", true],
      ["http://localhost:49152/other", false],
      ["http://127.0.0.1:49152/callback", false],
      ["http://[::1]:49152/callback", false],
      ["https://localhost:49152/callback", false],
    ] as const) {
      const request = await app.ask(browser, { redirect_uri: address });
      expect([address, request !== ""]).toEqual([address, fine]);
    }
  });

  it.each([
    [
      "no PKCE",
      { code_challenge: undefined, code_challenge_method: undefined },
    ],
    ["plain PKCE", { code_challenge_method: "plain" }],
    ["a token in the address", { response_type: "token" }],
    ["another server's address", { resource: "https://other.example.com/mcp" }],
    ["an answer as a form", { response_mode: "form_post" }],
    ["a request inside", { request: "e30.e30." }],
  ])("is refused with %s", async (_what, more) => {
    const t = await start();
    const response = await createBrowser(t).go(createApp(t).authorizeUrl(more));
    expect(response.headers.get("location") ?? "").not.toContain("/ask");
    expect(response.headers.get("location") ?? "").not.toContain("code=");
  });

  it("stays on our page when the app isn't one, or can't be read", async () => {
    const t = await start();
    const browser = createBrowser(t);
    const unknown = await browser.go(createApp(t, "made-up").authorizeUrl());
    expect([unknown.status, await unknown.text()]).toEqual([
      400,
      "<p>app-unknown</p>",
    ]);
    const away = await browser.go(
      createApp(t, "https://away.example.com/client").authorizeUrl(),
    );
    expect([away.status, await away.text()]).toEqual([
      503,
      "<p>app-unreadable</p>",
    ]);
    // Each once, and why it can't be read, as at `/token`.
    expect(codes(t)).toEqual(["app-unknown", "document-unreachable"]);
  });

  it("says so in the log when the database can't be read", async () => {
    const t = await start();
    t.outage.on = true;
    const { status } = await createBrowser(t).go(createApp(t).authorizeUrl());
    expect(status).toBe(503);
    expect(codes(t)).toEqual(["unavailable"]);
  });

  it("is refused for an app that isn't on the list, if there is one", async () => {
    const t = await start({ allowedApps: [WEB_APP] });
    const browser = createBrowser(t);
    expect(await createApp(t).ask(browser)).not.toBe("");
    const other = await browser.go(
      createApp(t, LOCAL_APP, LOCAL_BACK).authorizeUrl(),
    );
    expect(await other.text()).toBe("<p>app-not-allowed</p>");
    expect(codes(t)).toEqual(["app-not-allowed"]);
    expect(t.read).toEqual([WEB_APP]);
  });

  it("keeps hold of the window of the app that opened it", async () => {
    const t = await start();
    const response = await createBrowser(t).go(createApp(t).authorizeUrl());
    expect(response.headers.get("cross-origin-opener-policy")).toBe(
      "unsafe-none",
    );
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("a code", () => {
  it("works once; used again, it ends the connection it made", async () => {
    const t = await start();
    const app = createApp(t);
    const { code, refresh } = await app.connect();
    expect(await app.redeem(code)).toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
    expect(holdersIn(t.connections)).toEqual([]);
    expect((await app.renew(refresh)).body.error).toBe("invalid_grant");
    expect(codes(t)).toContain("code-used-twice");
    expect(codes(t)).toContain("ended");
  });

  it("gives nobody a connection that lasts when it is used twice at once", async () => {
    const t = await start();
    const app = createApp(t);
    const code = (await app.allowed()).searchParams.get("code") ?? "";
    const answers = await Promise.all([app.redeem(code), app.redeem(code)]);
    expect(answers.filter(({ status }) => status === 200).length).toBeLessThan(
      2,
    );
    expect(
      answers.every(({ status }) => status === 200 || status === 400),
    ).toBe(true);
    expect(holdersIn(t.connections)).toEqual([]);
  });

  it("is no good without what the app alone knows, nor to another app", async () => {
    const t = await start();
    const app = createApp(t);
    await createApp(t, LOCAL_APP, LOCAL_BACK).connect("person-b");
    const code = (await app.allowed()).searchParams.get("code") ?? "";
    const wrong = { code_verifier: "x".repeat(43) };
    expect((await app.redeem(code, wrong)).body.error).toBe("invalid_grant");
    expect((await app.redeem(code, { client_id: LOCAL_APP })).body.error).toBe(
      "invalid_grant",
    );
    const elsewhere = { redirect_uri: "https://evil.example.com/callback" };
    expect((await app.redeem(code, elsewhere)).body.error).toBe(
      "invalid_grant",
    );
    // None of it used the code up, for the app it is of.
    expect((await app.redeem(code)).status).toBe(200);
  });

  it("gives no token for another address, and is used up by asking", async () => {
    const t = await start();
    const app = createApp(t);
    const code = (await app.allowed()).searchParams.get("code") ?? "";
    const other = { resource: "https://other.example.com/mcp" };
    expect((await app.redeem(code, other)).body.error).toBe("invalid_target");
    expect((await app.redeem(code)).body.error).toBe("invalid_grant");
    expect(holdersIn(t.connections)).toEqual([]);
  });

  it("is over after a minute", async () => {
    const t = await start();
    const app = createApp(t);
    const code = (await app.allowed()).searchParams.get("code") ?? "";
    pass(MINUTE + 1000);
    expect((await app.redeem(code)).body.error).toBe("invalid_grant");
  });

  it("is still good after an answer that could not be given", async () => {
    const t = await start();
    const app = createApp(t);
    const code = (await app.allowed()).searchParams.get("code") ?? "";
    t.outage.on = true;
    expect((await app.redeem(code)).status).toBe(503);
    t.outage.on = false;
    // The second write of several: the first is taken back with it.
    t.outage.afterWrites = 1;
    expect((await app.redeem(code)).status).toBe(503);
    delete t.outage.afterWrites;
    expect(holdersIn(t.connections)).toEqual([]);
    expect((await app.redeem(code)).status).toBe(200);
  });
});

describe("renewing", () => {
  it("replaces the token each time, for the same connection", async () => {
    const t = await start();
    const app = createApp(t);
    const first = await app.connect();
    const [before] = t.connections.listOf("person-a");
    pass(DAY);
    const { status, body } = await app.renew(first.refresh);
    expect(status).toBe(200);
    expect(body.refresh_token).not.toBe(first.refresh);
    const [after] = t.connections.listOf("person-a");
    expect(after?.id).toBe(before?.id);
    expect(after?.lastUsed.toISOString()).toBe("2027-01-02T10:00:00.000Z");
    expect(codes(t)).toEqual(["connected", "renewed"]);
  });

  it("works after a restart, with nobody asked anything, nor any document read", async () => {
    const t = await start();
    const { refresh } = await createApp(t).connect();
    await stop(t);
    const again = await start({ path: t.path, documents: {} });
    expect((await createApp(again).renew(refresh)).status).toBe(200);
    expect(again.read).toEqual([]);
  });

  // Which of them goes on, and when a theft is noticed: stolen-tokens.test.ts.
  it("works twice at once, and with the replaced one for a minute", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    const both = await Promise.all([app.renew(refresh), app.renew(refresh)]);
    expect(both.map(({ status }) => status)).toEqual([200, 200]);
    pass(59_000);
    expect((await app.renew(refresh)).status).toBe(200);
  });

  it("with the replaced one after that ends the whole connection, and its grace never grows", async () => {
    const t = await start();
    const app = createApp(t);
    const stolen = await app.connect();
    const mine = (await app.renew(stolen.refresh)).body.refresh_token ?? "";
    pass(40_000);
    expect((await app.renew(stolen.refresh)).status).toBe(200);
    pass(20_000);
    expect(await app.renew(stolen.refresh)).toMatchObject({
      status: 400,
      body: { error: "invalid_grant" },
    });
    expect((await app.renew(mine)).body.error).toBe("invalid_grant");
    expect(holdersIn(t.connections)).toEqual([]);
    expect(codes(t)).toContain("replaced-token-used");
    expect(t.logged.filter(({ code }) => code === "ended")).toEqual([
      expect.objectContaining({ event: "connect", principal: "person-a" }),
    ]);
  });

  it("is over after 60 days without it, and 180 whatever its use", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    const idle = await createApp(t).connect("person-b");
    let token = refresh;
    for (let days = 0; days < 177; days += 59) {
      pass(59 * DAY);
      const { status, body } = await app.renew(token);
      expect(status).toBe(200);
      token = body.refresh_token ?? "";
    }
    expect((await app.renew(idle.refresh)).body.error).toBe("invalid_grant");
    expect(t.connections.listOf("person-b")).toEqual([]);
    pass(3 * DAY);
    expect((await app.renew(token)).body.error).toBe("invalid_grant");
    expect(t.connections.listOf("person-a")).toEqual([]);
    t.connections.sweep();
    expect(holdersIn(t.connections)).toEqual([]);
  });

  it("isn't for another app, nor for more than it was given", async () => {
    const t = await start();
    const app = createApp(t);
    await createApp(t, LOCAL_APP, LOCAL_BACK).connect("person-b");
    const { refresh } = await app.connect();
    expect(
      (await app.renew(refresh, { client_id: LOCAL_APP })).body.error,
    ).toBe("invalid_grant");
    expect((await app.renew(refresh, { scope: "everything" })).body.error).toBe(
      "invalid_scope",
    );
    const other = { resource: "https://other.example.com/mcp" };
    expect((await app.renew(refresh, other)).body.error).toBe("invalid_target");
    expect((await app.renew(refresh)).status).toBe(200);
  });

  it("answers 503 and keeps the connection when nothing can be told", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    t.outage.on = true;
    const away = await app.renew(refresh);
    expect(away).toMatchObject({
      status: 503,
      body: { error: "temporarily_unavailable" },
    });
    expect(away.headers.get("retry-after")).toBe("5");
    t.outage.on = false;
    // The old one is marked, and then the new one can't be written.
    t.outage.afterWrites = 1;
    expect((await app.renew(refresh)).status).toBe(503);
    delete t.outage.afterWrites;
    pass(2 * MINUTE);
    expect((await app.renew(refresh)).status).toBe(200);
  });

  it("has nothing read by whoever only says an app was let in", async () => {
    const t = await start({ allowedApps: [WEB_APP] });
    const stranger = createApp(t, "https://stranger.example.net/client.json");
    for (const answer of [
      await stranger.renew("made-up"),
      await stranger.redeem("made-up"),
      await stranger.revoke("made-up"),
    ]) {
      expect(answer).toMatchObject({
        status: 503,
        body: { error: "temporarily_unavailable" },
      });
    }
    expect(t.read).toEqual([]);
  });

  it("answers 503, and never that the app is unknown, when its document is lost", async () => {
    const t = await start();
    const { refresh } = await createApp(t).connect();
    t.database.run("DELETE FROM app_documents");
    await stop(t);
    const again = await start({ path: t.path });
    expect(await createApp(again).renew(refresh)).toMatchObject({
      status: 503,
      body: { error: "temporarily_unavailable" },
    });
    expect(again.read).toEqual([]);
    // It is there again once someone connects the app.
    await createApp(again).connect("person-b");
    expect((await createApp(again).renew(refresh)).status).toBe(200);
  });

  it("answers 503 when the people can't be read, and waits for who is refused", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    const person = t.people.get("person-a");
    t.people.set("person-a", { kind: "unavailable", code: "x" });
    expect((await app.renew(refresh)).status).toBe(503);
    t.people.set("person-a", { kind: "refused", code: "server-changed" });
    expect((await app.renew(refresh)).status).toBe(200);
    if (person !== undefined) t.people.set("person-a", person);
  });

  it("isn't for whoever has the person's id now", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    t.people.set("person-a", personAs("person-a", "someone-else"));
    expect((await app.renew(refresh)).body.error).toBe("invalid_grant");
    t.people.delete("person-a");
    expect((await app.renew(refresh)).body.error).toBe("invalid_grant");
  });

  it("is over at once when the connection is ended", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    const [listed] = t.connections.listOf("person-a");
    expect(t.connections.endOf("person-b", listed?.id ?? "")).toBe(false);
    expect(t.connections.endOf("person-a", listed?.id ?? "")).toBe(true);
    expect((await app.renew(refresh)).body.error).toBe("invalid_grant");
  });

  it("isn't for a server at another address", async () => {
    const t = await start();
    const { refresh } = await createApp(t).connect();
    await stop(t);
    const moved = await start({
      path: t.path,
      publicUrl: "https://new.example.com/mcp",
    });
    expect((await createApp(moved).renew(refresh)).body.error).toBe(
      "invalid_grant",
    );
  });
});

describe("an app that leaves", () => {
  it("ends its connection, and no one else's", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    const other = await createApp(t, LOCAL_APP, LOCAL_BACK).connect("person-b");
    // Another app can't: it is answered as if there were no such token.
    expect((await app.revoke(other.refresh)).status).toBe(200);
    expect(holdersIn(t.connections)).toEqual(["person-a", "person-b"]);
    expect((await app.revoke(refresh)).status).toBe(200);
    expect(holdersIn(t.connections)).toEqual(["person-b"]);
  });

  it("is told to try again when that can't be written", async () => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    t.outage.afterWrites = 0;
    expect((await app.revoke(refresh)).status).toBe(503);
    delete t.outage.afterWrites;
    expect(holdersIn(t.connections)).toEqual(["person-a"]);
  });
});

describe("someone who may do no more, before the app came", () => {
  it.each([
    ["after the code was made", false],
    ["before it was", true],
  ])("gives it nothing: %s", async (_when, early) => {
    const t = await start();
    const app = createApp(t);
    const browser = createBrowser(t);
    const next = await t.server.allow(await app.ask(browser), browser.id(), {
      id: "person-a",
      identity: "x",
    });
    if (early) t.server.forget("person-a");
    const back = new URL(
      (await browser.go(next ?? "")).headers.get("location") ?? "",
    );
    if (!early) t.server.forget("person-a");
    const code = back.searchParams.get("code");
    expect(code === null).toBe(early);
    if (early) expect(codes(t)).toEqual(["connection-ended"]);
    if (code !== null) {
      expect((await app.redeem(code)).body.error).toBe("invalid_grant");
    }
    expect(holdersIn(t.connections)).toEqual([]);
  });
});

describe("what the library has and this server doesn't", () => {
  it.each([
    ["GET", "/jwks"],
    ["GET", "/.well-known/openid-configuration"],
    ["GET", "/me"],
    ["POST", "/reg"],
    ["POST", "/token/introspection"],
    ["GET", "/session/end"],
    ["POST", "/request"],
    ["POST", "/device/auth"],
    ["GET", "/token"],
    ["POST", "/authorize"],
  ])("isn't answered: %s %s", async (method, path) => {
    const t = await start();
    expect(takes(method, path)).toBeNull();
    const response = await fetch(`${t.local}${path}`, { method });
    expect([response.status, await response.text()]).toEqual([404, ""]);
  });

  it.each([
    "client_credentials",
    "password",
    "urn:ietf:params:oauth:grant-type:device_code",
    "urn:ietf:params:oauth:grant-type:jwt-bearer",
    "urn:ietf:params:oauth:grant-type:token-exchange",
  ])("gives no token for %s", async (grant_type) => {
    const t = await start();
    const app = createApp(t);
    await app.connect();
    expect((await app.post("/token", { grant_type })).body.error).toBe(
      "unsupported_grant_type",
    );
  });
});

describe("an app an admin added", () => {
  const BACK = "https://other.example.com/back";
  const SECRET = "an-invented-secret";
  const added = (t: TestServer, secret?: string) =>
    t.appRows.add({
      id: "app-1",
      name: "Another app",
      returnAddresses: [BACK],
      secretHash: secret === undefined ? null : hashOf(secret),
      addedBy: "person-b",
    });

  it("connects by its ID, with no document", async () => {
    const t = await start();
    added(t);
    const app = createApp(t, "app-1", BACK);
    const { refresh } = await app.connect();
    expect((await app.renew(refresh)).status).toBe(200);
    expect(t.read).toEqual([]);
  });

  it("with a secret, needs it at every step, in the form or the header", async () => {
    const t = await start();
    added(t, SECRET);
    const { refresh } = await createApp(t, "app-1", BACK, SECRET).connect();
    for (const wrong of [undefined, "another", hashOf(SECRET)]) {
      const app = createApp(t, "app-1", BACK, wrong);
      expect(await app.renew(refresh)).toMatchObject({
        status: 401,
        body: { error: "invalid_client" },
      });
    }
    const basic = Buffer.from(`app-1:${SECRET}`).toString("base64");
    const inHeader = await createApp(t).post(
      "/token",
      {
        grant_type: "refresh_token",
        refresh_token: refresh,
        client_id: undefined,
      },
      { Authorization: `Basic ${basic}` },
    );
    expect(inHeader.status).toBe(200);
  });

  it("needs PKCE too, whether or not it has a secret", async () => {
    const t = await start();
    added(t, SECRET);
    const response = await createBrowser(t).go(
      createApp(t, "app-1", BACK, SECRET).authorizeUrl({
        code_challenge: undefined,
        code_challenge_method: undefined,
      }),
    );
    const back = new URL(response.headers.get("location") ?? "");
    expect(back.searchParams.get("error")).toBe("invalid_request");
  });

  it("may have any return address we take: the library takes it too", async () => {
    const t = await start();
    for (const [n, back] of [
      "cursor://anysphere.cursor-mcp/oauth/callback",
      "com.example.app://back",
      "http://127.0.0.1/cb",
      "https://app.example.com:8443/cb?a=b",
    ].entries()) {
      expect(isReturnAddress(back, { ownScheme: true })).toBe(true);
      t.appRows.add({
        id: `app-${n}`,
        name: "An app",
        returnAddresses: [back],
        secretHash: null,
        addedBy: "person-b",
      });
      const app = createApp(t, `app-${n}`, back);
      expect([back, await app.ask(createBrowser(t))]).not.toEqual([back, ""]);
    }
  });

  it("goes with its connections when it is removed", async () => {
    const t = await start();
    added(t);
    const app = createApp(t, "app-1", BACK);
    await app.connect();
    expect(t.appRows.remove("app-1")).toBe(true);
    expect(holdersIn(t.connections)).toEqual([]);
    expect(t.appRows.remove("app-1")).toBe(false);
  });
});

describe("whoever can write to the database, without the sealing key", () => {
  it.each([
    [
      "gives a connection to someone else",
      "UPDATE connections SET person_id = 'person-b'",
    ],
    ["gives it another identity", "UPDATE connections SET identity = 'x'"],
    ["makes it last", "UPDATE connections SET began_at = began_at + 86400"],
    ["puts a token back", "UPDATE refresh_tokens SET replaced_at = NULL"],
    [
      "makes a token younger",
      "UPDATE refresh_tokens SET issued_at = issued_at + 60",
    ],
    ["empties the seal", "UPDATE refresh_tokens SET mac = x''"],
  ])("lets nobody in: %s", async (_what, sql) => {
    const t = await start();
    const app = createApp(t);
    const { refresh } = await app.connect();
    await app.renew(refresh);
    pass(5 * MINUTE);
    t.database.run(sql);
    expect((await app.renew(refresh)).body.error).toBe("invalid_grant");
  });

  it("can't put a token of theirs under another's connection", async () => {
    const t = await start();
    const app = createApp(t);
    await app.connect("person-a");
    const mine = await app.connect("person-b");
    const [victims] = t.connections.listOf("person-a");
    t.database.run("UPDATE refresh_tokens SET connection_id = :id", {
      id: victims?.id ?? "",
    });
    expect((await app.renew(mine.refresh)).body.error).toBe("invalid_grant");
  });

  it("can't send an app's codes elsewhere", async () => {
    const t = await start();
    await createApp(t).connect();
    const evil = "https://evil.example.com/callback";
    t.database.run("UPDATE app_documents SET return_addresses = :to", {
      to: JSON.stringify([evil]),
    });
    await stop(t);
    const again = await start({ path: t.path });
    const response = await createBrowser(again).go(
      createApp(again, WEB_APP, evil).authorizeUrl(),
    );
    expect(await response.text()).toBe("<p>return-address-refused</p>");
  });
});

describe("whoever can change an app an admin added, without that key", () => {
  it.each([
    ["return_address", "https://evil.example.com/back"],
    ["secret_hash", hashOf("another")],
    ["name", "Claude"],
  ])("makes it no app at all: %s", async (column, value) => {
    const t = await start();
    t.appRows.add({
      id: "app-1",
      name: "Another app",
      returnAddresses: ["https://other.example.com/back"],
      secretHash: hashOf("an-invented-secret"),
      addedBy: "person-b",
    });
    expect(t.appRows.added("app-1")).not.toBeNull();
    t.database.run(`UPDATE apps SET ${column} = :value`, { value });
    expect(t.appRows.added("app-1")).toBeNull();
    expect(t.appRows.allAdded()).toEqual([]);
    const response = await createBrowser(t).go(
      createApp(t, "app-1", "https://evil.example.com/back").authorizeUrl(),
    );
    expect(await response.text()).toBe("<p>app-unknown</p>");
  });
});

describe("a new sealing key", () => {
  it("keeps every connection, once the rows are sealed again", async () => {
    const t = await start({ sealer: rowSealerOf(1) });
    const app = createApp(t);
    const { refresh } = await app.connect();
    const other = (await app.renew(refresh)).body.refresh_token ?? "";
    await stop(t);
    const both = await start({ path: t.path, sealer: rowSealerOf(2, 1) });
    expect(both.connections.resealAll()).toBe(0);
    expect(both.appRows.resealAll()).toBe(0);
    await stop(both);
    const after = await start({
      path: t.path,
      sealer: rowSealerOf(2),
      documents: {},
    });
    expect((await createApp(after).renew(other)).status).toBe(200);
  });

  it("makes nothing good that wasn't, and says how many", async () => {
    const t = await start({ sealer: rowSealerOf(1) });
    const { refresh } = await createApp(t).connect();
    t.database.run("UPDATE connections SET person_id = 'person-b'");
    await stop(t);
    const both = await start({ path: t.path, sealer: rowSealerOf(2, 1) });
    expect(both.connections.resealAll()).toBe(2);
    expect((await createApp(both).renew(refresh)).body.error).toBe(
      "invalid_grant",
    );
  });
});

describe("what is kept and said", () => {
  it("has no code, token or secret: not the file, the log, nor an error", async () => {
    const t = await start();
    const app = createApp(t);
    const { code, access, refresh } = await app.connect();
    const next = (await app.renew(refresh)).body.refresh_token ?? "";
    pass(5 * MINUTE);
    await app.renew(refresh);
    await app.redeem(code);
    t.outage.on = true;
    await app.renew(next);
    t.outage.on = false;
    const file = readFileSync(t.path, "latin1");
    const said = JSON.stringify(t.logged) + t.answered.join("\n");
    for (const secret of [code, access, refresh, next, app.verifier]) {
      expect(secret.length).toBeGreaterThan(20);
      expect(file).not.toContain(secret);
      expect(said).not.toContain(secret);
    }
    expect(said).not.toContain("secret-in-an-error");
  });
});
