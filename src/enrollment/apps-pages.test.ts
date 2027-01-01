// The pages of the `oauth` mode in a played browser: asking whether to let an
// app in, on the way from signing in and from enrolling; the apps someone
// connected; and those an admin adds. The maker of tokens is a fake one
// (connections/authorization-server.test.ts has the real), the database isn't.

import type { JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { AppNotAllowedError, AppUnreadableError } from "../connections/apps.js";
import { hashOf } from "../connections/connections.js";
import { identityKey } from "../connections/holder.js";
import { connectionFor } from "../connections/storage.js";
import { BROWSER_COOKIE } from "../cookies.js";
import { fakePerson, found } from "../testing/fake-people.js";
import {
  ISSUER,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import {
  ADMIN,
  ALLOWED,
  ASKED,
  BROWSER,
  pageTests,
  SERVER,
} from "../testing/page.js";
import type { PageBrowser } from "../testing/page-browser.js";
import { formSource } from "./connect-app-routes.js";
import { personId } from "./people.js";

const page = pageTests();
let key: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
});

const who = (identity: string) => ({ issuer: ISSUER, claim: "sub", identity });
const identityKeyOf = (identity: string) =>
  identityKey({ issuer: ISSUER, claim: "sub", value: identity });
const A = { sub: "subject-a", name: "User A", ...ALLOWED };
const ID_A = personId(who("subject-a"));
const ASK = `/enroll/connect-app?request=${ASKED.id}`;

function setup(...[change, settings]: [object?, object?]) {
  const t = page(key, change, { withApps: true, ...settings });
  /** The browser an app opened, which brought its request. */
  const opened = () => {
    const browser = t.browser();
    browser.cookies.set(BROWSER_COOKIE, BROWSER);
    return browser;
  };
  const enrolled = (identity = "subject-a") =>
    t.people.enroll(who(identity), {
      label: "User A",
      serverUrl: SERVER,
      syncId: `sync-of-${identity}`,
      credential: { apiKey: "actual_plain-key" },
    });
  /** Signs in where the page sent the browser to. */
  const signInFrom = async (
    using: PageBrowser,
    location: string | undefined,
    claims: JWTPayload,
  ) => {
    const sent = await using.get(location ?? "");
    const back = t.provider.approve(sent.location ?? "", claims);
    return { sent, back: await using.get(`/enroll/callback?${back}`) };
  };
  const connect = (id: string, holder: string, identity: string) => {
    t.connections.begin(
      connectionFor({
        id,
        person: { id: holder, identity: identityKeyOf(identity) },
        app: {
          id: "https://app.example.com/client.json",
          name: `App ${id}`,
          returnAddresses: [],
          secretHash: null,
        },
        returnAddress: ASKED.returnAddress,
        resource: "https://mcp.example.com/mcp",
        at: t.provider.now(),
      }),
    );
    t.connections.addToken(`token of ${id}`, id, null);
  };
  const answer = (using: PageBrowser, said: string, request = ASKED.id) =>
    using.post("/enroll/connect-app", { request, answer: said });
  return { ...t, opened, enrolled, signInFrom, connect, answer };
}

const opener = (shown: { headers: Record<string, unknown> | object }) =>
  (shown.headers as Record<string, unknown>)["Cross-Origin-Opener-Policy"];
/** Where the link to use another account goes. */
const anotherAccount = ({ body }: { body: string }) =>
  (
    /<a href="([^"]+)">Use another account</.exec(body)?.[1] ?? "no link"
  ).replaceAll("&#38;", "&");
const promptOf = (sent: { location?: string | undefined }) =>
  new URL(sent.location ?? "").searchParams.get("prompt");
const policyOf = (shown: { headers: object }) =>
  String((shown.headers as Record<string, unknown>)["Content-Security-Policy"]);

describe("an app that asks", () => {
  it("has them sign in, asks, and goes on only when they press Allow", async () => {
    const t = setup();
    t.enrolled();
    const browser = t.opened();
    const first = await browser.get(ASK);
    expect(first.location).toBe(`/enroll/sign-in?request=${ASKED.id}`);
    const { sent, back } = await t.signInFrom(browser, first.location, A);
    expect(back.location).toBe(ASK);
    const asked = await browser.get(ASK);
    expect(asked.status).toBe(200);
    expect(asked.body).toContain("An app");
    expect(asked.body).toContain(
      '<strong class="host">app.example.com</strong>',
    );
    // All of the way, or an app that opened a window loses it.
    expect([first, sent, back, asked].map(opener)).toEqual(
      Array(4).fill("unsafe-none"),
    );
    expect(policyOf(asked)).toContain(
      "form-action 'self' https://app.example.com;",
    );
    expect(policyOf(first)).toContain("form-action 'self';");
    expect(t.tokenMaker.allowed).toEqual([]);

    const done = await t.answer(browser, "allow");
    expect(done.location).toBe(`https://mcp.example.com/authorize/${ASKED.id}`);
    expect(t.tokenMaker.allowed).toEqual([
      { id: ID_A, identity: identityKeyOf("subject-a"), request: ASKED.id },
    ]);
    // Once: pressing it again lets nothing more in.
    expect((await t.answer(browser, "allow")).status).toBe(400);
    expect(t.tokenMaker.allowed).toHaveLength(1);
  });

  it("is asked about even when they were signed in already", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A, t.opened());
    expect((await browser.get(ASK)).body).toContain("Allow");
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("can be let in by another account, which the provider asks for", async () => {
    const t = setup();
    t.enrolled("subject-a");
    t.enrolled("subject-b");
    const browser = t.opened();
    const first = await browser.get(ASK);
    const usual = await t.signInFrom(browser, first.location, A);
    expect(promptOf(usual.sent)).toBeNull();

    const link = anotherAccount(await browser.get(ASK));
    const { sent, back } = await t.signInFrom(browser, link, {
      ...A,
      sub: "subject-b",
      name: "User B",
    });
    expect(promptOf(sent)).toBe("login");
    // Back at the same request, as the other.
    expect(back.location).toBe(ASK);
    expect((await browser.get(ASK)).body).toContain("<strong>User B</strong>");
    await t.answer(browser, "allow");
    expect(t.tokenMaker.allowed).toEqual([
      {
        id: personId(who("subject-b")),
        identity: identityKeyOf("subject-b"),
        request: ASKED.id,
      },
    ]);
  });

  it("still has who was signed in when they give up on another account", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A, t.opened());
    const sent = await browser.get(anotherAccount(await browser.get(ASK)));
    const answer = t.provider.approve(sent.location ?? "", A);
    answer.delete("code");
    answer.set("error", "access_denied");
    const back = await browser.get(`/enroll/callback?${answer}`);
    expect(back.status).toBe(403);
    expect(back.body).toContain("or you cancelled");
    expect((await browser.get(ASK)).body).toContain("<strong>User A</strong>");
  });

  it("is told no only when they press Don't allow", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A, t.opened());
    await browser.get(ASK);
    expect((await t.answer(browser, "refuse")).location).toContain(
      "/authorize/",
    );
    expect(t.tokenMaker.refused).toEqual([ASKED.id]);
    expect(t.logged).toContainEqual({
      level: "info",
      event: "connect",
      outcome: "ok",
      code: "declined",
      principal: ID_A,
    });
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("is let in by no other browser, whoever is signed in there", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A);
    const asked = await browser.get(ASK);
    expect(asked.status).toBe(400);
    expect(asked.body).toContain("Start again from your app");
    await browser.get("/enroll");
    expect((await t.answer(browser, "allow")).status).toBe(400);
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("is let in by no form of another site, nor without the form's token", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A, t.opened());
    await browser.get(ASK);
    const fields = { request: ASKED.id, answer: "allow" };
    const evil = { origin: "https://evil.example.com" };
    for (const sent of [
      await browser.post("/enroll/connect-app", fields, evil),
      await browser.post("/enroll/connect-app", { ...fields, form_token: "x" }),
      await browser.get(`${ASK}&answer=allow`),
    ]) {
      expect(sent.location).toBeUndefined();
    }
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("gets to someone who enrolls first, once they have", async () => {
    const t = setup();
    const browser = t.opened();
    const { location } = await browser.get(ASK);
    await t.signInFrom(browser, location, A);
    const sent = await browser.get(ASK);
    expect(sent.location).toBe("/enroll");
    const home = await browser.get("/enroll");
    expect(home.body).toContain("You were connecting <strong>An app</strong>");
    expect(opener(home)).toBe("unsafe-none");
    const keySent = await browser.post("/enroll/key", { api_key: "key-home" });
    expect(opener(keySent)).toBe("unsafe-none");
    await browser.get("/enroll");
    const enrolled = await browser.post("/enroll/budget", {
      sync_id: "sync-home",
      encryption_password: "",
      name: "",
      first_name: "",
    });
    expect(enrolled.location).toBe(ASK);
    expect(opener(enrolled)).toBe("unsafe-none");
    await browser.get(ASK);
    await t.answer(browser, "allow");
    expect(t.tokenMaker.allowed).toHaveLength(1);
    expect(opener(await browser.get("/enroll"))).toBe("same-origin");
  });

  it("has hold of the window on the way to it alone, never an admin's pages", async () => {
    const t = setup();
    const { browser } = await t.signIn(
      { sub: "subject-a", groups: [...ALLOWED.groups, ...ADMIN.groups] },
      t.opened(),
    );
    // They have no budget yet, so the app waits while they add one.
    await browser.get(ASK);
    expect(opener(await browser.get("/enroll"))).toBe("unsafe-none");
    for (const path of ["/admin", "/admin/apps", "/apps", "/connect"]) {
      const shown = await browser.get(`/enroll${path}`);
      expect([path, opener(shown)]).toEqual([path, "same-origin"]);
    }
  });

  it("is forgotten on the first page once it waits no more", async () => {
    const t = setup();
    const { browser } = await t.signIn(A, t.opened());
    await browser.get(ASK);
    t.tokenMaker.waiting.clear();
    const { body } = await browser.get("/enroll");
    expect(body).not.toContain("An app");
  });

  it.each([
    ["isn't let in", "stranger", {}],
    ["was disabled", "disabled", ALLOWED],
    ["is here twice", "twice", ALLOWED],
  ])("gets nowhere with someone who %s", async (_, how, groups) => {
    const t = setup();
    if (how !== "stranger") t.enrolled();
    if (how === "disabled") t.people.disable(ID_A);
    if (how === "twice") {
      t.file.answers.set("subject-a", found(fakePerson("user-in-file")));
    }
    const { browser } = await t.signIn(
      { sub: "subject-a", ...groups },
      t.opened(),
    );
    expect((await browser.get(ASK)).location).toBe("/enroll");
    await browser.get("/enroll");
    expect((await t.answer(browser, "allow")).location).toBe("/enroll");
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("is let in by someone of the principals file, by their id there", async () => {
    const t = setup();
    t.file.answers.set("subject-c", found(fakePerson("user-in-file")));
    const { browser } = await t.signIn({ sub: "subject-c" }, t.opened());
    await browser.get(ASK);
    await t.answer(browser, "allow");
    expect(t.tokenMaker.allowed).toEqual([
      {
        id: "user-in-file",
        identity: identityKeyOf("subject-c"),
        request: ASKED.id,
      },
    ]);
  });

  it("says so when the app can't be told, and lets nothing in", async () => {
    const t = setup();
    const browser = t.opened();
    t.tokenMaker.failure = new AppUnreadableError("x");
    expect((await browser.get(ASK)).status).toBe(503);
    t.tokenMaker.failure = new AppNotAllowedError();
    expect((await browser.get(ASK)).status).toBe(403);
    expect((await browser.get("/enroll/connect-app")).status).toBe(403);
  });

  it("has a name that is only ever text on the page", async () => {
    const t = setup();
    t.enrolled();
    t.tokenMaker.waiting.set(ASKED.id, {
      ...ASKED,
      appName: `<script>alert("x")</script>`,
    });
    const { browser } = await t.signIn(A, t.opened());
    const { body } = await browser.get(ASK);
    expect(body).toContain("&#60;script&#62;alert(");
    expect(body).not.toContain("<script>");
  });

  it("is warned about unless this server knows its maker", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A, t.opened());
    const shownAs = async (change: Partial<typeof ASKED>) => {
      t.tokenMaker.waiting.set(ASKED.id, { ...ASKED, ...change });
      return (await browser.get(ASK)).body;
    };
    const warning = "doesn't know this app";
    expect(await shownAs({})).toContain(warning);
    expect(await shownAs({ isKnown: true })).not.toContain(warning);
    const added = await shownAs({ documentHost: null });
    expect(added).not.toContain(warning);
    expect(added).toContain("an admin of this server added");
    const named = await shownAs({ appName: "<b>Claude</b>" });
    expect(named).not.toContain("<b>Claude</b>");
  });

  it("is carried through signing in by its id alone, never an address", async () => {
    const t = setup();
    for (const made of [
      "https://evil.example.com",
      "//evil.example.com",
      "a b",
    ]) {
      const browser = t.opened();
      const from = `/enroll/sign-in?request=${encodeURIComponent(made)}`;
      const { back } = await t.signInFrom(browser, from, A);
      expect(back.location).toBe("/enroll");
    }
  });
});

describe("the page's policy for an app's address", () => {
  it.each([
    ["https://app.example.com/callback?a=b", "https://app.example.com"],
    ["http://localhost:5123/callback", "http://localhost:5123"],
    ["http://127.0.0.1:1/", "http://127.0.0.1:1"],
    ["cursor://anysphere/callback", "cursor:"],
    ["https://a;script-src.example.com/", null],
    ["https://a'b.example.com/", null],
  ])("of %s is %s", (address, source) => {
    expect(formSource(address)).toBe(source);
  });
});

describe("signing in when no longer let in", () => {
  it("ends every app of theirs, and no one else's", async () => {
    const t = setup();
    t.enrolled();
    t.connect("one", ID_A, "subject-a");
    t.connect("other", "u-b", "subject-b");
    await t.signIn(A);
    expect(t.connections.all()).toHaveLength(2);
    const { browser } = await t.signIn({ sub: "subject-a" }, t.opened());
    expect(t.connections.all().map(({ id }) => id)).toEqual(["other"]);
    expect(t.dropped).toEqual([ID_A]);
    expect(t.logged).toContainEqual(
      expect.objectContaining({
        code: "apps-ended-not-allowed",
        principal: ID_A,
      }),
    );
    // Still enrolled, until an admin removes them; but not to connect again.
    expect((await browser.get(ASK)).status).toBe(403);
    await browser.get("/enroll");
    expect((await t.answer(browser, "allow")).status).toBe(403);
    expect(t.tokenMaker.allowed).toEqual([]);
  });

  it("stops what they allowed and hasn't begun, with no app to end", async () => {
    const t = setup();
    await t.signIn({ sub: "subject-a" }, t.opened());
    expect(t.dropped).toEqual([ID_A]);
    expect(t.tokenMaker.forgotten).toEqual([ID_A]);
    expect(t.logged.map(({ code }) => code)).not.toContain(
      "apps-ended-not-allowed",
    );
  });
});

describe("the apps someone connected", () => {
  it("are theirs alone, and end at the press of a button", async () => {
    const t = setup();
    t.enrolled();
    t.connect("mine", ID_A, "subject-a");
    t.connect("also", ID_A, "subject-a");
    t.connect("other", "u-b", "subject-b");
    const { browser } = await t.signIn(A);
    expect((await browser.get("/enroll")).body).toContain(
      'href="/enroll/apps"',
    );
    const { body } = await browser.get("/enroll/apps");
    expect(body).toContain("App mine");
    expect(body).not.toContain("App other");
    const end = (id: string) => browser.post("/enroll/apps/disconnect", { id });
    expect((await end("other")).status).toBe(409);
    expect((await end("mine")).location).toBe("/enroll/apps");
    expect((await end("mine")).status).toBe(409);
    expect(t.connections.all().map(({ id }) => id)).toEqual(["also", "other"]);
  });

  it("aren't those of whoever had their id in the file before", async () => {
    const t = setup();
    t.file.answers.set("subject-c", found(fakePerson("user-in-file")));
    t.connect("before", "user-in-file", "someone-before");
    t.connect("now", "user-in-file", "subject-c");
    const { browser } = await t.signIn({ sub: "subject-c" });
    const { body } = await browser.get("/enroll/apps");
    expect(body).toContain("App now");
    expect(body).not.toContain("App before");
  });

  it("can't be ended by an ID that isn't in their list", async () => {
    const t = setup();
    t.enrolled();
    t.connect("before", ID_A, "someone-before");
    const { browser } = await t.signIn(A);
    await browser.get("/enroll/apps");
    const { status } = await browser.post("/enroll/apps/disconnect", {
      id: "before",
    });
    expect(status).toBe(409);
    expect(t.connections.find("before")).not.toBeNull();
  });
});

describe("an app an admin adds", () => {
  const typed = {
    name: "Another app",
    return_address: "https://other.example.com/callback",
    secret: "no",
  };

  it("has an ID that users find, and a secret that is shown once", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn({ sub: "admin", ...ADMIN });
    await browser.get("/enroll/admin/apps");
    const add = (fields = {}) =>
      browser.post("/enroll/admin/apps", { ...typed, ...fields });
    expect((await add()).location).toBe("/enroll/admin/apps");
    const { body } = await add({ name: "With a secret", secret: "yes" });
    const [, secret = ""] = /<dd><code>([\w-]{43})<\/code>/.exec(body) ?? [];
    const [plain, withSecret] = t.appRows.allAdded();
    expect(plain).toMatchObject({
      name: "Another app",
      returnAddresses: [typed.return_address],
      secretHash: null,
    });
    expect(withSecret?.secretHash).toBe(hashOf(secret));
    const list = (await browser.get("/enroll/admin/apps")).body;
    expect(list).toContain(withSecret?.id);
    expect(list).not.toContain(secret);
    expect(list).not.toContain(withSecret?.secretHash);
    expect(JSON.stringify(t.logged)).not.toContain(secret);

    const { browser: user } = await t.signIn(A);
    const shown = (await user.get("/enroll/connect")).body;
    expect(shown).toContain(plain?.id);
    expect(shown).not.toContain(withSecret?.secretHash);
  });

  it("is refused without a name, or with an address that isn't one", async () => {
    const t = setup();
    const { browser } = await t.signIn({ sub: "admin", ...ADMIN });
    await browser.get("/enroll/admin/apps");
    for (const change of [
      { name: " " },
      { return_address: "http://other.example.com/callback" },
      { return_address: "javascript://x/%0aalert(1)" },
      { return_address: "other.example.com" },
    ]) {
      const fields = { ...typed, ...change };
      const { status } = await browser.post("/enroll/admin/apps", fields);
      expect([change, status]).toEqual([change, 422]);
    }
    expect(t.appRows.allAdded()).toEqual([]);
  });

  it("goes with every connection to it", async () => {
    const t = setup();
    const { browser } = await t.signIn({ sub: "admin", ...ADMIN });
    await browser.get("/enroll/admin/apps");
    await browser.post("/enroll/admin/apps", typed);
    const id = t.appRows.allAdded()[0]?.id ?? "";
    const gone = await browser.post("/enroll/admin/apps/remove", { id });
    expect(gone.location).toBe("/enroll/admin/apps");
    expect(t.appRows.allAdded()).toEqual([]);
    const again = await browser.post("/enroll/admin/apps/remove", { id });
    expect(again.status).toBe(409);
  });

  it("is added, removed and listed by admins alone", async () => {
    const t = setup();
    t.enrolled();
    const { browser } = await t.signIn(A);
    await browser.get("/enroll");
    for (const { status } of [
      await browser.get("/enroll/admin/apps"),
      await browser.post("/enroll/admin/apps", typed),
      await browser.post("/enroll/admin/apps/remove", { id: "x" }),
    ]) {
      expect(status).toBe(403);
    }
    expect(t.appRows.allAdded()).toEqual([]);
  });
});

describe("another mode", () => {
  it("has none of these pages, nor a word of them", async () => {
    const t = page(key);
    const { browser } = await t.signIn({ sub: "admin", ...ALLOWED, ...ADMIN });
    for (const path of ["/connect-app", "/apps", "/admin/apps"]) {
      expect((await browser.get(`/enroll${path}`)).status).toBe(404);
    }
    expect((await browser.get("/enroll")).body).not.toContain("/apps");
  });
});

describe("an address of the browser's own", () => {
  it("has the pages, and the public one has none", async () => {
    const t = setup({ browserUrl: "https://budgets.example.net" });
    const browser = t.opened();
    const sent = await browser.get("/enroll/sign-in");
    expect(new URL(sent.location ?? "").searchParams.get("redirect_uri")).toBe(
      "https://budgets.example.net/enroll/callback",
    );
    expect((await browser.get("/enroll")).status).toBe(200);
    for (const path of ["/enroll", ASK, "/enroll/style.css"]) {
      const { status, body } = await browser.get(path, {
        host: "mcp.example.com",
      });
      expect([path, status, body]).toEqual([path, 404, "Not found."]);
    }
    // A name that is neither is a mistake in the proxy: it is said.
    const other = await browser.get("/enroll", { host: "other.example.com" });
    expect(other.status).toBe(403);
  });
});
