// Someone's own passkeys and codes over the whole page, and the passkey asked
// again before they change.

import { describe, expect, it } from "vitest";
import { MAX_PASSKEYS } from "../passkeys/accounts.js";
import type { PageBrowser } from "../testing/page-browser.js";
import {
  answerWith,
  askedIn,
  codesIn,
  passkeysPageTests,
} from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const MINUTE_MS = 60_000;
const HOME = "/enroll/sign-in-options";

type Setup = ReturnType<typeof setup>;

/** Another passkey for whoever is signed in there. */
async function add(t: Setup, browser: PageBrowser) {
  const device = t.device();
  const answer = await answerWith(
    browser,
    await browser.get(`${HOME}/add`),
    device,
  );
  return { device, answer };
}

describe("sign-in options", () => {
  it("lists the passkeys and how many codes are left", async () => {
    const t = setup();
    const { browser } = await t.firstAdmin();
    const { body } = await browser.get(HOME);
    expect(body).toContain("<h1>Sign-in options</h1>");
    expect(body).toMatch(/Added \d{4}-\d\d-\d\d 12:00 UTC\.</);
    expect(body).toContain("You have 8 of 8 codes left.");
    // The only one can't be removed.
    expect(body).not.toContain("Remove this passkey");
    expect((await browser.get("/enroll")).body).toContain(`href="${HOME}"`);
    expect((await t.browser().get(HOME)).location).toBe("/enroll");
  });

  it("says at what time a passkey was added and last used", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.wait(95 * MINUTE_MS);
    const { browser } = await t.signIn(alex.device);
    expect((await browser.get(HOME)).body).toMatch(
      /Added (\d{4}-\d\d-\d\d) 12:00 UTC, last used \1 13:35 UTC\.</,
    );
  });

  it("adds a passkey that signs in to the same account", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { device, answer } = await add(t, alex.browser);
    expect(answer).toMatchObject({ status: 303, location: HOME });
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(2);
    const { browser } = await t.signIn(device);
    expect((await browser.get("/enroll")).body).toContain("Alex");
  });

  it("adds no more than it may, nor the same one twice", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const again = await answerWith(
      alex.browser,
      await alex.browser.get(`${HOME}/add`),
      alex.device,
      {},
      { challenge: "AAAA" },
    );
    expect(again.status).toBe(403);
    while (t.accounts.passkeysOf(alex.id).length < MAX_PASSKEYS) {
      await add(t, alex.browser);
    }
    expect((await add(t, alex.browser)).answer.status).toBe(409);
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(MAX_PASSKEYS);
  });

  it("names one, as text, and only one's own", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    const [{ id } = { id: "" }] = t.accounts.passkeysOf(alex.id);
    const rename = (browser: PageBrowser, name: string) =>
      browser.post(`${HOME}/rename`, { id, name });
    expect((await rename(alex.browser, "<b>Phone</b>")).location).toBe(HOME);
    expect((await alex.browser.get(HOME)).body).toContain(
      "&#60;b&#62;Phone&#60;/b&#62;",
    );
    expect((await rename(alex.browser, " ")).status).toBe(422);
    expect((await rename(sam.browser, "Mine")).status).toBe(409);
    expect(t.accounts.passkeysOf(alex.id)[0]?.name).toBe("<b>Phone</b>");
  });

  it("removes one, with the sessions that may be its own", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    const [first] = t.accounts.passkeysOf(alex.id);
    const remove = (browser: PageBrowser) =>
      browser.post(`${HOME}/remove`, { id: first?.id ?? "" });
    expect((await remove(alex.browser)).body).toContain("your only passkey");
    expect((await remove(sam.browser)).status).toBe(409);
    const { device } = await add(t, alex.browser);
    const other = await t.signIn(alex.device);
    const newer = await t.signIn(device);
    expect((await remove(newer.browser)).location).toBe(HOME);
    expect((await other.browser.get("/enroll")).body).toContain("Sign in with");
    expect((await newer.browser.get("/enroll")).body).toContain("Alex");
    expect((await t.signIn(alex.device)).answer.status).toBe(403);
    expect((await remove(newer.browser)).status).toBe(409);
  });

  it("makes new codes, and the old ones are over", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const shown = await alex.browser.post(`${HOME}/new-codes`, { once: "x" });
    const fresh = codesIn(shown);
    expect(fresh).toHaveLength(8);
    const found = async (code = "") =>
      t.codes.find((await t.codes.hashOf(code)) ?? "");
    expect(await found(alex.codes[0])).toBeNull();
    expect(await found(fresh[0])).not.toBeNull();
  });
});

describe("the passkey, asked again", () => {
  const late = async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await add(t, alex.browser);
    t.wait(5 * MINUTE_MS);
    return { t, alex };
  };

  it("is asked after five minutes, before anything changes", async () => {
    const { t, alex } = await late();
    const [first] = t.accounts.passkeysOf(alex.id);
    const before = JSON.stringify(
      t.database.all("SELECT * FROM recovery_codes"),
    );
    const removed = await alex.browser.post(`${HOME}/remove`, {
      id: first?.id ?? "",
    });
    expect(removed.location).toBe("/enroll/confirm?to=passkeys");
    const codes = await alex.browser.post(`${HOME}/new-codes`, { once: "x" });
    expect(codes.location).toBe("/enroll/confirm?to=passkeys");
    const adding = await alex.browser.get(`${HOME}/add`);
    expect(adding.location).toBe("/enroll/confirm?to=add");
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(2);
    expect(JSON.stringify(t.database.all("SELECT * FROM recovery_codes"))).toBe(
      before,
    );
    // A name changes nobody's access.
    const named = await alex.browser.post(`${HOME}/rename`, {
      id: first?.id ?? "",
      name: "Phone",
    });
    expect(named.location).toBe(HOME);
  });

  it("goes back to where they were, and isn't asked again for a while", async () => {
    const { alex } = await late();
    const asked = await alex.browser.get("/enroll/confirm?to=add");
    expect(asked.body).toContain("You're about to change how you sign in.");
    // It knows who it asks, so a device may leave out whose it is.
    const answer = await answerWith(
      alex.browser,
      asked,
      alex.device,
      {},
      { handle: null },
    );
    expect(answer.location).toBe(`${HOME}/add`);
    expect((await alex.browser.get(`${HOME}/add`)).status).toBe(200);
  });

  it("takes only their own passkey, and only the session it asked", async () => {
    const { t, alex } = await late();
    const sam = await t.invited(alex.id);
    const asked = await alex.browser.get("/enroll/confirm?to=passkeys");
    // A device of the person's own wouldn't answer for another's passkey.
    const { options, asked: sealed } = askedIn(asked);
    const others = await alex.browser.post("/enroll/confirm", {
      asked: sealed,
      answer: sam.device.get({ ...options, allowCredentials: undefined }),
    });
    expect(others.status).toBe(403);
    expect((await alex.browser.get(`${HOME}/add`)).location).toContain(
      "/confirm",
    );
    t.wait(5 * MINUTE_MS);
    await sam.browser.get(HOME);
    const asSam = await answerWith(sam.browser, asked, alex.device, {
      form_token: sam.browser.formToken(),
    });
    expect(asSam.status).toBe(403);
    expect((await sam.browser.get(`${HOME}/add`)).location).toContain(
      "/confirm",
    );
  });

  it("goes nowhere but to a page of its list", async () => {
    const { alex } = await late();
    for (const to of ["https://evil.example.com", "constructor", "//x"]) {
      const asked = await alex.browser.get(
        `/enroll/confirm?to=${encodeURIComponent(to)}&id=../x`,
      );
      expect(asked.body).toContain(`<a class="button quiet" href="${HOME}">`);
      expect(asked.body).not.toContain("evil");
    }
  });
});
