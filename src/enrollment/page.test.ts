// The page in a played browser, over a fake provider: signing in and out,
// how a session ends, and every check of a request, each failed alone.

import { beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE, SIGN_IN_COOKIE } from "../cookies.js";
import { type SigningKey, signingKey } from "../testing/oidc-provider.js";
import { ADMIN, ALLOWED, pageTests, SERVER, VERSION } from "../testing/page.js";
import { personId } from "./people.js";
import { MAX_FORM_BYTES } from "./request-checks.js";
import { SCRIPT } from "./views/script.js";

const setup = pageTests();
let key: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
});

const isSignedIn = async (
  browser: ReturnType<ReturnType<typeof setup>["browser"]>,
) => (await browser.get("/enroll")).body.includes("Sign out");

describe("signing in", () => {
  it("begins a session, in a cookie only this server sees", async () => {
    const { signIn, logged } = setup(key);
    const { browser, answer } = await signIn({ name: "User A" });
    expect([answer.status, answer.location]).toEqual([303, "/enroll"]);
    const cookies = [answer.headers["Set-Cookie"] ?? []].flat();
    expect(cookies).toEqual([
      expect.stringMatching(
        /^__Host-abm-session=[\w-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax$/,
      ),
      expect.stringMatching(/^__Host-abm-sign-in=; .*Max-Age=0$/),
    ]);
    const { body } = await browser.get("/enroll");
    expect(body).toContain("<strong>User A</strong>");
    expect(logged).toEqual([
      {
        level: "info",
        event: "enroll",
        outcome: "ok",
        code: "signed-in",
        principal: expect.stringMatching(/^u-[0-9a-f]{16}$/),
      },
    ]);
  });

  it("keeps what it asked in a cookie it alone can read, for ten minutes", async () => {
    const { browser, provider } = setup(key);
    const visitor = browser();
    const sent = await visitor.get("/enroll/sign-in");
    const [cookie] = [sent.headers["Set-Cookie"] ?? []].flat();
    expect(cookie).toMatch(/SameSite=Lax; Max-Age=600$/);
    const state = new URL(sent.location ?? "").searchParams.get("state") ?? "";
    expect(state).not.toBe("");
    expect(cookie).not.toContain(state);
    const back = provider.approve(sent.location ?? "");
    provider.pass(10 * 60_000);
    const answer = await visitor.get(`/enroll/callback?${back}`);
    expect(answer.status).toBe(403);
    expect(visitor.cookies.size).toBe(0);
  });

  it("is refused a second time, and in another browser", async () => {
    const { browser, provider, logged } = setup(key);
    const [mine, other] = [browser(), browser()];
    const sent = await mine.get("/enroll/sign-in");
    const back = `/enroll/callback?${provider.approve(sent.location ?? "")}`;
    expect((await other.get(back)).status).toBe(403);
    await other.get("/enroll/sign-in");
    expect((await other.get(back)).status).toBe(403);
    const pending = mine.cookies.get(SIGN_IN_COOKIE) ?? "";
    expect((await mine.get(back)).status).toBe(303);
    expect((await mine.get(back)).status).toBe(403);
    // Even with the cookie kept, and a code not used yet: its state was.
    mine.cookies.set(SIGN_IN_COOKIE, pending);
    const fresh = `/enroll/callback?${provider.approve(sent.location ?? "")}`;
    expect((await mine.get(fresh)).status).toBe(403);
    expect(await isSignedIn(other)).toBe(false);
    expect(logged.map(({ code }) => code)).toEqual([
      "sign-in-not-started",
      "answer-not-ours",
      "signed-in",
      "sign-in-not-started",
      "sign-in-not-started",
    ]);
  });

  it("is refused with a cookie someone made up", async () => {
    const { browser } = setup(key);
    for (const made of ["x", "A".repeat(200), ""]) {
      const visitor = browser();
      visitor.cookies.set(SIGN_IN_COOKIE, made);
      const answer = await visitor.get("/enroll/callback?code=c&state=s");
      expect(answer.status).toBe(403);
    }
  });

  it("makes a new session, and ends the one the browser had", async () => {
    const { signIn, browser } = setup(key);
    const planted = browser();
    planted.cookies.set(SESSION_COOKIE, "A".repeat(43));
    const { browser: visitor } = await signIn({}, planted);
    const first = visitor.cookies.get(SESSION_COOKIE) ?? "";
    expect(first).not.toBe("A".repeat(43));
    await signIn({ sub: "subject-b" }, visitor);
    expect(visitor.cookies.get(SESSION_COOKIE)).not.toBe(first);
    const old = browser();
    old.cookies.set(SESSION_COOKIE, first);
    expect(await isSignedIn(old)).toBe(false);
  });

  it("says that the provider is away, and works once it isn't", async () => {
    const { provider, browser, signIn } = setup(key);
    const good = { ...provider.answers };
    for (const url of Object.keys(provider.answers)) {
      provider.answers[url] = new Error("down");
    }
    expect((await browser().get("/enroll/sign-in")).status).toBe(503);
    Object.assign(provider.answers, good);
    expect((await signIn()).answer.status).toBe(303);
  });

  it("trades eight codes at once, and no more", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const page = setup(key);
    const { provider } = page;
    const slow: typeof fetch = async (input, init) => {
      if (String(input).endsWith("/token")) await held;
      return provider.fetch(input, init);
    };
    // The same provider, slower: a page of its own.
    const over = setup(key, { fetch: slow });
    const callbacks = await Promise.all(
      Array.from({ length: 9 }, async () => {
        const visitor = over.browser();
        const sent = await visitor.get("/enroll/sign-in");
        const back = provider.approve(sent.location ?? "");
        return visitor.get(`/enroll/callback?${back}`);
      }).map(async (answer, index) => {
        if (index === 8) setTimeout(release, 50);
        return (await answer).status;
      }),
    );
    expect(callbacks.sort()).toEqual([...Array(8).fill(303), 503]);
  });

  it("keeps the name shown to an admin as it was last given", async () => {
    const { signIn, people } = setup(key);
    const who = {
      issuer: "https://id.example.test/realm",
      claim: "sub",
      identity: "subject-a",
    };
    people.enroll(who, {
      label: "Old",
      serverUrl: SERVER,
      syncId: "s",
      credential: { apiKey: "k" },
    });
    await signIn({ name: "New", ...ALLOWED });
    expect(people.byId(personId(who))?.label).toBe("New");
  });
});

describe("a session", () => {
  it("ends when signing out", async () => {
    const { signIn, browser } = setup(key);
    const { browser: visitor } = await signIn();
    await visitor.get("/enroll");
    const cookie = visitor.cookies.get(SESSION_COOKIE) ?? "";
    const answer = await visitor.post("/enroll/sign-out");
    expect([answer.status, answer.location]).toEqual([303, "/enroll"]);
    expect(visitor.cookies.size).toBe(0);
    const again = browser();
    again.cookies.set(SESSION_COOKIE, cookie);
    expect(await isSignedIn(again)).toBe(false);
  });

  it("isn't found by a cookie sent twice", async () => {
    const { signIn } = setup(key);
    const { browser: visitor } = await signIn();
    const cookie = `${SESSION_COOKIE}=${visitor.cookies.get(SESSION_COOKIE)}`;
    const twice = await visitor.get("/enroll", {
      cookie: `${cookie}; ${cookie}`,
    });
    expect(twice.body).not.toContain("Sign out");
  });
});

describe("a form", () => {
  /** Signed in, with the page's form before them; `post` signs out. */
  async function ready() {
    const made = setup(key);
    const { browser } = await made.signIn();
    await browser.get("/enroll");
    made.logged.length = 0;
    return { ...made, visitor: browser };
  }

  it.each([
    ["another Host", { host: "127.0.0.1" }, "host-not-public"],
    ["two Hosts", { host: ["mcp.example.com", "x"] }, "host-not-public"],
    ["no Origin", { origin: undefined }, "origin-not-ours"],
    ["a null Origin", { origin: "null" }, "origin-not-ours"],
    ["another Origin", { origin: "https://x.example" }, "origin-not-ours"],
    [
      "our name's plain Origin",
      { origin: "http://mcp.example.com" },
      "origin-not-ours",
    ],
    ["a cross-site form", { "sec-fetch-site": "cross-site" }, "cross-site"],
    ["a sibling's form", { "sec-fetch-site": "same-site" }, "cross-site"],
    ["another type", { "content-type": "text/plain" }, "not-a-form"],
    ["no type", { "content-type": undefined }, "not-a-form"],
  ])("is refused with %s", async (_, headers, code) => {
    const { visitor, logged } = await ready();
    const answer = await visitor.post("/enroll/sign-out", {}, headers);
    expect(answer.status).toBe(403);
    expect(logged.map((entry) => entry.code)).toEqual([code]);
    expect(await isSignedIn(visitor)).toBe(true);
  });

  it("names who was refused in the log, and nothing more", async () => {
    const { visitor, logged } = await ready();
    await visitor.post("/enroll/sign-out", "form_token=x");
    expect(logged).toEqual([
      {
        level: "warn",
        event: "enroll",
        outcome: "failed",
        code: "bad-form-token",
        principal: personId({
          issuer: "https://id.example.test/realm",
          claim: "sub",
          identity: "subject-a",
        }),
      },
    ]);
  });

  it("is taken from a browser that doesn't say its site", async () => {
    const { visitor } = await ready();
    const headers = { "sec-fetch-site": undefined };
    const answer = await visitor.post("/enroll/sign-out", {}, headers);
    expect(answer.status).toBe(303);
    expect(visitor.cookies.size).toBe(0);
  });

  it.each([
    ["no token", () => "", "unexpected-field"],
    ["a wrong token", () => "form_token=x", "bad-form-token"],
    [
      "the token twice",
      (t: string) => `form_token=${t}&form_token=${t}`,
      "unexpected-field",
    ],
    ["another field", (t: string) => `form_token=${t}&x=1`, "unexpected-field"],
  ])("is refused with %s", async (_, body, code) => {
    const { visitor, logged } = await ready();
    const answer = await visitor.post(
      "/enroll/sign-out",
      body(visitor.formToken()),
    );
    expect(answer.status).toBe(403);
    expect(logged.map((entry) => entry.code)).toEqual([code]);
    expect(await isSignedIn(visitor)).toBe(true);
  });

  it("is refused with another person's token", async () => {
    const { visitor, signIn } = await ready();
    const { browser: other } = await signIn({ sub: "subject-b" });
    await other.get("/enroll");
    const body = `form_token=${other.formToken()}`;
    expect((await visitor.post("/enroll/sign-out", body)).status).toBe(403);
    expect(await isSignedIn(visitor)).toBe(true);
  });

  it("is refused when it is too large", async () => {
    const { visitor } = await ready();
    const fields = { x: "x".repeat(MAX_FORM_BYTES) };
    const answer = await visitor.post("/enroll/sign-out", fields);
    expect(answer.status).toBe(413);
  });

  it("without a session goes to the start, unread", async () => {
    const { browser } = await ready();
    const answer = await browser().post("/enroll/sign-out", "x".repeat(9000));
    expect([answer.status, answer.location]).toEqual([303, "/enroll"]);
  });
});

describe("this server's version", () => {
  it("is in the menu for an admin", async () => {
    const { signIn } = setup(key);
    const { browser } = await signIn(ADMIN);
    expect((await browser.get("/enroll")).body).toContain(
      `<p class="version">Version ${VERSION}</p>`,
    );
  });

  it.each([
    ["isn't signed in", null],
    ["isn't let in", {}],
    ["has no budget here yet", ALLOWED],
  ])("isn't said to someone who %s", async (_, claims) => {
    const { browser, signIn } = setup(key);
    const visitor = browser();
    if (claims !== null) await signIn(claims, visitor);
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("<h1>");
    expect(body).not.toContain(VERSION);
  });
});

describe("every answer", () => {
  it("is kept nowhere, framed by no one and runs nothing", async () => {
    const { browser, signIn } = setup(key);
    const visitor = browser();
    const { answer: signedIn } = await signIn();
    const answers = [
      await visitor.get("/enroll"),
      await visitor.get("/enroll/style.css"),
      await visitor.get("/enroll/page.js"),
      await visitor.get("/enroll/icon.svg"),
      await visitor.get("/enroll/sign-in"),
      await visitor.get("/enroll/callback"),
      await visitor.get("/enroll/none"),
      await visitor.post("/enroll"),
      signedIn,
    ];
    expect(answers.map(({ status }) => status)).toEqual([
      200, 200, 200, 200, 303, 403, 404, 405, 303,
    ]);
    for (const { headers } of answers) {
      expect(headers).toMatchObject({
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        "Referrer-Policy": "same-origin",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Resource-Policy": "same-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
      });
    }
  });

  it("has the logo in the browser's tab, signed in or not", async () => {
    const { signIn, browser } = setup(key);
    const { browser: visitor } = await signIn();
    for (const someone of [browser(), visitor]) {
      const { body } = await someone.get("/enroll");
      expect(body).toContain(
        '<link rel="icon" type="image/svg+xml" href="/enroll/icon.svg">',
      );
    }
    const icon = await browser().get("/enroll/icon.svg");
    expect(icon.headers["Content-Type"]).toBe("image/svg+xml; charset=utf-8");
  });

  it("has one script, a file of its own, and none within the page", async () => {
    const { signIn } = setup(key);
    const { browser } = await signIn();
    const { body } = await browser.get("/enroll");
    expect(body.match(/<script[\s\S]*?<\/script>/g)).toEqual([
      '<script src="/enroll/page.js"></script>',
    ]);
    const script = await browser.get("/enroll/page.js");
    expect(script.headers["Content-Type"]).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(script.body).toBe(SCRIPT);
  });

  it("shows a name as text", async () => {
    const { signIn } = setup(key);
    const { browser } = await signIn({ name: `<script>"'&` });
    const { body } = await browser.get("/enroll");
    expect(body).toContain("&#60;script&#62;&#34;&#39;&#38;");
    expect(body).not.toContain("<script>");
  });

  it("links under what the public address has before /mcp", async () => {
    const { browser, provider } = setup(
      key,
      {},
      { publicUrl: "https://mcp.example.com/budgets/mcp" },
    );
    const visitor = browser();
    expect((await visitor.get("/enroll")).body).toContain(
      'href="/budgets/enroll/sign-in"',
    );
    const { location = "" } = await visitor.get("/enroll/sign-in");
    expect(new URL(location).searchParams.get("redirect_uri")).toBe(
      "https://mcp.example.com/budgets/enroll/callback",
    );
    const back = provider.approve(location);
    const answer = await visitor.get(`/enroll/callback?${back}`);
    expect(answer.location).toBe("/budgets/enroll");
  });

  it("says that nothing works while the database can't be read", async () => {
    const { signIn, database, logged } = setup(key);
    const { browser } = await signIn();
    const before = browser.cookies.get(SESSION_COOKIE);
    database.run("ALTER TABLE people RENAME TO gone");
    const { answer } = await signIn({ sub: "subject-b" }, browser);
    expect(answer.status).toBe(503);
    expect(logged.at(-1)).toMatchObject({ code: "enrollment-unreadable" });
    // Whoever was signed in still is.
    database.run("ALTER TABLE gone RENAME TO people");
    expect(browser.cookies.get(SESSION_COOKIE)).toBe(before);
    expect(await isSignedIn(browser)).toBe(true);
  });
});
