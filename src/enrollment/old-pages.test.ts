// Pages that were left open, loaded again or opened by another way than the
// one they are for: nobody loses what they were doing, nothing is done twice,
// and what the page says of it is true.

import { describe, expect, it } from "vitest";
import { ASKED_MS, REMEMBERED_MS } from "../passkeys/asked.js";
import type { PageBrowser, Shown } from "../testing/page-browser.js";
import {
  answerWith,
  askedIn,
  codesIn,
  hiddenIn,
  passkeysPageTests,
  postOpen,
} from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const MINUTE_MS = 60_000;
const USERS = "/enroll/admin";
const HOW = "/enroll/how-you-sign-in";
const TOO_LATE =
  "That took too long, or was started in another window. Try again.";

/** As the script does for a page that is too old to ask a device from. */
const askAnew = (
  browser: PageBrowser,
  page: Shown,
  fields: Readonly<Record<string, string>> = {},
) =>
  postOpen(browser, askedIn(page).action, {
    ...hiddenIn(page, askedIn(page).action),
    answer: "",
    ...fields,
  });

describe("a page that was open for too long", () => {
  const ways = [
    ["sent late", ASKED_MS, answerWith],
    [
      "asked anew before",
      6 * MINUTE_MS,
      (browser: PageBrowser, page: Shown, _device: unknown, fields = {}) =>
        askAnew(browser, page, fields),
    ],
  ] as const;

  it.each(ways)(
    "signs in on the way to the same app: %s",
    async (_, ms, send) => {
      const t = setup();
      const alex = await t.firstAdmin();
      const browser = t.browser();
      const shown = await browser.get("/enroll/sign-in?request=abc");
      t.wait(ms);
      const late = await send(browser, shown, alex.device);
      expect(late.status).toBe(403);
      expect(late.body).toContain(TOO_LATE);
      expect(late.headers["Cross-Origin-Opener-Policy"]).toBe("unsafe-none");
      const answer = await answerWith(browser, late, alex.device);
      expect(answer.location).toBe("/enroll/connect-app?request=abc");
    },
  );

  it.each(ways)("goes on from a link, as it was: %s", async (_, ms, send) => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    t.wait(ms);
    const late = await send(browser, shown, t.device(), { name: "Alex" });
    expect(late.body).toContain("<h1>Set up this server</h1>");
    expect(late.body).toContain(TOO_LATE);
    expect(late.body).toContain('value="Alex"');
    expect(t.accounts.all()).toEqual([]);
    const answer = await answerWith(browser, late, t.device(), {
      name: "Alex",
    });
    expect(answer.status).toBe(200);
  });

  it.each(ways)(
    "goes on from a recovery code, which is still good: %s",
    async (_, ms, send) => {
      const t = setup();
      const alex = await t.firstAdmin();
      const browser = t.browser();
      const shown = await postOpen(browser, "/enroll/recover", {
        code: alex.codes[0] ?? "",
      });
      t.wait(ms);
      const late = await send(browser, shown, t.device());
      expect(late.body).toContain("You'll have 7 left after this.");
      expect(late.body).toContain(TOO_LATE);
      // They had it off: it isn't put on again behind their back.
      expect(late.body).not.toMatch(/name="remove" checked/);
      expect((await answerWith(browser, late, t.device())).status).toBe(303);
      expect(t.accounts.passkeysOf(alex.id)).toHaveLength(2);
    },
  );

  it.each(ways)(
    "confirms it's them, and goes back there: %s",
    async (_, ms, send) => {
      const t = setup();
      const alex = await t.firstAdmin();
      const sam = await t.invited(alex.id);
      const shown = await alex.browser.get(
        `/enroll/confirm?to=role&id=${sam.id}`,
      );
      t.wait(ms);
      const late = await send(alex.browser, shown, alex.device);
      expect(late.body).toContain(TOO_LATE);
      const answer = await answerWith(alex.browser, late, alex.device);
      expect(answer.location).toBe(`${USERS}/role?id=${sam.id}`);
    },
  );

  it("adds a passkey after all", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const shown = await alex.browser.get(`${HOW}/add`);
    t.wait(4 * MINUTE_MS);
    const late = await askAnew(alex.browser, shown);
    expect(late.body).toContain(TOO_LATE);
    const answer = await answerWith(alex.browser, late, t.device());
    expect(answer.location).toBe(HOW);
  });

  it("keeps the old passkeys of an admin who said so, after a bad answer", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { secret } = t.links.make({
      kind: "admin-recovery",
      personId: alex.id,
    });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    expect(shown.body).toMatch(/name="remove" checked/);
    const twist = { isVerified: false };
    const off = await answerWith(browser, shown, t.device(), {}, twist);
    expect(off.body).not.toMatch(/name="remove" checked/);
    const on = await answerWith(
      browser,
      off,
      t.device(),
      { remove: "on" },
      twist,
    );
    expect(on.body).toMatch(/name="remove" checked/);
  });

  it("isn't asked anew in another browser, or after a day", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    const other = await askAnew(t.browser(), shown, { name: "Eve" });
    expect(other.status).toBe(403);
    expect(other.body).toContain(
      "Start again, from your link or your recovery code.",
    );
    expect(other.body).not.toContain("data-passkey");
    t.wait(REMEMBERED_MS);
    const late = await askAnew(browser, shown, { name: "Alex" });
    expect(late.body).toContain("Start again, from your link");
  });
});

describe("a page loaded again", () => {
  it("doesn't say that a passkey wasn't created, which was", async () => {
    const t = setup();
    const { secret } = t.links.make({ kind: "first-admin" });
    const browser = t.browser();
    const shown = await t.openLink(secret, browser);
    const device = t.device();
    const { asked, options } = askedIn(shown);
    const sent = { asked, answer: device.create(options), name: "Alex" };
    const create = () => postOpen(browser, "/enroll/create-passkey", sent);
    expect(codesIn(await create())).toHaveLength(8);
    const again = await create();
    expect(again.status).toBe(303);
    const how = await browser.get(again.location ?? "");
    expect(how.body).toContain("<h1>How you sign in</h1>");
    expect(how.body).toContain("Your passkey was created.");
    expect(t.accounts.all()).toHaveLength(1);
    expect(t.accounts.passkeysOf(t.accounts.all()[0]?.personId ?? "")).toEqual([
      expect.anything(),
    ]);
    // Nobody else is told so, whatever they send.
    const other = await postOpen(t.browser(), "/enroll/create-passkey", sent);
    expect(other.status).toBe(403);
    // Nor is it said to someone who comes by another way.
    expect((await browser.get(HOW)).body).not.toContain("was created.");
  });

  it("makes one invitation", async () => {
    const t = setup();
    const { browser } = await t.firstAdmin();
    const page = await browser.get(`${USERS}/invite`);
    const sent = { ...hiddenIn(page, `${USERS}/invite`), name: "Sam" };
    const first = await browser.post(`${USERS}/invite`, sent);
    expect(first.status).toBe(200);
    const again = await browser.post(`${USERS}/invite`, sent);
    expect(again.location).toBe(USERS);
    expect(t.links.invitations()).toHaveLength(1);
    // From another page, the same name is another person.
    const page2 = await browser.get(`${USERS}/invite`);
    await browser.post(`${USERS}/invite`, {
      ...hiddenIn(page2, `${USERS}/invite`),
      name: "Sam",
    });
    expect(t.links.invitations()).toHaveLength(2);
  });

  it("leaves the reset link that was sent as it is", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    const page = await alex.browser.get(`${USERS}/reset?id=${sam.id}`);
    const sent = hiddenIn(page, `${USERS}/reset`);
    const first = await alex.browser.post(`${USERS}/reset`, sent);
    const secret = /\/enroll\/join#([\w-]{43})</.exec(first.body)?.[1] ?? "";
    const again = await alex.browser.post(`${USERS}/reset`, sent);
    expect(again.location).toBe(USERS);
    expect((await t.openLink(secret)).status).toBe(200);
  });

  it("leaves the new codes that were saved as they are", async () => {
    const t = setup();
    const { browser } = await t.firstAdmin();
    const page = await browser.get(HOW);
    const sent = hiddenIn(page, `${HOW}/new-codes`);
    const [code = ""] = codesIn(await browser.post(`${HOW}/new-codes`, sent));
    const again = await browser.post(`${HOW}/new-codes`, sent);
    expect(again.location).toBe(HOW);
    expect(t.codes.find((await t.codes.hashOf(code)) ?? "")).not.toBeNull();
  });
});

it("says to open the link again, where its secret is gone", async () => {
  const t = setup();
  const shown = await t.openLink("");
  expect(shown.status).toBe(400);
  expect(shown.body).toContain("Open the link from your message again.");
  expect(shown.body).not.toContain("already used");
});

describe("stopping an admin", () => {
  it.each(["disable", "remove"])("takes the passkey again: %s", async (how) => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    t.accounts.setAdmin(sam.id, true);
    t.wait(5 * MINUTE_MS);
    await alex.browser.get(USERS);
    const stop = () =>
      alex.browser.post(`${USERS}/${how}`, {
        id: sam.id,
      });
    const asked = await stop();
    expect(asked.location).toBe("/enroll/confirm?to=users");
    expect(t.people.byId(sam.id)).toBeNull();
    const shown = await alex.browser.get(asked.location ?? "");
    expect(shown.body).toContain("change someone&#39;s access");
    const back = await answerWith(alex.browser, shown, alex.device);
    expect(back.location).toBe(USERS);
    expect((await stop()).location).toBe(USERS);
    expect((await t.signIn(sam.device)).answer.status).toBe(403);
  });

  it.each(["disable", "remove"])("is quick for a user: %s", async (how) => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    t.wait(5 * MINUTE_MS);
    await alex.browser.get(USERS);
    const answer = await alex.browser.post(`${USERS}/${how}`, { id: sam.id });
    expect(answer.location).toBe(USERS);
    expect((await t.signIn(sam.device)).answer.status).toBe(403);
  });
});
