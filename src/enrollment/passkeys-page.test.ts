// Signing in to this server itself, and every way a link gives a passkey, over
// the whole page: what lets someone in, and all that doesn't.

import { describe, expect, it } from "vitest";
import { BROWSER_COOKIE, PASSKEY_COOKIE, SESSION_COOKIE } from "../cookies.js";
import { ASKED, BROWSER, SERVER } from "../testing/page.js";
import {
  answerWith,
  askedIn,
  passkeysPageTests,
  postOpen,
} from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const MINUTE_MS = 60_000;
const BUDGET = {
  label: "Sam",
  serverUrl: SERVER,
  syncId: "sync-home",
  credential: { apiKey: "actual_invented" },
};

describe("the first admin's link", () => {
  it("makes an admin, with a passkey and codes, signed in", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    expect(shown.body).toContain("<h1>Set up this server</h1>");
    expect(shown.body).toContain("This link works once, until 13:00 UTC.");
    expect(shown.body).not.toContain(secret);
    const answer = await answerWith(browser, shown, t.device(), {
      name: " Alex\u202e ",
    });
    expect(answer.status).toBe(200);
    expect(answer.body).toContain("Save your recovery codes");
    const [account, ...others] = t.accounts.all();
    expect(others).toEqual([]);
    expect(account).toMatchObject({ name: "Alex", isAdmin: true });
    const id = account?.personId ?? "";
    expect(t.accounts.passkeysOf(id)).toHaveLength(1);
    expect(t.codes.countOf(id)).toBe(8);
    const home = await browser.get("/enroll");
    expect(home.body).toContain("Signed in as <strong>Alex</strong>");
    expect(home.body).toContain("Your Actual key");
    expect((await browser.get("/enroll/admin")).status).toBe(200);
    expect(t.codesLogged()).toEqual(["first-admin", "signed-in"]);
  });

  it("works once, and not at all once there is an admin", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const [one, two] = [t.browser(), t.browser()];
    // Both opened it: opening uses nothing up.
    const first = await t.openLink(secret, one);
    const second = await t.openLink(secret, two);
    await answerWith(one, first, t.device(), { name: "Alex" });
    const late = await answerWith(two, second, t.device(), { name: "Eve" });
    expect(late.status).toBe(403);
    expect(late.body).toContain("This link doesn&#39;t work");
    expect(t.accounts.all()).toHaveLength(1);
    const another = t.links.make({ kind: "first-admin" });
    expect((await t.openLink(another.secret)).status).toBe(403);
  });

  it("is over after an hour, though its page was open", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    t.wait(59 * MINUTE_MS);
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    t.wait(2 * MINUTE_MS);
    const late = await answerWith(browser, shown, t.device(), { name: "A" });
    expect(late.status).toBe(403);
    expect(t.accounts.all()).toEqual([]);
  });

  it("keeps nothing without a name, or a good answer, and can be tried again", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const device = t.device();
    const shown = await t.openLink(secret, browser);
    const nameless = await answerWith(browser, shown, device, { name: " " });
    expect(nameless.status).toBe(422);
    const bad = await answerWith(
      browser,
      nameless,
      device,
      { name: "Alex" },
      { isVerified: false },
    );
    expect(bad.status).toBe(403);
    expect(bad.body).toContain('value="Alex"');
    expect(t.accounts.all()).toEqual([]);
    const good = await answerWith(browser, bad, device, { name: "Alex" });
    expect(good.status).toBe(200);
  });

  it("takes an answer only in the browser that was asked, and in time", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    const elsewhere = await answerWith(t.browser(), shown, t.device(), {
      name: "Alex",
    });
    expect(elsewhere.status).toBe(403);
    t.wait(10 * MINUTE_MS);
    const late = await answerWith(browser, shown, t.device(), { name: "A" });
    expect(late.status).toBe(403);
    expect(t.accounts.all()).toEqual([]);
  });

  it("says when only a part of the link came, and goes on with the whole", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });

    for (const part of [secret.slice(0, 26), `${secret}x`]) {
      const shown = await t.openLink(part);
      expect(shown.status).toBe(400);
      expect(shown.body).toContain("Part of the link is missing");
      expect(shown.body).not.toContain(part);
    }
    expect((await t.openLink(secret)).status).toBe(200);
  });

  it("says nothing of a secret that is wrong, or isn't there", async () => {
    const t = setup();
    const shown = await t.openLink("a".repeat(43));
    expect(shown.status).toBe(403);
    expect(shown.body).toContain("It was already used, or it's too old.");

    const waiting = await t.browser().get("/enroll/join");
    expect(waiting.body).toContain("data-secret");
    expect(waiting.headers["Referrer-Policy"]).toBe("same-origin");
  });
});

describe("signing in", () => {
  it("lets in whoever has a passkey, and counts its use", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.wait(5000);
    const { browser, answer } = await t.signIn(alex.device);
    expect(answer).toMatchObject({ status: 303, location: "/enroll" });
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(true);
    expect(browser.cookies.has(PASSKEY_COOKIE)).toBe(false);
    expect((await browser.get("/enroll")).body).toContain("Alex");
    const [passkey] = t.accounts.passkeysOf(alex.id);
    expect(passkey?.usedAt).toBe((passkey?.createdAt ?? 0) + 5);
  });

  it("is what the page's own address asks of whoever isn't signed in", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const browser = t.browser();
    const first = await browser.get("/enroll");
    expect(first.body).toContain("Sign in with a passkey");
    expect(askedIn(first).options.allowCredentials).toBeUndefined();
    const answer = await answerWith(browser, first, alex.device);
    expect(answer.status).toBe(303);
  });

  it.each([
    ["another site's", { origin: "https://evil.example.com" }],
    ["another address's", { rpId: "evil.example.com" }],
    ["someone unverified's", { isVerified: false }],
    ["another question's", { challenge: "AAAA" }],
    ["a forged one's", { signature: Buffer.alloc(64) }],
    ["a framed page's", { crossOrigin: true }],
    ["another handle's", { handle: "AAAA" }],
    ["one without a handle", { handle: null }],
  ])("refuses %s answer", async (_what, twist) => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser, answer } = await t.signIn(alex.device, t.browser(), twist);
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("That passkey doesn&#39;t work here.");
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
    expect(t.logged.at(-1)).toMatchObject({
      outcome: "failed",
      code: "passkey-refused",
    });
    // The page asks anew, so they can go on from there.
    const again = await answerWith(browser, answer, alex.device);
    expect(again.status).toBe(303);
  });

  it("refuses a passkey nobody has here, or one that was removed", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.accounts.removePasskeys(alex.id);
    expect((await t.signIn(alex.device)).answer.status).toBe(403);
    const browser = t.browser();
    const shown = await browser.get("/enroll/sign-in");
    const { asked } = askedIn(shown);
    for (const answer of ["", "{}", "null", '{"id":"x"}']) {
      const refused = await postOpen(browser, "/enroll/sign-in", {
        asked,
        answer,
      });
      expect(refused.status).toBe(403);
    }
  });

  it("takes an answer once, in the browser that was asked, in time", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const browser = t.browser();
    const shown = await browser.get("/enroll/sign-in");
    const { asked, options } = askedIn(shown);
    const fields = { asked, answer: alex.device.get(options) };
    const cookie = browser.cookies.get(PASSKEY_COOKIE) ?? "";
    const stolen = t.browser();
    // Sent from another person's browser, it would sign them in as Alex.
    expect((await postOpen(stolen, "/enroll/sign-in", fields)).status).toBe(
      403,
    );
    const first = await postOpen(browser, "/enroll/sign-in", fields);
    expect(first.status).toBe(303);
    browser.cookies.set(PASSKEY_COOKIE, cookie);
    const second = await postOpen(browser, "/enroll/sign-in", fields);
    expect(second.status).toBe(403);
    expect(second.body).toContain("That took too long, or was started");
    const late = await browser.get("/enroll/sign-in");
    t.wait(10 * MINUTE_MS);
    expect((await answerWith(browser, late, alex.device)).status).toBe(403);
  });

  it("takes no answer for what asked for something else", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const browser = t.browser();
    const toSignIn = askedIn(await browser.get("/enroll/sign-in"));
    const made = await postOpen(browser, "/enroll/create-passkey", {
      asked: toSignIn.asked,
      answer: alex.device.get(toSignIn.options),
      name: "Eve",
    });
    expect(made.status).toBe(403);
    expect(t.accounts.all()).toHaveLength(1);
  });

  it("refuses a form of another site's, or with more in it", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const browser = t.browser();
    const { asked, options } = askedIn(await browser.get("/enroll/sign-in"));
    const body = new URLSearchParams({
      asked,
      answer: alex.device.get(options),
    }).toString();
    const origin = { origin: "https://evil.example.com" };
    const site = { "sec-fetch-site": "cross-site" };
    for (const headers of [origin, site, { origin: undefined }]) {
      const answer = await browser.post("/enroll/sign-in", body, headers);
      expect(answer.status).toBe(403);
    }
    const more = await browser.post("/enroll/sign-in", `${body}&name=x`);
    expect(more.status).toBe(403);
    const long = await browser.post(
      "/enroll/sign-in",
      `${body}&${"x".repeat(9000)}`,
    );
    expect(long.status).toBe(413);
    expect((await browser.post("/enroll/sign-in", body)).status).toBe(303);
  });

  it("goes on to the app that is being connected", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.people.enroll(alex.account, BUDGET);
    const browser = t.browser();
    browser.cookies.set(BROWSER_COOKIE, BROWSER);
    const ask = `/enroll/connect-app?request=${ASKED.id}`;
    const sent = await browser.get(ask);
    expect(sent.location).toBe(`/enroll/sign-in?request=${ASKED.id}`);
    const shown = await browser.get(sent.location ?? "");
    expect(shown.headers["Cross-Origin-Opener-Policy"]).toBe("unsafe-none");
    const answer = await answerWith(browser, shown, alex.device);
    expect(answer.location).toBe(ask);
    const page = await browser.get(ask);
    expect(page.body).toContain(ASKED.appName);
    await browser.post("/enroll/connect-app", {
      request: ASKED.id,
      answer: "allow",
    });
    expect(t.tokenMaker.allowed).toMatchObject([{ id: alex.id }]);
  });
});

describe("a disabled person", () => {
  it("isn't let in by a passkey or a link, and uses up neither", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    t.people.enroll(sam.account, BUDGET);
    const { secret } = t.links.make({
      kind: "reset",
      personId: sam.id,
      madeBy: alex.id,
    });
    const browser = t.browser();
    const before = await t.openLink(secret, browser);
    t.people.disable(sam.id);
    const { answer } = await t.signIn(sam.device);
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("An admin of this server stopped it.");
    expect((await t.openLink(secret)).status).toBe(403);
    const made = await answerWith(browser, before, t.device());
    expect(made.status).toBe(403);
    expect(t.accounts.passkeysOf(sam.id)).toHaveLength(1);
    expect(t.people.byId(sam.id)?.budgets).toHaveLength(1);
    // Let in again, both are as they were.
    t.people.enable(sam.id);
    expect((await t.signIn(sam.device)).answer.status).toBe(303);
    expect((await t.openLink(secret)).status).toBe(200);
  });
});

describe("other links", () => {
  it("lets someone invited choose their name, as no admin", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { secret } = t.links.make({
      kind: "invitation",
      name: "Robin Vale",
      madeBy: alex.id,
    });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    expect(shown.body).toContain("You&#39;re invited");
    expect(shown.body).toContain("Not Robin Vale?");
    await answerWith(browser, shown, t.device(), { name: "Robin" });
    expect(t.accounts.all().at(-1)).toMatchObject({
      name: "Robin",
      isAdmin: false,
    });
    expect((await browser.get("/enroll/admin")).status).toBe(403);
    expect(t.logged).toContainEqual(
      expect.objectContaining({ code: "joined", by: alex.id }),
    );
  });

  it("says who is signed in, and signs them out as the new one begins", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { secret } = t.links.make({
      kind: "invitation",
      name: "Robin",
      madeBy: alex.id,
    });
    const old = alex.browser.cookies.get(SESSION_COOKIE) ?? "";
    const shown = await t.openLink(secret, alex.browser);
    expect(shown.body).toContain("signed in as <strong>Alex</strong>");
    await answerWith(alex.browser, shown, t.device(), { name: "Robin" });
    const home = await alex.browser.get("/enroll");
    expect(home.body).toContain("Signed in as <strong>Robin</strong>");
    const before = t.browser();
    before.cookies.set(SESSION_COOKIE, old);
    expect((await before.get("/enroll")).body).toContain("Sign in with");
    // To their own account, there is nobody to warn of.
    const own = t.links.make({ kind: "admin-recovery", personId: alex.id });
    const { browser } = await t.signIn(alex.device);
    expect((await t.openLink(own.secret, browser)).body).not.toContain(
      "This browser is signed in",
    );
  });

  it("resets a sign-in: passkeys, codes, keys and apps all go", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    t.people.enroll(sam.account, BUDGET);
    const { secret } = t.links.make({
      kind: "reset",
      personId: sam.id,
      madeBy: alex.id,
    });
    // Until it is used, nothing is gone.
    expect((await sam.browser.get("/enroll")).body).toContain("connected");
    const browser = t.browser();
    const device = t.device();
    const shown = await t.openLink(secret, browser);
    expect(shown.body).toContain("Creating it deletes your old passkeys");
    expect((await answerWith(browser, shown, device)).status).toBe(200);
    expect(t.people.byId(sam.id)).toBeNull();
    expect(t.dropped).toEqual([sam.id]);
    expect(t.accounts.byId(sam.id)?.name).toBe("Sam");
    expect((await t.signIn(sam.device)).answer.status).toBe(403);
    expect((await t.signIn(device)).answer.status).toBe(303);
    expect((await sam.browser.get("/enroll")).body).toContain("Sign in with");
    const [old = ""] = sam.codes;
    expect(t.codes.find((await t.codes.hashOf(old)) ?? "")).toBeNull();
    expect(t.codes.countOf(sam.id)).toBe(8);
  });

  it.each([true, false])(
    "gives an admin a new passkey and codes, old passkeys removed: %s",
    async (removes) => {
      const t = setup();
      const alex = await t.firstAdmin();
      t.people.enroll(alex.account, BUDGET);
      const { secret } = t.links.make({
        kind: "admin-recovery",
        personId: alex.id,
      });
      const browser = t.browser();
      const shown = await t.openLink(secret, browser);
      expect(shown.body).toContain("Remove my old passkeys");
      const answer = await answerWith(
        browser,
        shown,
        t.device(),
        removes ? { remove: "on" } : {},
      );
      expect(answer.body).toContain("Save your recovery codes");
      expect(t.accounts.passkeysOf(alex.id)).toHaveLength(removes ? 1 : 2);
      expect((await t.signIn(alex.device)).answer.status).toBe(
        removes ? 403 : 303,
      );
      // Their keys and apps stay.
      expect(t.people.byId(alex.id)?.budgets).toHaveLength(1);
      expect(t.accounts.byId(alex.id)?.isAdmin).toBe(true);
    },
  );
});

describe("a session", () => {
  it("is an admin's only while they are one", async () => {
    const t = setup();
    const { browser, id } = await t.firstAdmin();
    expect((await browser.get("/enroll/admin")).status).toBe(200);
    t.accounts.setAdmin(id, false);
    expect((await browser.get("/enroll/admin")).status).toBe(403);
  });

  it("is over once the account is gone", async () => {
    const t = setup();
    const { browser, id } = await t.firstAdmin();
    t.accounts.remove(id);
    expect((await browser.get("/enroll")).body).toContain("Sign in with");
  });
});

it("logs no secret, answer or code", async () => {
  const t = setup();
  const alex = await t.firstAdmin();
  await t.signIn(alex.device);
  const text = JSON.stringify(t.logged);
  for (const code of alex.codes) expect(text).not.toContain(code);
  expect(text).not.toContain(alex.account.handle);
  expect(text).not.toContain("Alex");
});
