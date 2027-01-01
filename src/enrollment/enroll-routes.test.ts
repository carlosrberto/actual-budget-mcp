// Enrolling through the page, over a fake Actual: nothing is stored until
// the budget opened, and each person or key it isn't for is refused.

import { beforeAll, describe, expect, it } from "vitest";
import { ActualError, type ActualErrorCode } from "../actual/errors.js";
import { budgetId } from "../principals/budget-names.js";
import type { Found } from "../principals/directory.js";
import { fakePerson, found } from "../testing/fake-people.js";
import {
  ISSUER,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import {
  ADMIN,
  ALLOWED,
  HOME,
  pageTests,
  SERVER,
  SHOP,
  VAULT,
  VAULT_PASSWORD,
} from "../testing/page.js";
import { type PageBrowser, pageBrowser } from "../testing/page-browser.js";
import { credentialOf, personId } from "./people.js";
import { KEY_MS, MAX_TRIES } from "./sessions.js";

const setup = pageTests();
let key: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
});

const whoIs = (identity: string) => ({
  issuer: ISSUER,
  claim: "sub",
  identity,
});
const A = whoIs("subject-a");
const ID_A = personId(A);

const paste = (browser: PageBrowser, apiKey: string) =>
  browser.post("/enroll/key", { api_key: apiKey });
const pick = (
  browser: PageBrowser,
  syncId: string,
  password = "",
  names: { name?: string; first_name?: string } = {},
) =>
  browser.post("/enroll/budget", {
    sync_id: syncId,
    encryption_password: password,
    name: names.name ?? "",
    first_name: names.first_name ?? "",
  });

/** What is read on a page: an apostrophe is escaped where it is a value. */
const textOf = (body: string) => body.replaceAll("&#39;", "'");

async function visiting(
  claims: Record<string, unknown> = ALLOWED,
  settings: Parameters<typeof setup>[2] = {},
) {
  const made = setup(key, {}, settings);
  const { browser } = await made.signIn(claims);
  await browser.get("/enroll");
  made.logged.length = 0;
  const codes = () => made.logged.map(({ code }) => code);
  /** Their first budget, or null when they have none. */
  const stored = () => {
    const row = made.people.find(A);
    const [budget] = row?.budgets ?? [];
    return row === null || budget === undefined
      ? null
      : {
          syncId: budget.syncId,
          credential: credentialOf(row, budget, made.sealer),
          writes: budget.writes,
        };
  };
  return { ...made, visitor: browser, codes, stored };
}

/** The same, enrolled with user A's key for the budget Home. */
async function enrolled(settings: Parameters<typeof setup>[2] = {}) {
  const made = await visiting(ALLOWED, settings);
  await paste(made.visitor, "key-home");
  await pick(made.visitor, HOME.syncId);
  await made.visitor.get("/enroll");
  made.logged.length = 0;
  made.dropped.length = 0;
  made.refreshed.length = 0;
  return made;
}

describe("enrolling", () => {
  it("checks the key, then opens the budget picked, then stores", async () => {
    const { visitor, checks, stored, logged, refreshed } = await visiting({
      ...ALLOWED,
      name: "User A",
    });
    const checked = await paste(visitor, "  key-both\n");
    expect([checked.status, checked.location]).toEqual([303, "/enroll"]);
    expect(checks.listed).toEqual(["key-both"]);
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("Pick your budget");
    expect(body).toContain("Vault (encrypted)");
    expect(body).not.toContain("key-both");
    expect(stored()).toBeNull();

    const picked = await pick(visitor, HOME.syncId, "not for this one");
    expect([picked.status, picked.location]).toEqual([303, "/enroll"]);
    expect(checks.opened).toEqual([
      { apiKey: "key-both", syncId: HOME.syncId },
    ]);
    expect(stored()).toEqual({
      syncId: HOME.syncId,
      credential: { apiKey: "key-both" },
      writes: false,
    });
    expect(refreshed).toEqual([ID_A]);
    expect(logged).toEqual([
      {
        level: "info",
        event: "enroll",
        outcome: "ok",
        code: "enrolled",
        principal: ID_A,
        budget: budgetId(HOME.syncId),
      },
    ]);
    const after = (await visitor.get("/enroll")).body;
    expect(after).toContain("You are connected");
    expect(after).not.toContain("Pick your budget");
    expect(after).not.toContain("key-both");
  });

  it("keeps the password of an encrypted budget, once it opened it", async () => {
    const { visitor, stored, codes, checks } = await visiting();
    await paste(visitor, "key-both");
    expect((await pick(visitor, VAULT.syncId)).status).toBe(422);
    expect(checks.opened).toEqual([]);
    expect((await pick(visitor, VAULT.syncId, "wrong")).status).toBe(422);
    expect(stored()).toBeNull();
    await pick(visitor, VAULT.syncId, VAULT_PASSWORD);
    expect(stored()?.credential).toEqual({
      apiKey: "key-both",
      encryptionPassword: VAULT_PASSWORD,
    });
    expect(codes()).toEqual([
      "needs-encryption-password",
      "wrong-encryption-password",
      "enrolled",
    ]);
  });

  it("takes no budget that the key wasn't listed with", async () => {
    const { visitor, checks, codes, stored } = await visiting();
    await paste(visitor, "key-home");
    expect((await pick(visitor, VAULT.syncId, "x")).status).toBe(422);
    expect(codes()).toEqual(["budget-not-there"]);
    expect(checks.opened).toEqual([]);
    expect(stored()).toBeNull();
  });

  it("takes no budget without a key just checked", async () => {
    const { visitor, codes, provider, checks } = await visiting();
    expect((await pick(visitor, HOME.syncId)).status).toBe(409);
    await paste(visitor, "key-home");
    // A key that is refused leaves none, not the one before.
    await paste(visitor, "key-wrong");
    expect((await pick(visitor, HOME.syncId)).status).toBe(409);
    await paste(visitor, "key-home");
    provider.pass(KEY_MS);
    expect((await pick(visitor, HOME.syncId)).status).toBe(409);
    expect(codes()).toEqual([
      "no-key-checked",
      "key-refused",
      "no-key-checked",
      "no-key-checked",
    ]);
    expect(checks.opened).toEqual([]);
  });

  it("tries budgets a few times with one pasted key, no more", async () => {
    const { visitor, checks } = await visiting();
    await paste(visitor, "key-both");
    const statuses: number[] = [];
    for (let n = 0; n <= MAX_TRIES; n++) {
      statuses.push((await pick(visitor, VAULT.syncId, "wrong")).status);
    }
    expect(statuses).toEqual([...Array(MAX_TRIES).fill(422), 409]);
    expect(checks.opened).toHaveLength(MAX_TRIES);
  });

  it.each<[ActualErrorCode, string, number]>([
    ["invalid-connection", "not-an-api-key", 422],
    ["auth-failed", "key-refused", 422],
    ["network-failure", "actual-unreachable", 503],
    ["timeout", "actual-too-slow", 503],
    ["rate-limited", "actual-rate-limited", 503],
    ["worker-failed", "check-failed", 503],
  ])("says what is wrong after %s", async (failure, code, status) => {
    const { visitor, checks, codes } = await visiting();
    checks.failure = new ActualError(failure);
    expect((await paste(visitor, "a key")).status).toBe(status);
    checks.failure = undefined;
    await paste(visitor, "key-home");
    checks.failure = new ActualError(failure);
    expect((await pick(visitor, HOME.syncId)).status).toBe(status);
    expect(codes()).toEqual([code, code]);
  });

  it("says that a key opens nothing", async () => {
    const { visitor, codes } = await visiting();
    expect((await paste(visitor, "key-none")).status).toBe(422);
    expect(codes()).toEqual(["key-opens-nothing"]);
  });

  it("shows a budget's name as text", async () => {
    const { visitor, checks } = await visiting();
    const name = `<script>alert("x")</script>`;
    checks.keys.set("key-odd", [{ ...HOME, name }]);
    await paste(visitor, "key-odd");
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("&#60;script&#62;alert(&#34;x&#34;)");
    expect(body).not.toContain("<script>");
  });
});

describe("who it isn't for", () => {
  const forge = async (visitor: PageBrowser) => [
    (await paste(visitor, "key-home")).status,
    (await pick(visitor, HOME.syncId)).status,
  ];

  it("is someone the rule doesn't allow", async () => {
    const { visitor, browser, signIn, checks, people, logged } = await visiting(
      { groups: ["other"] },
    );
    void browser;
    const home = await visitor.get("/enroll");
    expect(home.status).toBe(403);
    expect(home.body).not.toContain("api_key");
    expect(textOf(home.body)).toContain(
      "You can't enroll here with the account you signed in with. Ask the server admin to let you in, or sign out and sign in with another account.",
    );
    expect(await forge(visitor)).toEqual([403, 403]);
    expect(logged.map(({ code }) => code)).toEqual([
      "not-allowed",
      "not-allowed",
    ]);
    const { browser: admin } = await signIn({ sub: "admin", ...ADMIN });
    const forAdmin = await admin.get("/enroll");
    expect(forAdmin.status).toBe(200);
    expect(forAdmin.body).not.toContain("api_key");
    expect(await forge(admin)).toEqual([403, 403]);
    expect(checks.listed).toEqual([]);
    expect(people.all()).toEqual([]);
  });

  it.each([found(fakePerson("user-a")), { kind: "several" } as const])(
    "is someone the principals file has: %j",
    async (answer) => {
      const { visitor, file, checks, codes } = await visiting();
      file.answers.set("subject-a", answer);
      const { status, body } = await visitor.get("/enroll");
      expect(status).toBe(200);
      expect(body).not.toContain("api_key");
      expect(await forge(visitor)).toEqual([403, 403]);
      expect(codes()).toEqual(["in-the-file", "in-the-file"]);
      expect(checks.listed).toEqual([]);
    },
  );

  it("tells someone in the file where their access is set, and an admin who may enroll how to move it", async () => {
    const { visitor, file, signIn } = await visiting();
    const { browser: admin } = await signIn({ sub: "admin", ...ADMIN });
    const { browser: both } = await signIn({
      sub: "both",
      groups: [...ADMIN.groups, ...ALLOWED.groups],
    });
    for (const identity of ["subject-a", "admin", "both"]) {
      file.answers.set(identity, found(fakePerson(identity)));
    }
    const seenBy = async (browser: PageBrowser) =>
      (await browser.get("/enroll")).body.replace(/\s+/g, " ");
    const everyone =
      "You're already connected. Your key and budget are set in the server's configuration, not on this page, so there's nothing to do here. To change them, ask the server admin.";
    expect(await seenBy(visitor)).toContain(`${everyone}</p>`);
    // Out of the file, this one couldn't enroll, and would have no access.
    expect(await seenBy(admin)).toContain(`${everyone}</p>`);
    expect(await seenBy(both)).toContain(
      `${everyone} To manage your access here instead, ask the server admin to take you out of the server's configuration, then enroll.</p>`,
    );
  });

  it.each<[Found, string]>([
    [{ kind: "several" }, "lists you more than once"],
    [{ kind: "refused", code: "x" }, "lists you, but this server refuses you"],
    [{ kind: "unavailable", code: "x" }, "can't tell right now whether"],
  ])(
    "doesn't call someone connected when the file says %j",
    async (answer, why) => {
      const { visitor, file, people } = await enrolled();
      file.answers.set("subject-a", answer);
      for (const hasRow of [true, false]) {
        if (!hasRow) people.remove(ID_A);
        const { body } = await visitor.get("/enroll");
        expect(textOf(body)).toContain(why);
        expect(textOf(body)).toMatch(/[Aa]sk the server admin/);
        expect(body).toContain('class="note problem"');
        expect(body).not.toContain("already connected");
        expect(body).not.toContain("access twice");
        expect(body).not.toContain("Connect your AI app");
        expect(body.includes("Remove my key")).toBe(hasRow);
      }
    },
  );

  it("is someone an admin disabled, even with a key just checked", async () => {
    const { visitor, people, codes, stored } = await enrolled();
    const before = stored();
    await paste(visitor, "key-both");
    people.disable(ID_A);
    const { body } = await visitor.get("/enroll");
    expect(body).not.toContain("api_key");
    expect(body).toContain(
      "An admin of this server stopped your access. Ask an admin to start it again.",
    );
    expect(await forge(visitor)).toEqual([403, 403]);
    expect(codes()).toEqual(["person-disabled", "person-disabled"]);
    expect(stored()).toEqual(before);
  });

  it("is someone stopped, or signed out, while their form was on its way", async () => {
    for (const stop of ["disable", "sign out"] as const) {
      const { visitor, people, page, checks } = await enrolled();
      const listed = checks.listed.length;
      const token = visitor.formToken();
      const other = pageBrowser(page.answer, "https://mcp.example.com");
      for (const [name, value] of visitor.cookies)
        other.cookies.set(name, value);
      visitor.whileSending = async () => {
        if (stop === "disable") people.disable(ID_A);
        else await other.post("/enroll/sign-out", `form_token=${token}`);
      };
      const { status } = await paste(visitor, "key-both");
      expect(status).toBe(stop === "disable" ? 403 : 303);
      expect(checks.listed).toHaveLength(listed);
    }
  });

  it("is someone disabled, or signed out, while the budget was opening", async () => {
    for (const stop of ["disable", "sign out"] as const) {
      const { visitor, people, checks, stored } = await enrolled();
      const before = stored()?.credential;
      await paste(visitor, "key-both");
      let release = () => {};
      checks.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const answer = pick(visitor, HOME.syncId);
      await new Promise((later) => setTimeout(later, 5));
      if (stop === "disable") people.disable(ID_A);
      else await visitor.post("/enroll/sign-out");
      release();
      expect((await answer).status).toBe(stop === "disable" ? 403 : 303);
      expect(stored()?.credential).toEqual(before);
    }
  });
});

describe("someone enrolled", () => {
  it("gives a budget of theirs a new key, keeping its writes", async () => {
    const { visitor, people, stored, refreshed, dropped, codes } =
      await enrolled();
    people.setWrites(ID_A, HOME.syncId, true);
    expect((await visitor.get("/enroll")).body).toContain("Read and write<");
    expect((await paste(visitor, "key-both")).location).toBe("/enroll/key");
    const { body } = await visitor.get("/enroll/key");
    expect(body).toContain("Budgets this key opens");
    expect(body).toContain(
      "You have it here. This gives it the key you pasted.",
    );
    // A name typed for it changes nothing: it has one, or needs none.
    await pick(visitor, HOME.syncId, "", { name: "Ignored" });
    expect(stored()).toMatchObject({
      credential: { apiKey: "key-both" },
      writes: true,
    });
    expect(people.find(A)?.budgets).toMatchObject([{ name: null }]);
    expect(refreshed).toEqual([ID_A]);
    expect(dropped).toEqual([]);
    expect(codes()).toEqual(["key-changed"]);
  });

  it("leaves, and may come back", async () => {
    const { visitor, people, dropped, codes } = await enrolled();
    const answer = await visitor.post("/enroll/remove");
    expect([answer.status, answer.location]).toEqual([303, "/enroll"]);
    expect(people.find(A)).toBeNull();
    expect(dropped).toEqual([ID_A]);
    expect(codes()).toEqual(["left"]);
    expect((await visitor.get("/enroll")).body).toContain("api_key");
  });

  it("leaves by who they are, though their row's id was changed", async () => {
    const { visitor, people, database } = await enrolled();
    database.run("UPDATE people SET id = 'u-0000000000000000'");
    await visitor.post("/enroll/remove");
    expect(people.all()).toEqual([]);
  });

  it("leaves no key behind that they pasted and didn't use", async () => {
    const { visitor, people, codes } = await enrolled();
    await paste(visitor, "key-both");
    await visitor.post("/enroll/remove");
    expect((await pick(visitor, HOME.syncId)).status).toBe(409);
    expect(codes()).toEqual(["left", "no-key-checked"]);
    expect(people.find(A)).toBeNull();
  });

  it("leaves though disabled, and stays disabled", async () => {
    const { visitor, people } = await enrolled();
    people.disable(ID_A);
    await visitor.post("/enroll/remove");
    expect(people.find(A)).toMatchObject({ disabled: true, budgets: [] });
    const { body } = await visitor.get("/enroll");
    expect(body).not.toContain("Remove my key");
    expect(body).not.toContain("api_key");
  });

  it("leaves though the rule no longer allows them, or the file has them", async () => {
    const { signIn, people, file } = await enrolled();
    const { browser } = await signIn({ groups: [] });
    const { status, body } = await browser.get("/enroll");
    expect(status).toBe(200);
    expect(body).toContain("Remove my key");
    expect(body).not.toContain("api_key");
    file.answers.set("subject-a", found(fakePerson("user-a")));
    const twice = await browser.get("/enroll");
    expect(twice.body).toContain("You have access twice");
    await browser.post("/enroll/remove");
    expect(people.find(A)).toBeNull();
  });

  it("removes nobody else", async () => {
    const { signIn, people } = await enrolled();
    const { browser } = await signIn({ sub: "subject-b", ...ALLOWED });
    await browser.get("/enroll");
    expect((await browser.post("/enroll/remove")).status).toBe(303);
    expect(people.find(A)).not.toBeNull();
  });

  it("is asked for a key again when Actual is at another address", async () => {
    const { visitor, people } = await visiting();
    people.enroll(A, {
      label: "",
      serverUrl: "https://old.example.test",
      syncId: HOME.syncId,
      credential: { apiKey: "old" },
    });
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("an Actual server at a different address");
    expect(body).toContain("api_key");
    await paste(visitor, "key-home");
    await pick(visitor, HOME.syncId);
    expect(people.find(A)?.budgets).toMatchObject([{ serverUrl: SERVER }]);
  });

  it("has the budget picked at the server now in place of theirs at another, writes off", async () => {
    const { visitor, people, codes, refreshed, dropped } = await visiting();
    people.enroll(A, {
      label: "",
      serverUrl: "https://old.example.test",
      syncId: HOME.syncId,
      credential: { apiKey: "old" },
    });
    people.setWrites(ID_A, HOME.syncId, true);
    await paste(visitor, "key-shop");
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("it takes the place of the one you have");
    expect(body).toContain("It takes the place of your budget");
    expect(body).not.toContain("What to call it");
    expect((await pick(visitor, SHOP.syncId)).status).toBe(303);
    expect(people.find(A)?.budgets).toMatchObject([
      { syncId: SHOP.syncId, serverUrl: SERVER, name: null, writes: false },
    ]);
    expect(codes()).toEqual(["budget-replaced"]);
    expect(refreshed).toEqual([ID_A]);
    expect(dropped).toEqual([]);
    const after = (await visitor.get("/enroll")).body;
    expect(after).toContain("You are connected");
    expect(after).not.toContain("a different address");
  });

  it("keeps the name of the budget a new one takes the place of", async () => {
    const { visitor, people, database } = await enrolled();
    await paste(visitor, "key-shop");
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    people.removeBudget(ID_A, SHOP.syncId);
    database.run("UPDATE budgets SET server_url = 'https://old.example.test'");
    await paste(visitor, "key-shop");
    await pick(visitor, SHOP.syncId);
    expect(people.find(A)?.budgets).toMatchObject([
      { syncId: SHOP.syncId, name: "Home", serverUrl: SERVER },
    ]);
  });

  it("with several, says which have a key for another server, and how to get rid of each", async () => {
    const { visitor, people, database } = await enrolled();
    await paste(visitor, "key-shop");
    await pick(visitor, SHOP.syncId, "", {
      name: "Shop",
      first_name: "Home <old>",
    });
    database.run(
      "UPDATE budgets SET server_url = 'https://old.example.test' WHERE sync_id = :syncId",
      { syncId: HOME.syncId },
    );
    const { body } = await visitor.get("/enroll");
    expect(body).toContain(
      "the key of this budget is for the one before: <strong>Home &#60;old&#62;</strong>",
    );
    expect(body).toContain(
      "Give it a key from the server now below, or remove it.",
    );
    expect(body).not.toContain("You are connected");
    // A key for another budget adds it: the one at the old server stays.
    await paste(visitor, "key-both");
    expect((await visitor.get("/enroll")).body).not.toContain(
      "It takes the place of",
    );
    // Removed, it no longer blocks the other.
    await visitor.post("/enroll/remove-budget", { sync_id: HOME.syncId });
    const after = (await visitor.get("/enroll")).body;
    expect(after).toContain("You are connected");
    expect(people.find(A)?.budgets).toMatchObject([{ name: "Shop" }]);
  });
});

describe("several budgets", () => {
  /** User A with Home, and a key for Shop pasted. */
  async function withShopKey() {
    const made = await enrolled();
    await paste(made.visitor, "key-shop");
    return made;
  }
  const namesOf = (made: Awaited<ReturnType<typeof enrolled>>) =>
    made.people.find(A)?.budgets.map(({ name }) => name);

  it("are two once one is added, with a name for each", async () => {
    const { visitor, people, refreshed, dropped, codes, logged } =
      await withShopKey();
    const { body } = await visitor.get("/enroll/key");
    expect(body).toContain("What to call it");
    expect(body).toContain('value="First budget"');
    expect(body).toContain("must say which budget each question is about");
    expect(body).toContain("Naming the one you have stops what your AI app");
    await pick(visitor, SHOP.syncId, "", {
      name: "Shop",
      first_name: "Home",
    });
    expect(people.find(A)?.budgets).toMatchObject([
      { syncId: HOME.syncId, name: "Home" },
      { syncId: SHOP.syncId, name: "Shop", writes: false },
    ]);
    expect(refreshed).toEqual([ID_A]);
    expect(dropped).toEqual([]);
    expect(codes()).toEqual(["budget-added"]);
    // The log has the budget's id, and never a name.
    expect(JSON.stringify(logged)).not.toContain("Shop");
    expect(logged[0]?.budget).toBe(budgetId(SHOP.syncId));
    const after = (await visitor.get("/enroll")).body;
    expect(after).toContain("Your budgets");
    expect(after).toContain(budgetId(SHOP.syncId));
    expect(after).toContain("Remove this budget");
    expect(after).toContain("With one budget left, your AI app names none");
  });

  it.each<[string, { name?: string; first_name?: string }, string]>([
    ["no name", { first_name: "Home" }, "needs-budget-name"],
    ["no name for the first", { name: "Shop" }, "needs-budget-name"],
    [
      "the same name twice",
      { name: "Home", first_name: "HOME" },
      "same-budget-name",
    ],
    [
      "a name of two lines",
      { name: "Shop\nNow", first_name: "Home" },
      "bad-budget-name",
    ],
    [
      "a name too long",
      { name: "x".repeat(51), first_name: "Home" },
      "bad-budget-name",
    ],
    [
      "a name with spaces around",
      { name: " Shop", first_name: "Home" },
      "bad-budget-name",
    ],
    [
      "a name with a hidden character",
      { name: "Sh\u200bop", first_name: "Home" },
      "bad-budget-name",
    ],
  ])("aren't two with %s, and nothing is opened", async (_, names, code) => {
    const { visitor, people, checks, codes } = await withShopKey();
    const opened = checks.opened.length;
    const before = people.find(A);
    expect((await pick(visitor, SHOP.syncId, "", names)).status).toBe(422);
    expect(codes()).toEqual([code]);
    expect(checks.opened).toHaveLength(opened);
    expect(people.find(A)).toEqual(before);
    // The key is still there, to try again.
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    expect(namesOf({ people } as never)).toEqual(["Home", "Shop"]);
  });

  it("need no name for the first once it has one", async () => {
    const made = await withShopKey();
    const { visitor } = made;
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    await paste(visitor, "key-both");
    const { body } = await visitor.get("/enroll/key");
    expect(body).not.toContain("First budget");
    expect(body).toContain("You have it here, as <strong>Home</strong>");
    await pick(visitor, VAULT.syncId, VAULT_PASSWORD, { name: "Vault" });
    expect(namesOf(made)).toEqual(["Home", "Shop", "Vault"]);
  });

  it("are added from one key without pasting it again", async () => {
    const made = await visiting();
    const { visitor, checks } = made;
    await paste(visitor, "key-all");
    await pick(visitor, HOME.syncId);
    // The key opens more, so it is still there, without the budget that
    // has it now.
    expect((await visitor.get("/enroll")).body).toContain(
      "The key you pasted opens another budget",
    );
    const { body } = await visitor.get("/enroll/key");
    expect(body).toContain("Budgets this key opens");
    expect(body.match(/action="\/enroll\/budget"/g)).toHaveLength(2);
    expect(body).not.toContain("Give it this key");
    expect((await pick(visitor, HOME.syncId)).status).toBe(422);
    expect(made.codes().at(-1)).toBe("budget-not-there");
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    await pick(visitor, VAULT.syncId, VAULT_PASSWORD, { name: "Vault" });
    expect(namesOf(made)).toEqual(["Home", "Shop", "Vault"]);
    expect(checks.listed).toEqual(["key-all"]);
    // Each is theirs now: the key is forgotten.
    expect((await visitor.get("/enroll/key")).body).not.toContain(
      "Budgets this key opens",
    );
    expect((await pick(visitor, HOME.syncId)).status).toBe(409);
  });

  it("are renamed, one at a time, with the same rules", async () => {
    const made = await withShopKey();
    const { visitor, people, refreshed, codes } = made;
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    refreshed.length = 0;
    const rename = (syncId: string, name: string) =>
      visitor.post("/enroll/rename", { sync_id: syncId, name });
    expect((await rename(SHOP.syncId, "Business")).status).toBe(303);
    expect(namesOf(made)).toEqual(["Home", "Business"]);
    expect((await rename(SHOP.syncId, "home")).status).toBe(422);
    expect((await rename(SHOP.syncId, "")).status).toBe(422);
    expect((await rename(SHOP.syncId, "a\tb")).status).toBe(422);
    expect((await rename("sync-other", "Other")).status).toBe(409);
    expect(namesOf(made)).toEqual(["Home", "Business"]);
    expect(codes().slice(1)).toEqual([
      "budget-renamed",
      "same-budget-name",
      "bad-budget-name",
      "bad-budget-name",
      "no-such-budget",
    ]);
    expect(refreshed).toEqual([ID_A]);
    expect(people.find(A)?.budgets[1]?.writes).toBe(false);
  });

  it("are removed one at a time, and the last is leaving", async () => {
    const made = await withShopKey();
    const { visitor, people, refreshed, dropped, codes } = made;
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    refreshed.length = 0;
    const remove = (syncId: string) =>
      visitor.post("/enroll/remove-budget", { sync_id: syncId });
    expect((await remove(HOME.syncId)).status).toBe(303);
    expect(people.find(A)?.budgets).toMatchObject([{ name: "Shop" }]);
    expect(refreshed).toEqual([ID_A]);
    expect(dropped).toEqual([]);
    const { body } = await visitor.get("/enroll");
    expect(body).toContain("Your budget<");
    expect(body).not.toContain("Remove this budget");
    expect((await remove(HOME.syncId)).status).toBe(409);
    expect((await remove(SHOP.syncId)).status).toBe(303);
    expect(people.find(A)).toBeNull();
    expect(dropped).toEqual([ID_A]);
    expect(refreshed).toEqual([ID_A]);
    expect(codes().slice(1)).toEqual([
      "budget-removed",
      "no-such-budget",
      "left",
    ]);
  });

  it("are each person's own: another's can't be changed", async () => {
    const made = await withShopKey();
    const { signIn, people } = made;
    await pick(made.visitor, SHOP.syncId, "", {
      name: "Shop",
      first_name: "Home",
    });
    const { browser } = await signIn({ sub: "subject-b", ...ALLOWED });
    await browser.get("/enroll");
    await paste(browser, "key-home");
    await pick(browser, HOME.syncId);
    const before = people.find(A);
    const renamed = await browser.post("/enroll/rename", {
      sync_id: SHOP.syncId,
      name: "Mine",
    });
    const removed = await browser.post("/enroll/remove-budget", {
      sync_id: SHOP.syncId,
    });
    expect([renamed.status, removed.status]).toEqual([409, 409]);
    expect(people.find(A)).toEqual(before);
    // B's page has B's budget alone.
    const { body } = await browser.get("/enroll");
    expect(body).not.toContain("Shop");
  });

  it("show their names as text", async () => {
    const made = await withShopKey();
    const name = `<b>"x"</b> & 'y'`;
    await pick(made.visitor, SHOP.syncId, "", { name, first_name: "Home" });
    const { body } = await made.visitor.get("/enroll");
    expect(body).toContain(
      "&#60;b&#62;&#34;x&#34;&#60;/b&#62; &#38; &#39;y&#39;",
    );
    expect(body).not.toContain("<b>");
  });

  it("can't be renamed by someone disabled, who may still remove them", async () => {
    const made = await withShopKey();
    const { visitor, people } = made;
    await pick(visitor, SHOP.syncId, "", { name: "Shop", first_name: "Home" });
    people.disable(ID_A);
    const renamed = await visitor.post("/enroll/rename", {
      sync_id: SHOP.syncId,
      name: "Other",
    });
    expect(renamed.status).toBe(403);
    await visitor.post("/enroll/remove-budget", { sync_id: SHOP.syncId });
    expect(people.find(A)?.budgets).toMatchObject([{ name: "Home" }]);
  });
});

describe("the steps", () => {
  const now = (body: string) =>
    /<li[^>]* aria-current="step">([^<]*)</.exec(body)?.[1] ?? null;

  it("follow someone who enrolls", async () => {
    const { visitor, browser, signIn } = await visiting();
    const at = async () => now((await visitor.get("/enroll")).body);
    expect(now((await browser().get("/enroll")).body)).toBeNull();
    expect(await at()).toBe("API key");
    await paste(visitor, "key-home");
    expect(await at()).toBe("Budget");
    await pick(visitor, HOME.syncId);
    expect(await at()).toBeNull();
    // Back another day, they are shown what they have.
    const { browser: back } = await signIn(ALLOWED);
    const { body } = await back.get("/enroll");
    expect(now(body)).toBeNull();
    expect(body).toContain("<h1>Your budget</h1>");
  });

  it("aren't there for someone who can't enroll", async () => {
    const { visitor, people, file } = await enrolled();
    const at = async () => now((await visitor.get("/enroll")).body);
    people.disable(ID_A);
    expect(await at()).toBeNull();
    people.remove(ID_A);
    file.answers.set("subject-a", found(fakePerson("user-a")));
    expect(await at()).toBeNull();
  });
});

describe("the menu", () => {
  /** Its links' texts, and which one is of the page shown. */
  const menuOf = (body: string) => {
    const [nav = ""] = /<nav[\s\S]*?<\/nav>/.exec(body) ?? [];
    return {
      items: [...nav.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map(
        ([, text]) => text,
      ),
      now: /aria-current="page">([^<]*)</.exec(nav)?.[1],
    };
  };
  const ALL = ["Budgets", "Add a budget", "Connect an app"];

  it("has the pages there are for them, and marks the one shown", async () => {
    const { visitor, people, browser } = await visiting();
    const at = async (path: string) => menuOf((await visitor.get(path)).body);
    expect((await browser().get("/enroll")).body).not.toContain("<nav");
    expect(await at("/enroll")).toEqual({ items: ["Budgets"], now: "Budgets" });
    await paste(visitor, "key-home");
    await pick(visitor, HOME.syncId);
    expect(await at("/enroll")).toEqual({ items: ALL, now: "Budgets" });
    expect(await at("/enroll/key")).toEqual({ items: ALL, now: ALL[1] });
    expect(await at("/enroll/connect")).toEqual({ items: ALL, now: ALL[2] });
    people.disable(ID_A);
    expect(await at("/enroll")).toEqual({ items: ["Budgets"], now: "Budgets" });
  });

  it("has the users for an admin alone", async () => {
    const admin = await visiting(ADMIN);
    const { body } = await admin.visitor.get("/enroll/admin");
    expect(menuOf(body).items).toContain("Users");
    expect(menuOf(body).now).toBe("Users");
  });

  it("sends whoever a page isn't for to the first one", async () => {
    const { visitor, people, browser } = await enrolled();
    for (const path of ["/enroll/key", "/enroll/connect"]) {
      expect((await browser().get(path)).location).toBe("/enroll");
    }
    people.disable(ID_A);
    for (const path of ["/enroll/key", "/enroll/connect"]) {
      expect((await visitor.get(path)).location).toBe("/enroll");
    }
  });
});

describe("the connection details", () => {
  const details = [
    {
      client: null,
      details: [
        { label: "Client ID", value: "an-id", secret: false, note: false },
        {
          label: "Client secret",
          value: "a <secret>",
          secret: true,
          note: false,
        },
      ],
    },
  ];

  it("are for whoever is enrolled, or in the file, and nobody else", async () => {
    const { visitor, people, file } = await enrolled({ details });
    const shown = async () =>
      (await visitor.get("/enroll/connect")).body.includes("an-id");
    const { body } = await visitor.get("/enroll/connect");
    expect(body).toContain("https://mcp.example.com/mcp");
    expect(body).toContain(
      "<details><summary>Show</summary><code>a &#60;secret&#62;</code></details>",
    );
    // In both lists they are refused everywhere.
    file.answers.set("subject-a", found(fakePerson("user-a")));
    expect(await shown()).toBe(false);
    file.answers.delete("subject-a");
    expect(await shown()).toBe(true);
    people.disable(ID_A);
    expect(await shown()).toBe(false);
    people.remove(ID_A);
    expect(await shown()).toBe(false);
    file.answers.set("subject-a", found(fakePerson("user-a")));
    expect(await shown()).toBe(true);
  });
  it("are a box per client when the file names them", async () => {
    const box = (client: string, value: string) => ({
      client,
      details: [{ label: "Client ID", value, secret: false, note: false }],
    });
    const { visitor } = await enrolled({
      details: [box("Claude", "id-1"), box("ChatGPT", "id-2")],
    });
    const { body } = await visitor.get("/enroll/connect");
    const names = [
      ...body.matchAll(/class="client"[^>]*>\s*<h2 id="[^"]*">([^<]*)<\/h2>/g),
    ].map(([, n]) => n);
    expect(names).toEqual(["Claude", "ChatGPT"]);
    expect(body.indexOf("https://mcp.example.com/mcp")).toBeLessThan(
      body.indexOf(`class="client"`),
    );
  });
});

describe("a limit's refusal", () => {
  it("leaves them the key they had pasted", async () => {
    const { visitor, codes } = await visiting();
    for (let n = 0; n < 5; n++) await paste(visitor, "key-home");
    expect((await paste(visitor, "key-both")).status).toBe(429);
    expect((await pick(visitor, HOME.syncId)).status).toBe(303);
    expect(codes()).toEqual(["too-many-keys", "enrolled"]);
  });

  it("isn't counted as a try of a budget", async () => {
    const { visitor, checks } = await visiting();
    await paste(visitor, "key-both");
    let release = () => {};
    checks.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = pick(visitor, VAULT.syncId, "wrong");
    for (let n = 0; n < MAX_TRIES; n++) {
      expect((await pick(visitor, HOME.syncId)).status).toBe(429);
    }
    release();
    expect((await first).status).toBe(422);
    expect((await pick(visitor, HOME.syncId)).status).toBe(303);
  });
});

describe("the limits", () => {
  it("are five keys in ten minutes for each person", async () => {
    const { visitor, signIn, provider, codes, checks } = await visiting();
    for (let n = 0; n < 5; n++) await paste(visitor, "key-wrong");
    expect((await paste(visitor, "key-home")).status).toBe(429);
    // Another session doesn't help; another person is another.
    const { browser: again } = await signIn(ALLOWED);
    await again.get("/enroll");
    expect((await paste(again, "key-home")).status).toBe(429);
    const { browser: other } = await signIn({ sub: "subject-b", ...ALLOWED });
    await other.get("/enroll");
    expect((await paste(other, "key-home")).status).toBe(303);
    expect(codes().filter((code) => code === "too-many-keys")).toHaveLength(2);
    expect(checks.listed).toHaveLength(6);
    provider.pass(10 * 60_000);
    expect((await paste(visitor, "key-home")).status).toBe(303);
  });

  it("are one check at a time for a person, and four for everyone", async () => {
    const { visitor, signIn, checks, codes } = await visiting();
    const others = await Promise.all(
      ["b", "c", "d", "e"].map(async (sub) => {
        const { browser } = await signIn({ sub, ...ALLOWED });
        await browser.get("/enroll");
        return browser;
      }),
    );
    let release = () => {};
    checks.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = paste(visitor, "key-home");
    expect((await paste(visitor, "key-home")).status).toBe(429);
    const [b, c, d, e] = others.map(
      (browser) => () => paste(browser, "key-home"),
    );
    const running = [b?.(), c?.(), d?.()];
    await new Promise((later) => setTimeout(later, 5));
    expect((await e?.())?.status).toBe(503);
    release();
    const statuses = await Promise.all([first, ...running]);
    expect(statuses.map((answer) => answer?.status)).toEqual([
      303, 303, 303, 303,
    ]);
    expect(codes().filter((code) => code !== "signed-in")).toEqual([
      "check-under-way",
      "too-many-checks",
    ]);
    expect((await e?.())?.status).toBe(303);
  });
});
