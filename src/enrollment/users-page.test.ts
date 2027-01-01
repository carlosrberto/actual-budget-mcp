// The Users page where people have an account here: who is listed, and each
// thing an admin does, with what it ends.

import { describe, expect, it } from "vitest";
import { SERVER } from "../testing/page.js";
import type { PageBrowser } from "../testing/page-browser.js";
import {
  answerWith,
  hiddenIn,
  passkeysPageTests,
} from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const MINUTE_MS = 60_000;
const USERS = "/enroll/admin";
const BUDGET = {
  label: "Sam",
  serverUrl: SERVER,
  syncId: "sync-home",
  credential: { apiKey: "actual_invented" },
};

const secretIn = (body: string) =>
  /\/enroll\/join#([\w-]{43})</.exec(body)?.[1] ?? "";

/** As from the page that asks first, whose form is good once. */
async function invite(browser: PageBrowser, name: string) {
  const path = `${USERS}/invite`;
  const form = hiddenIn(await browser.get(path), path);
  return browser.post(path, { ...form, name });
}
async function reset(browser: PageBrowser, id: string) {
  const path = `${USERS}/reset`;
  const form = hiddenIn(await browser.get(`${path}?id=${id}`), path);
  return browser.post(path, form);
}

async function withSam() {
  const t = setup();
  const alex = await t.firstAdmin();
  const sam = await t.invited(alex.id);
  await alex.browser.get(USERS);
  return { t, alex, sam };
}

describe("the list", () => {
  it("has everyone with an account, a budget or not", async () => {
    const { t, alex, sam } = await withSam();
    t.people.enroll(sam.account, { ...BUDGET, name: "Secret name" });
    const { body } = await alex.browser.get(USERS);
    expect(body).toContain("Alex (you)");
    expect(body).toContain(alex.id);
    expect(body).toContain("None yet");
    expect(body).toMatch(/<code>b-[0-9a-f]{12}<\/code>/);
    expect(body).not.toContain("Secret name");
    expect(body).not.toContain("sync-home");
    // To oneself there is nothing to make or to reset.
    expect(body).not.toContain(`role?id=${alex.id}`);
    expect(body).toContain(`role?id=${sam.id}`);
    expect(body).toContain(`reset?id=${sam.id}`);
  });

  it("is for admins alone, as is all it does", async () => {
    const { t, alex, sam } = await withSam();
    const paths = [
      "",
      "/invite",
      `/role?id=${alex.id}`,
      `/reset?id=${alex.id}`,
    ];
    for (const path of paths) {
      expect((await sam.browser.get(`${USERS}${path}`)).status).toBe(403);
      expect((await t.browser().get(`${USERS}${path}`)).location).toBe(
        "/enroll",
      );
    }
    await sam.browser.get("/enroll");
    for (const [path, fields] of [
      ["/invite", { name: "Eve", once: "x" }],
      ["/invite/cancel", { id: "x" }],
      ["/role", { id: sam.id, role: "admin" }],
      ["/reset", { id: alex.id, once: "x" }],
      ["/remove", { id: alex.id }],
      ["/disable", { id: alex.id }],
      ["/enable", { id: alex.id }],
    ] as const) {
      const answer = await sam.browser.post(`${USERS}${path}`, fields);
      expect(answer.status).toBe(403);
    }
    expect(t.accounts.all().map(({ isAdmin }) => isAdmin)).toEqual([
      true,
      false,
    ]);
    expect(t.links.invitations()).toEqual([]);
  });
});

describe("an invitation", () => {
  it("is a link shown once, which lets one person in", async () => {
    const { t, alex } = await withSam();
    const shown = await invite(alex.browser, "Robin Vale");
    expect(shown.body).toContain("<h1>Send this link to Robin Vale</h1>");
    expect(shown.body).toContain("until 2027-01-02 12:00 UTC");
    const secret = secretIn(shown.body);
    const list = await alex.browser.get(USERS);
    expect(list.body).toContain("Waiting to join");
    expect(list.body).not.toContain(secret);
    expect(JSON.stringify(t.logged)).not.toContain(secret);
    const browser = t.browser();
    await answerWith(browser, await t.openLink(secret, browser), t.device(), {
      name: "Robin",
    });
    expect(t.accounts.all()).toHaveLength(3);
    expect((await alex.browser.get(USERS)).body).not.toContain("Waiting");
  });

  it("can be cancelled, and then lets nobody in", async () => {
    const { t, alex } = await withSam();
    const shown = await invite(alex.browser, "Robin");
    const [waiting] = t.links.invitations();
    const cancel = () =>
      alex.browser.post(`${USERS}/invite/cancel`, { id: waiting?.id ?? "" });
    await alex.browser.get(USERS);
    expect((await cancel()).location).toBe(USERS);
    expect((await t.openLink(secretIn(shown.body))).status).toBe(403);
    expect((await cancel()).status).toBe(409);
  });

  it("needs a name", async () => {
    const { t, alex } = await withSam();
    const answer = await invite(alex.browser, "\u200b");
    expect(answer.status).toBe(422);
    expect(t.links.invitations()).toEqual([]);
  });
});

describe("disabling", () => {
  it("cuts someone without a budget off, and lets them back in", async () => {
    const { t, alex, sam } = await withSam();
    await alex.browser.post(`${USERS}/disable`, { id: sam.id });
    expect((await sam.browser.get("/enroll")).body).toContain("Sign in with");
    expect((await t.signIn(sam.device)).answer.status).toBe(403);
    expect((await alex.browser.get(USERS)).body).toContain("Disabled");
    await alex.browser.post(`${USERS}/enable`, { id: sam.id });
    expect(t.people.byId(sam.id)).toBeNull();
    expect((await t.signIn(sam.device)).answer.status).toBe(303);
    expect(t.dropped).toEqual([sam.id, sam.id]);
  });

  it("keeps the budgets of someone who has some", async () => {
    const { t, alex, sam } = await withSam();
    t.people.enroll(sam.account, BUDGET);
    await alex.browser.post(`${USERS}/disable`, { id: sam.id });
    expect(t.people.byId(sam.id)).toMatchObject({ disabled: true });
    await alex.browser.post(`${USERS}/enable`, { id: sam.id });
    expect(t.people.byId(sam.id)).toMatchObject({
      disabled: false,
      budgets: [{ syncId: "sync-home" }],
    });
  });
});

describe("removing", () => {
  it("takes the account, its passkeys and its budgets", async () => {
    const { t, alex, sam } = await withSam();
    t.people.enroll(sam.account, BUDGET);
    await alex.browser.post(`${USERS}/remove`, { id: sam.id });
    expect(t.accounts.byId(sam.id)).toBeNull();
    expect(t.people.byId(sam.id)).toBeNull();
    expect((await sam.browser.get("/enroll")).body).toContain("Sign in with");
    expect((await t.signIn(sam.device)).answer.status).toBe(403);
    expect(
      (await alex.browser.post(`${USERS}/remove`, { id: sam.id })).status,
    ).toBe(409);
  });
});

describe("an admin", () => {
  const setRole = (browser: PageBrowser, id: string, role: string) =>
    browser.post(`${USERS}/role`, { id, role });

  it("makes another one, and takes it away", async () => {
    const { alex, sam } = await withSam();
    const asked = await alex.browser.get(`${USERS}/role?id=${sam.id}`);
    expect(asked.body).toContain("<h1>Make Sam an admin?</h1>");
    await setRole(alex.browser, sam.id, "admin");
    expect((await sam.browser.get(USERS)).status).toBe(200);
    const back = await alex.browser.get(`${USERS}/role?id=${sam.id}`);
    expect(back.body).toContain("<h1>Remove Sam as an admin?</h1>");
    await setRole(alex.browser, sam.id, "user");
    expect((await sam.browser.get(USERS)).status).toBe(403);
    expect((await setRole(alex.browser, sam.id, "owner")).status).toBe(400);
    expect((await setRole(alex.browser, alex.id, "user")).status).toBe(409);
    expect((await setRole(alex.browser, "u-none", "user")).status).toBe(409);
  });

  it("is asked for their passkey first, and comes back to the same page", async () => {
    const { t, alex, sam } = await withSam();
    t.wait(5 * MINUTE_MS);
    for (const [path, fields] of [
      ["role", { id: sam.id, role: "admin" }],
      ["reset", { id: sam.id, once: "x" }],
    ] as const) {
      const asked = await alex.browser.post(`${USERS}/${path}`, fields);
      const to = `/enroll/confirm?to=${path}&id=${sam.id}`;
      expect(asked.location).toBe(to);
      const shown = await alex.browser.get(to);
      expect(shown.body).toContain(
        "You're about to change someone&#39;s access.",
      );
      const answer = await answerWith(alex.browser, shown, alex.device);
      expect(answer.location).toBe(`${USERS}/${path}?id=${sam.id}`);
      t.wait(5 * MINUTE_MS);
    }
    expect(t.accounts.byId(sam.id)?.isAdmin).toBe(false);
  });

  it("is asked for it before inviting, and before a name is typed", async () => {
    const { t, alex } = await withSam();
    t.wait(5 * MINUTE_MS);
    const to = "/enroll/confirm?to=invite";
    const path = `${USERS}/invite`;
    expect((await alex.browser.get(path)).location).toBe(to);
    const sent = await alex.browser.post(path, { name: "Kim", once: "x" });
    expect(sent.location).toBe(to);
    expect(t.links.invitations()).toEqual([]);
    const shown = await alex.browser.get(to);
    expect(shown.body).toContain("change someone&#39;s access");
    const back = await answerWith(alex.browser, shown, alex.device);
    expect(back.location).toBe(path);
    expect((await invite(alex.browser, "Kim")).status).toBe(200);
  });

  it.each(["enable", "remove"])(
    "is asked for it, whoever it is about: %s",
    async (path) => {
      const { t, alex, sam } = await withSam();
      if (path === "enable") t.people.stop(sam.account, "Sam");
      t.wait(5 * MINUTE_MS);
      await alex.browser.get(USERS);
      const send = () => alex.browser.post(`${USERS}/${path}`, { id: sam.id });
      const asked = await send();
      expect(asked.location).toBe("/enroll/confirm?to=users");
      expect(t.accounts.byId(sam.id)).not.toBeNull();
      expect(t.people.byId(sam.id)?.disabled).toBe(
        path === "enable" ? true : undefined,
      );
      const shown = await alex.browser.get(asked.location ?? "");
      await answerWith(alex.browser, shown, alex.device);
      expect((await send()).location).toBe(USERS);
      expect(t.people.byId(sam.id)).toBeNull();
    },
  );

  it("is never the last to go, nor left with one who can't sign in", async () => {
    const { t, alex, sam } = await withSam();
    for (const path of ["disable", "remove"]) {
      const answer = await alex.browser.post(`${USERS}/${path}`, {
        id: alex.id,
      });
      expect(answer.status).toBe(409);
      expect(answer.body).toContain("the only admin");
    }
    await setRole(alex.browser, sam.id, "admin");
    t.accounts.removePasskeys(sam.id);
    const still = await alex.browser.post(`${USERS}/remove`, { id: alex.id });
    expect(still.status).toBe(409);
    expect(t.accounts.byId(alex.id)?.isAdmin).toBe(true);
  });

  it.each(["disable", "remove", "role"])(
    "takes the links they made along: %s",
    async (path) => {
      const { t, alex, sam } = await withSam();
      await setRole(alex.browser, sam.id, "admin");
      await sam.browser.get(USERS);
      const made = await invite(sam.browser, "Eve");
      const other = await reset(sam.browser, alex.id);
      const own = await invite(alex.browser, "Kim");
      await alex.browser.post(`${USERS}/${path}`, {
        id: sam.id,
        ...(path === "role" ? { role: "user" } : {}),
      });
      for (const { body } of [made, other]) {
        expect(secretIn(body)).not.toBe("");
        expect((await t.openLink(secretIn(body))).status).toBe(403);
      }
      expect((await t.openLink(secretIn(own.body))).status).toBe(200);
    },
  );
});

describe("a reset", () => {
  it("is a link, and nothing changes until it is used", async () => {
    const { t, alex, sam } = await withSam();
    t.people.enroll(sam.account, BUDGET);
    const asked = await alex.browser.get(`${USERS}/reset?id=${sam.id}`);
    expect(asked.body).toContain("their apps are disconnected");
    const shown = await reset(alex.browser, sam.id);
    expect(shown.body).toContain(
      "Nothing changes for Sam until it&#39;s used.",
    );
    expect((await t.signIn(sam.device)).answer.status).toBe(303);
    const browser = t.browser();
    const device = t.device();
    const opened = await t.openLink(secretIn(shown.body), browser);
    expect((await answerWith(browser, opened, device)).status).toBe(200);
    expect(t.people.byId(sam.id)).toBeNull();
    expect((await t.signIn(device)).answer.status).toBe(303);
    expect(
      (
        await alex.browser.post(`${USERS}/reset`, {
          id: alex.id,
          once: "another",
        })
      ).status,
    ).toBe(409);
  });
});

it("turns a budget's write tools on, by its id in the log", async () => {
  const { t, alex, sam } = await withSam();
  t.people.enroll(sam.account, BUDGET);
  const { body } = await alex.browser.get(USERS);
  const budget = /name="budget" value="([^"]+)"/.exec(body)?.[1] ?? "";
  await alex.browser.post(`${USERS}/writes-on`, { id: sam.id, budget });
  expect(t.people.byId(sam.id)?.budgets[0]?.writes).toBe(true);
});
