// A recovery code: what it lets its person do, and what it doesn't.

import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../cookies.js";
import { SERVER } from "../testing/page.js";
import {
  answerWith,
  passkeysPageTests,
  postOpen,
} from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const RECOVER = "/enroll/recover";

async function withCode() {
  const t = setup();
  const alex = await t.firstAdmin();
  t.people.enroll(alex.account, {
    label: "Alex",
    serverUrl: SERVER,
    syncId: "sync-home",
    credential: { apiKey: "actual_invented" },
  });
  const [code = ""] = alex.codes;
  const use = (browser = t.browser(), typed = code) =>
    postOpen(browser, RECOVER, { code: typed });
  return { t, alex, code, use };
}

describe("a recovery code", () => {
  it("gives a new passkey, signs in, and is used up by it", async () => {
    const { t, alex, code, use } = await withCode();
    const browser = t.browser();
    const page = await browser.get(RECOVER);
    expect(page.body).toContain("<h1>Use a recovery code</h1>");
    // However it is typed.
    const typed = ` ${code.toLowerCase().replaceAll("-", " ")} `;
    const shown = await use(browser, typed);
    expect(shown.body).toContain("You'll have 7 left after this.");
    expect(shown.body).not.toContain(code);
    // Typing it alone used nothing up, and signed nobody in.
    expect(t.codes.countOf(alex.id)).toBe(8);
    expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
    const device = t.device();
    const answer = await answerWith(browser, shown, device, { remove: "on" });
    expect(answer).toMatchObject({
      status: 303,
      location: "/enroll/how-you-sign-in",
    });
    expect((await browser.get(answer.location ?? "")).body).toContain(
      "You have 7 of 8 codes left.",
    );
    expect((await t.signIn(device)).answer.status).toBe(303);
    expect((await t.signIn(alex.device)).answer.status).toBe(403);
    // Whoever has the lost device is out; the budgets stay.
    expect((await alex.browser.get("/enroll")).body).toContain("Sign in with");
    expect(t.people.byId(alex.id)?.budgets).toHaveLength(1);
    expect(t.dropped).toEqual([]);
    expect(t.logged).toContainEqual(
      expect.objectContaining({ code: "code-used", principal: alex.id }),
    );
    expect(JSON.stringify(t.logged)).not.toContain(code);
  });

  it("keeps the old passkeys when asked to", async () => {
    const { t, alex, use } = await withCode();
    const browser = t.browser();
    await answerWith(browser, await use(browser), t.device());
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(2);
    expect((await t.signIn(alex.device)).answer.status).toBe(303);
  });

  it("works once, though two browsers had its page", async () => {
    const { t, alex, use } = await withCode();
    const [one, two] = [t.browser(), t.browser()];
    const [first, second] = [await use(one), await use(two)];
    expect((await answerWith(one, first, t.device())).status).toBe(303);
    const late = await answerWith(two, second, t.device());
    expect(late.status).toBe(403);
    expect(two.cookies.has(SESSION_COOKIE)).toBe(false);
    expect((await use()).status).toBe(403);
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(2);
    expect(t.codes.countOf(alex.id)).toBe(7);
  });

  it("isn't used up by an answer that isn't good", async () => {
    const { t, alex, use } = await withCode();
    const browser = t.browser();
    const shown = await use(browser);
    const twist = { isVerified: false };
    const bad = await answerWith(browser, shown, t.device(), {}, twist);
    expect(bad.status).toBe(403);
    expect(t.codes.countOf(alex.id)).toBe(8);
    expect((await answerWith(browser, bad, t.device())).status).toBe(303);
  });

  it("isn't used up, and lets nobody in, while an admin stopped them", async () => {
    const { t, alex, use } = await withCode();
    const browser = t.browser();
    const before = await use(browser);
    t.people.disable(alex.id);
    const refused = await use();
    expect(refused.status).toBe(403);
    expect(refused.body).toContain("An admin of this server stopped it.");
    expect((await answerWith(browser, before, t.device())).status).toBe(403);
    expect(t.codes.countOf(alex.id)).toBe(8);
    expect(t.accounts.passkeysOf(alex.id)).toHaveLength(1);
    t.people.enable(alex.id);
    expect((await use()).status).toBe(200);
  });

  it("is refused when it is wrong, and however often, others' still work", async () => {
    const { use } = await withCode();
    const wrong = ["", "x", "2222-2222-2222", "a".repeat(5000)];
    for (const typed of [...wrong, ...Array(12).fill("3333-3333-3333")]) {
      const answer = await use(undefined, typed);
      expect(answer.status).toBe(403);
      expect(answer.body).toContain("That code doesn&#39;t work.");
    }
    expect((await use()).status).toBe(200);
  });

  it("waits for its turn in a burst, and isn't checked when too many wait", async () => {
    const { t, use } = await withCode();
    const answers = await Promise.all(Array.from({ length: 25 }, () => use()));
    const count = (is: number) =>
      answers.filter(({ status }) => status === is).length;
    // Two are checked at once, and twenty wait.
    expect([count(200), count(503)]).toEqual([22, 3]);
    // Signing in isn't held up by it.
    expect((await t.browser().get("/enroll/sign-in")).body).toContain(
      `<a href="${RECOVER}">I can't use my passkey</a>`,
    );
  });

  it("says who is signed in there, and signs them out", async () => {
    const { t, alex, use } = await withCode();
    const sam = await t.invited(alex.id);
    const shown = await use(sam.browser);
    expect(shown.body).toContain("signed in as <strong>Sam</strong>");
    await answerWith(sam.browser, shown, t.device());
    const home = await sam.browser.get("/enroll");
    expect(home.body).toContain("Signed in as <strong>Alex</strong>");
  });
});
