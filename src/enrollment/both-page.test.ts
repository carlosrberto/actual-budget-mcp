// The whole page where people sign in with a passkey or at a provider: one
// account however they come, linking and unlinking, and what each refuses.

import type { JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { identityKey } from "../connections/holder.js";
import { connectionFor } from "../connections/storage.js";
import { fakePerson, found } from "../testing/fake-people.js";
import {
  DISCOVERY_URL,
  ISSUER,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import { ADMIN, ALLOWED, SERVER } from "../testing/page.js";
import type { PageBrowser } from "../testing/page-browser.js";
import {
  answerWith,
  codesIn,
  hiddenIn,
  passkeysPageTests,
} from "../testing/passkeys-page.js";
import { personId } from "./people.js";

const setupWith = passkeysPageTests();
let key: SigningKey;
beforeAll(async () => {
  key = await signingKey("one");
});

const MINUTE_MS = 60_000;
const SERVICE = "/enroll/sign-in/service";
const HOW = "/enroll/how-you-sign-in";
const LINK = `${HOW}/link`;
const KIM = { sub: "kim", email: "kim@example.com", name: "Kim Duarte" };
const whoOf = (sub: string) => ({
  issuer: ISSUER,
  claim: "sub",
  identity: sub,
});
const KIM_ID = personId(whoOf("kim"));
const BUDGET = {
  label: "x",
  serverUrl: SERVER,
  syncId: "sync-home",
  credential: { apiKey: "actual_invented" },
};

function setup() {
  const t = setupWith(key);
  const signInThere = async (claims: JWTPayload, using = t.browser()) => {
    const { answer, sent } = await t.goToProvider(using, SERVICE, claims);
    const home = await using.get("/enroll");
    return { browser: using, answer, sent, home };
  };
  const connect = (id: string, person: string, sub: string) => {
    t.connections.begin(
      connectionFor({
        id,
        person: {
          id: person,
          identity: identityKey({ issuer: ISSUER, claim: "sub", value: sub }),
        },
        app: {
          id: "https://app.example.com/client.json",
          name: "An app",
          returnAddresses: [],
          secretHash: null,
        },
        returnAddress: "https://app.example.com/callback",
        resource: "https://mcp.example.com/mcp",
        at: t.now(),
      }),
    );
    t.connections.addToken(`token of ${id}`, id, null);
  };
  /** Goes to link an account, up to the page that asks. */
  const toLink = async (using: PageBrowser, claims: JWTPayload) =>
    (await t.goToProvider(using, `${HOW}/service`, claims)).answer;
  /** All of it. */
  const link = async (using: PageBrowser, claims: JWTPayload) => {
    await toLink(using, claims);
    return using.post(LINK, hiddenIn(await using.get(LINK), LINK));
  };
  /** As from the page, with a device of theirs. */
  const addPasskey = async (using: PageBrowser, device = t.device()) => {
    const shown = await using.get(`${HOW}/add`);
    const answer = await answerWith(using, shown, device);
    const how = await using.get(HOW);
    return { device, answer, how };
  };
  return { ...t, signInThere, connect, toLink, link, addPasskey };
}

const kim = (more: JWTPayload = {}) => ({ ...KIM, ...ALLOWED, ...more });

describe("signing in at the provider", () => {
  it("gives whoever the rule allows an account that is who they are there", async () => {
    const t = setup();
    const { answer, home } = await t.signInThere(kim());
    expect(answer.location).toBe("/enroll");
    expect(home.body).toContain("Signed in as <strong>Kim Duarte</strong>");
    expect(t.accounts.all()).toMatchObject([
      { personId: KIM_ID, name: "Kim Duarte", isAdmin: false },
    ]);
    // Again, it is the same one.
    await t.signInThere(kim({ name: "Kim D" }));
    expect(t.accounts.all()).toMatchObject([
      { personId: KIM_ID, name: "Kim D" },
    ]);
  });

  it("is on the sign-in page beside the passkey, for an app's request too", async () => {
    const t = setup();
    const shown = await t.browser().get("/enroll/sign-in?request=a-request");
    expect(shown.body).toContain("Sign in with a passkey");
    expect(shown.body).toContain(
      `href="${SERVICE}?request=a-request">Sign in another way`,
    );
    expect(shown.body).not.toContain("New here?");
    const { answer } = await t.goToProvider(
      t.browser(),
      `${SERVICE}?request=a-request`,
      kim(),
    );
    expect(answer.location).toBe("/enroll/connect-app?request=a-request");
  });

  it("keeps nothing of someone the rule doesn't allow", async () => {
    const t = setup();
    const { home, browser } = await t.signInThere(KIM);
    expect(home.status).toBe(403);
    expect(t.accounts.all()).toEqual([]);
    const how = await browser.get(HOW);
    expect(how.body).toContain("You have no account on this server");
    expect(how.body).toContain("Ask the server admin to let you in.");
    expect((await browser.get(`${HOW}/add`)).location).toBe(HOW);
    expect((await browser.get(`${HOW}/service`)).location).toBe(HOW);
  });

  it("gives someone in the principals file what the file says, and no account", async () => {
    const t = setup();
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const { home, browser } = await t.signInThere(kim());
    expect(home.body).toContain("<h1>Your budget is connected</h1>");
    expect(home.body).toContain("To change it, ask the server admin.");
    expect(t.accounts.all()).toEqual([]);
    const how = await browser.get(HOW);
    expect(how.body).toContain("set in the server&#39;s configuration file");
    // An admin isn't told to ask themselves.
    const admin = await t.signInThere(kim(ADMIN));
    expect(admin.home.body).not.toContain("ask the server admin");
    expect((await admin.browser.get(HOW)).body).not.toContain(
      "ask the server admin",
    );
  });

  it("ends the session of someone without an account once there is one", async () => {
    const t = setup();
    const { browser } = await t.signInThere(KIM);
    await t.signInThere(kim());
    expect((await browser.get(HOW)).location).toBe("/enroll");
  });

  it("refuses someone an admin stopped, by either way", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    t.people.stop(whoOf("kim"), "Kim");
    const there = await t.signInThere(kim());
    expect(there.answer.status).toBe(403);
    expect(there.answer.body).toContain("Your access was stopped");
    expect((await t.signIn(device)).answer.status).toBe(403);
    expect((await browser.get(HOW)).location).toBe("/enroll");
  });

  it("refuses a link whose row was changed by hand", async () => {
    const t = setup();
    await t.signInThere(kim());
    t.database.run("UPDATE provider_links SET label = 'x'");
    const { answer } = await t.signInThere(kim());
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("is damaged");
  });
});

describe("the provider's rule", () => {
  it("holds for the passkey and the apps of whoever it let in", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    t.people.enroll(whoOf("kim"), BUDGET);
    t.connect("app", KIM_ID, "kim");
    // Out of the group, and not seen at the provider since: all goes on.
    await t.signIn(device);
    expect(t.connections.listOf(KIM_ID)).toHaveLength(1);
    // Their next answer from there says so.
    await t.signInThere(KIM);
    expect(t.connections.listOf(KIM_ID)).toEqual([]);
    expect(t.codesLogged()).toContain("apps-ended-not-allowed");
    const again = await t.signIn(device);
    const home = await again.browser.get("/enroll");
    expect(home.body).not.toContain(">Add a budget</a>");
    // And back in the group, they are as before.
    await t.signInThere(kim());
    expect((await again.browser.get("/enroll")).body).toContain(
      ">Add a budget</a>",
    );
  });

  it("ends no app because what it said is missing, but allows nothing new", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    t.people.enroll(whoOf("kim"), BUDGET);
    t.connect("app", KIM_ID, "kim");
    t.database.run("UPDATE admissions SET heard_at = 1");
    const again = await t.signIn(device);
    expect(t.connections.listOf(KIM_ID)).toHaveLength(1);
    expect((await again.browser.get("/enroll")).body).not.toContain(
      ">Add a budget</a>",
    );
  });

  it("says nothing of someone who was invited and linked theirs", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.link(alex.browser, KIM);
    const { home } = await t.signInThere(KIM);
    expect(home.status).toBe(200);
    expect(home.body).toContain("Signed in as <strong>Alex</strong>");
    expect(home.body).toContain("It takes a key from Actual");
  });
});

describe("an admin by their group", () => {
  it("is one in a session that began at the provider, and not with a passkey", async () => {
    const t = setup();
    const { browser } = await t.signInThere(
      kim({ groups: ["budgets", "admins"] }),
    );
    expect((await browser.get("/enroll/admin")).status).toBe(200);
    const { device } = await t.addPasskey(browser);
    const again = await t.signIn(device);
    expect((await again.browser.get("/enroll/admin")).status).toBe(403);
    const { body } = await browser.get("/enroll/admin");
    expect(body).toContain("By their group at the sign-in service");
    expect(body).toContain("Passkey and sign-in service");
    expect(body).toContain("<h2>In the principals file</h2>");
    expect(body).toContain("Disable them here too.");
  });

  it("is none once unlinked, in that very session, and their invitations end", async () => {
    const t = setup();
    const { browser } = await t.signInThere(
      kim({ groups: ["budgets", "admins"] }),
    );
    await t.addPasskey(browser);
    const invited = t.links.make({
      kind: "invitation",
      name: "Sam",
      madeBy: KIM_ID,
    });
    await browser.post(`${HOW}/unlink`);
    expect((await browser.get("/enroll/admin")).status).toBe(403);
    expect(t.links.open(invited.secret)).toBeNull();
  });

  it("is none in an older session, once a newer answer says so", async () => {
    const t = setup();
    const { browser } = await t.signInThere(
      kim({ groups: ["budgets", "admins"] }),
    );
    expect((await browser.get("/enroll/admin")).status).toBe(200);
    await t.signInThere(kim());
    expect((await browser.get("/enroll/admin")).status).toBe(403);
  });

  it("loses the invitations they made when the group no longer says so", async () => {
    const t = setup();
    await t.signInThere(kim({ groups: ["budgets", "admins"] }));
    const { secret } = t.links.make({
      kind: "invitation",
      name: "Sam",
      madeBy: KIM_ID,
    });
    await t.signInThere(kim());
    expect(t.links.open(secret)).toBeNull();
  });

  it("can be made one here too, and then is one with their passkey", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(
      kim({ groups: ["budgets", "admins"] }),
    );
    const { device } = await t.addPasskey(browser);
    const role = "/enroll/admin/role";
    const list = await alex.browser.get("/enroll/admin");
    expect(list.body).toContain(`${role}?id=${KIM_ID}">Make admin`);
    const asks = await alex.browser.get(`${role}?id=${KIM_ID}`);
    expect(asks.body).toContain(
      "Kim Duarte is an admin by their group at the sign-in service. This makes them an admin here too, whichever way they sign in.",
    );
    // It asks for the proof again, like any role.
    t.wait(5 * MINUTE_MS);
    const first = await alex.browser.post(role, hiddenIn(asks, role));
    expect(first.location).toContain("/enroll/confirm?to=role");
    expect(t.accounts.byId(KIM_ID)?.isAdmin).toBe(false);
    await answerWith(
      alex.browser,
      await alex.browser.get(first.location ?? ""),
      alex.device,
    );
    const again = await alex.browser.get(`${role}?id=${KIM_ID}`);
    await alex.browser.post(role, hiddenIn(again, role));
    const made = await alex.browser.get("/enroll/admin");
    expect(made.body).not.toContain("By their group");
    expect(made.body).toContain(`${role}?id=${KIM_ID}">Remove as admin`);
    const byPasskey = await t.signIn(device);
    expect((await byPasskey.browser.get("/enroll/admin")).status).toBe(200);

    // Taken off, only the group makes them one, as the page says first.
    const off = await alex.browser.get(`${role}?id=${KIM_ID}`);
    expect(off.body).toContain("still makes them an admin");
    await alex.browser.post(role, hiddenIn(off, role));
    expect((await byPasskey.browser.get("/enroll/admin")).status).toBe(403);
    expect((await browser.get("/enroll/admin")).status).toBe(200);
  });

  it("doesn't count as the admin who has to stay", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(
      kim({ groups: ["budgets", "admins"] }),
    );
    const answer = await browser.post("/enroll/admin/role", {
      id: alex.id,
      role: "user",
    });
    expect(answer.status).toBe(409);
    expect(t.accounts.byId(alex.id)?.isAdmin).toBe(true);
  });
});

describe("a passkey added to a provider's account", () => {
  it("opens the same account, with codes, budgets and apps as they were", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    t.people.enroll(whoOf("kim"), BUDGET);
    t.connect("app", KIM_ID, "kim");
    const before = t.people.byId(KIM_ID);
    const none = await browser.get(HOW);
    expect(none.body).toContain("You have none yet.");
    expect(none.body).toContain("Linked to <strong>kim@example.com</strong>.");
    expect(none.body).toContain("You can unlink it once you have a passkey.");
    expect(none.body).not.toContain("Recovery codes");
    const { device, answer, how } = await t.addPasskey(browser);
    expect(codesIn(answer)).toHaveLength(8);
    expect(how.body).toContain("You have 8 of 8 codes left.");
    const again = await t.signIn(device);
    expect((await again.browser.get(HOW)).body).toContain("Kim Duarte");
    expect(t.accounts.all()).toHaveLength(1);
    expect(t.people.byId(KIM_ID)).toMatchObject({
      budgets: before?.budgets ?? [],
    });
    expect(t.connections.listOf(KIM_ID)).toHaveLength(1);
    // A second one comes with no new codes.
    const second = await t.addPasskey(browser);
    expect(second.answer.location).toBe(HOW);
  });

  it("stays when the provider's account is unlinked, and is then the last way in", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    t.people.enroll(whoOf("kim"), BUDGET);
    t.connect("app", KIM_ID, "kim");
    const refused = await browser.post(`${HOW}/unlink`);
    expect(refused.status).toBe(409);
    expect(refused.body).toContain("Add a passkey first.");
    const { device } = await t.addPasskey(browser);
    const other = await t.signInThere(kim());
    expect((await browser.post(`${HOW}/unlink`)).location).toBe(HOW);
    expect((await other.browser.get(HOW)).location).toBe("/enroll");
    expect(t.people.byId(KIM_ID)?.budgets).toHaveLength(1);
    expect(t.connections.listOf(KIM_ID)).toHaveLength(1);

    const { answer } = await t.signInThere(kim());
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(
      "Sign in with your passkey, then link it again in How you sign in.",
    );
    expect(t.accounts.all()).toHaveLength(1);
    const [passkey] = t.accounts.passkeysOf(KIM_ID);
    const last = await browser.post(`${HOW}/remove`, { id: passkey?.id ?? "" });
    expect(last.status).toBe(409);

    // And linked again, to who they always were.
    const again = await t.signIn(device);
    expect((await t.link(again.browser, kim())).location).toContain(
      "made=link",
    );
    expect((await t.signInThere(kim())).home.body).toContain("Kim Duarte");
    expect(t.accounts.all()).toHaveLength(1);
  });
});

describe("linking a provider's account", () => {
  it("asks first, naming both, then opens the same account either way", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.people.enroll(alex.account, BUDGET);
    const before = await alex.browser.get(HOW);
    expect(before.body).toContain("Link my account");
    const answer = await t.toLink(alex.browser, kim());
    expect(answer.location).toBe(LINK);
    const asks = await alex.browser.get(LINK);
    expect(asks.body).toContain("<strong>Alex</strong>");
    expect(asks.body).toContain("<strong>kim@example.com</strong>");
    // Nothing is linked until they say so.
    expect(t.providerLinks.all()).toEqual([]);
    const linked = await alex.browser.post(LINK, hiddenIn(asks, LINK));
    const shown = await alex.browser.get(linked.location ?? "");
    expect(shown.body).toContain("Your accounts are linked.");
    expect(shown.body).toContain("You can sign in with it too.");
    expect(t.codesLogged()).toContain("account-linked");
    const { home } = await t.signInThere(kim());
    expect(home.body).toContain("Signed in as <strong>Alex</strong>");
    expect(home.body).toContain("You are connected");
    expect(t.accounts.all()).toHaveLength(1);
  });

  it("takes the place of an account with nothing in it, and signs it out", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const alex = await t.firstAdmin();
    await t.link(alex.browser, kim());
    expect((await browser.get(HOW)).location).toBe("/enroll");
    expect(t.accounts.byId(KIM_ID)).toBeNull();
    expect(t.dropped).toContain(KIM_ID);
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: alex.id,
    });
  });

  it.each([
    [
      "budgets",
      (t: ReturnType<typeof setup>) => {
        t.people.enroll(whoOf("kim"), BUDGET);
      },
      "already has budgets on this server",
    ],
    [
      "apps",
      (t: ReturnType<typeof setup>) => t.connect("app", KIM_ID, "kim"),
      "already has connected apps on this server",
    ],
    [
      "an admin's mark",
      (t: ReturnType<typeof setup>) => t.accounts.setAdmin(KIM_ID, true),
      "with a passkey or as an admin",
    ],
  ])("never joins one that has %s", async (_what, give, says) => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.signInThere(kim());
    give(t);
    const answer = await t.toLink(alex.browser, kim());
    expect(answer.status).toBe(409);
    expect(answer.body).toContain("These accounts can&#39;t be linked");
    expect(answer.body).toContain("<strong>kim@example.com</strong>");
    expect(answer.body).toContain(says);
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: KIM_ID,
    });
  });

  it("asks it all again when they say yes", async () => {
    const t = setup();
    await t.signInThere(kim());
    const alex = await t.firstAdmin();
    await t.toLink(alex.browser, kim());
    const form = hiddenIn(await alex.browser.get(LINK), LINK);
    t.people.enroll(whoOf("kim"), BUDGET);
    const answer = await alex.browser.post(LINK, form);
    expect(answer.status).toBe(409);
    expect(t.accounts.byId(KIM_ID)).not.toBeNull();
    expect(t.people.byId(KIM_ID)?.budgets).toHaveLength(1);
  });

  it("is refused, and never moved, when it is another person's", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    await t.link(alex.browser, kim());
    const answer = await t.toLink(sam.browser, kim());
    expect(answer.status).toBe(409);
    expect(answer.body).toContain("already linked to someone else here");
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: alex.id,
    });
  });

  it("is refused for one in the principals file, or that an admin stopped", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    expect((await t.toLink(alex.browser, kim())).body).toContain(
      "set in the server&#39;s configuration",
    );
    t.file.answers.clear();
    await t.signInThere(kim());
    t.people.stop(whoOf("kim"), "Kim");
    expect((await t.toLink(alex.browser, kim())).body).toContain(
      "An admin stopped that account&#39;s access",
    );
    expect(t.providerLinks.of(alex.id, whoOf("x"))).toBeNull();
  });

  it("is refused at sign-in once the file has it too", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.link(alex.browser, kim());
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const { answer } = await t.signInThere(kim());
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("This account is set up twice");
  });

  it("is for the account that was shown, for ten minutes", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.toLink(alex.browser, kim());
    const form = hiddenIn(await alex.browser.get(LINK), LINK);
    await t.toLink(alex.browser, { ...kim(), sub: "other" });
    expect((await alex.browser.post(LINK, form)).status).toBe(403);
    t.wait(10 * MINUTE_MS);
    expect((await alex.browser.get(LINK)).location).toBe(HOW);
    expect(t.providerLinks.all()).toEqual([]);
  });

  it("asks for their passkey first, and again if they took long to say yes", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    t.wait(5 * MINUTE_MS);
    const first = await alex.browser.get(`${HOW}/service`);
    expect(first.location).toBe("/enroll/confirm?to=passkeys");
    await answerWith(
      alex.browser,
      await alex.browser.get(first.location ?? ""),
      alex.device,
    );
    await t.toLink(alex.browser, kim());
    t.wait(5 * MINUTE_MS);
    const form = hiddenIn(await alex.browser.get(LINK), LINK);
    const asked = await alex.browser.post(LINK, form);
    expect(asked.location).toBe("/enroll/confirm?to=link");
    const confirmed = await answerWith(
      alex.browser,
      await alex.browser.get(asked.location ?? ""),
      alex.device,
    );
    expect(confirmed.location).toBe(LINK);
    const again = hiddenIn(await alex.browser.get(LINK), LINK);
    expect((await alex.browser.post(LINK, again)).location).toContain(HOW);
    expect(t.providerLinks.all()).toHaveLength(1);
  });
});

describe("an account of the provider's", () => {
  it("links to no other identity there, so a colleague's can't bring it back", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    await browser.post(`${HOW}/unlink`);
    await t.signIn(device, browser);
    const answer = await t.toLink(browser, kim({ sub: "colleague" }));
    expect(answer.status).toBe(409);
    expect(answer.body).toContain("only that same account");
    expect(t.providerLinks.all()).toEqual([]);
    // Their own is good.
    await t.link(browser, kim());
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: KIM_ID,
    });
  });

  /** Whose account came by a provider set before, with a passkey by a reset. */
  const ofBefore = async (isAllowed: boolean | null) => {
    const t = setup();
    const old = t.accounts.addOf(
      { issuer: "https://old.example.test", claim: "sub", identity: "kim" },
      "Kim",
    );
    if (isAllowed !== null) t.providerLinks.setAllowed(old.personId, isAllowed);
    const { secret } = t.links.make({
      kind: "reset",
      personId: old.personId,
      madeBy: old.personId,
    });
    const using = t.browser();
    await answerWith(using, await t.openLink(secret, using), t.device());
    await using.get("/enroll");
    return { t, old, using };
  };

  it("links to another identity if it is of a provider set before", async () => {
    const { t, old, using } = await ofBefore(true);
    await t.link(using, kim());
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: old.personId,
    });
  });

  it.each([
    ["said no", false],
    ["said nothing that can be read", null],
  ])("links to none when that one last %s", async (_what, isAllowed) => {
    const { t, using } = await ofBefore(isAllowed);
    const answer = await t.toLink(using, kim());
    expect(answer.status).toBe(409);
    expect(answer.body).toContain("this account is no longer allowed");
    expect(t.providerLinks.all()).toEqual([]);
  });
});

describe("linking, as confirming,", () => {
  it.each([
    ["says nothing of when", undefined, "didn&#39;t say when you signed in"],
    ["was too long ago", 5 * 60, "without asking you to sign in"],
  ])("is refused when the answer %s", async (_what, ago, says) => {
    const t = setup();
    const alex = await t.firstAdmin();
    const auth_time =
      ago === undefined ? undefined : t.now().getTime() / 1000 - ago;
    const { sent, answer } = await t.goToProvider(
      alex.browser,
      `${HOW}/service`,
      kim({ auth_time }),
    );
    const asked = new URL(sent.location ?? "").searchParams;
    expect(asked.get("max_age")).toBe("300");
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(says);
    expect((await alex.browser.get(LINK)).location).toBe(HOW);
  });
});

describe("an answer from the provider", () => {
  it("meant for linking signs nobody in, in any other browser or session", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sam = await t.invited(alex.id);
    const sent = await alex.browser.get(`${HOW}/service`);
    const cookie = alex.browser.cookies.get("__Host-abm-sign-in") ?? "";
    const back = t.approve(sent.location ?? "", kim());
    // Another browser hasn't the cookie.
    const other = t.browser();
    const lost = await other.get(`/enroll/callback?${back}`);
    expect(lost.status).toBe(403);
    // With it, it is for a session that this one isn't.
    for (const using of [other, sam.browser]) {
      const mine = t.approve(sent.location ?? "", kim());
      using.cookies.set("__Host-abm-sign-in", cookie);
      const answer = await using.get(`/enroll/callback?${mine}`);
      expect(answer.status).toBe(403);
      expect(answer.body).not.toContain("Kim");
    }
    expect((await other.get(HOW)).location).toBe("/enroll");
    expect(t.providerLinks.all()).toEqual([]);
    expect(t.accounts.all()).toHaveLength(2);
  });

  it("meant for signing in links nothing, but signs in whoever it is of", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.signInThere(kim(), alex.browser);
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: KIM_ID,
    });
    expect((await alex.browser.get(HOW)).body).toContain("Kim Duarte");
    expect((await alex.browser.get(LINK)).location).toBe(HOW);
  });

  it("is used once", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { back } = await t.goToProvider(
      alex.browser,
      `${HOW}/service`,
      kim(),
    );
    expect((await alex.browser.get(`/enroll/callback?${back}`)).status).toBe(
      403,
    );
  });
});

describe("showing that it's them, at the provider", () => {
  const CONFIRM = "/enroll/confirm/service?to=add";

  /** Signed in at the provider, which may have asked them nothing. */
  async function silently() {
    const t = setup();
    const signedIn = await t.signInThere(kim({ auth_time: undefined }));
    return { t, ...signedIn };
  }

  it("is asked though they just came back, unless it says they signed in", async () => {
    const { t, browser } = await silently();
    const first = await browser.get(`${HOW}/add`);
    expect(first.location).toBe("/enroll/confirm?to=add");
    const shown = await browser.get(first.location ?? "");
    expect(shown.body).toContain("Sign in again to go on.");
    expect(shown.body).not.toContain("data-passkey");
    expect(shown.body).toContain(`href="${HOW}">Cancel`);
    const { sent, answer } = await t.goToProvider(browser, CONFIRM, kim());
    const asked = new URL(sent.location ?? "").searchParams;
    expect(asked.get("prompt")).toBe("login");
    expect(asked.get("max_age")).toBe("300");
    expect(answer.location).toBe(`${HOW}/add`);
    expect((await browser.get(`${HOW}/add`)).status).toBe(200);
  });

  it.each([
    ["says nothing of when", undefined, "didn&#39;t say when you signed in"],
    ["was too long ago", 5 * 60, "without asking you to sign in"],
  ])("is refused when the answer %s", async (_what, ago, says) => {
    const { t, browser } = await silently();
    const auth_time =
      ago === undefined ? undefined : t.now().getTime() / 1000 - ago;
    const { answer } = await t.goToProvider(
      browser,
      CONFIRM,
      kim({ auth_time }),
    );
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(says);
    expect((await browser.get(`${HOW}/add`)).location).toContain("/confirm");
  });

  it("is refused for another account there", async () => {
    const { t, browser } = await silently();
    const { answer } = await t.goToProvider(
      browser,
      CONFIRM,
      kim({ sub: "someone-else" }),
    );
    expect(answer.status).toBe(403);
    expect((await browser.get(`${HOW}/add`)).location).toContain("/confirm");
    // Nor is it a sign-in for them.
    expect(t.accounts.all()).toHaveLength(1);
  });

  it("is good for five minutes from when they signed in there", async () => {
    const { t, browser } = await silently();
    const auth_time = t.now().getTime() / 1000 - 4 * 60;
    await t.goToProvider(browser, CONFIRM, kim({ auth_time }));
    expect((await browser.get(`${HOW}/add`)).status).toBe(200);
    t.wait(MINUTE_MS);
    expect((await browser.get(`${HOW}/add`)).location).toContain("/confirm");
  });

  it("isn't offered to someone with nothing linked", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const shown = await alex.browser.get("/enroll/confirm?to=passkeys");
    expect(shown.body).not.toContain("/enroll/confirm/service");
    expect((await alex.browser.get(CONFIRM)).location).toBe(HOW);
  });
});

it("lets someone who lost their passkey replace it, by the provider alone", async () => {
  const t = setup();
  const alex = await t.firstAdmin();
  t.people.enroll(alex.account, BUDGET);
  await t.link(alex.browser, kim());
  t.wait(30 * MINUTE_MS);
  const { browser } = await t.signInThere(kim({ auth_time: undefined }));
  const how = await browser.get(HOW);
  expect(how.body).toContain("It's your only passkey");
  const [lost] = t.accounts.passkeysOf(alex.id);
  const asked = await browser.post(`${HOW}/remove`, { id: lost?.id ?? "" });
  expect(asked.location).toBe("/enroll/confirm?to=passkeys");
  const shown = await browser.get(asked.location ?? "");
  // The passkey first, and the provider under it.
  expect(shown.body).toContain("Use my passkey");
  expect(shown.body).toContain("/enroll/confirm/service?to=passkeys");
  const confirmed = await t.goToProvider(
    browser,
    "/enroll/confirm/service?to=passkeys",
    kim(),
  );
  expect(confirmed.answer.location).toBe(HOW);
  await browser.get(HOW);
  await browser.post(`${HOW}/remove`, { id: lost?.id ?? "" });
  expect(t.accounts.passkeysOf(alex.id)).toEqual([]);
  expect(t.codes.countOf(alex.id)).toBe(0);
  const { device, answer } = await t.addPasskey(browser);
  expect(codesIn(answer)).toHaveLength(8);
  expect((await t.signIn(alex.device)).answer.status).toBe(403);
  const again = await t.signIn(device);
  expect((await again.browser.get("/enroll")).body).toContain(
    "You are connected",
  );
});

describe("someone in the principals file", () => {
  it("is a guest, though they had an account before they were put there", async () => {
    const t = setup();
    await t.signInThere(kim());
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const { browser, home } = await t.signInThere(kim());
    expect(home.body).toContain("<h1>Your budget is connected</h1>");
    expect((await browser.get(HOW)).body).toContain(
      "set in the server&#39;s configuration file",
    );
    expect((await browser.get(`${HOW}/add`)).location).toBe(HOW);
    expect(t.accounts.passkeysOf(KIM_ID)).toEqual([]);
  });

  it("keeps the passkey they had, which opens the same person", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const again = await t.signIn(device);
    const there = await t.signInThere(kim());
    for (const using of [again.browser, there.browser]) {
      expect((await using.get("/enroll")).body).toContain(
        "<h1>Your budget is connected</h1>",
      );
      expect((await using.get(HOW)).body).toContain("Add a passkey");
    }
  });

  it("is given no passkey by a reset", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.signInThere(kim());
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const list = await alex.browser.get("/enroll/admin");
    expect(list.body).not.toContain(`reset?id=${KIM_ID}`);
    const reset = await alex.browser.get(`/enroll/admin/reset?id=${KIM_ID}`);
    expect(reset.status).toBe(409);
    expect(reset.body).toContain("Take them out of it first");
  });

  it("invites someone as an admin there, once they signed in again", async () => {
    const t = setup();
    t.file.answers.set("kim", found(fakePerson("user-in-file")));
    const { browser } = await t.signInThere(
      kim({ ...ADMIN, auth_time: undefined }),
    );
    const invite = "/enroll/admin/invite";
    const first = await browser.get(invite);
    expect(first.location).toBe("/enroll/confirm?to=invite");
    const { answer } = await t.goToProvider(
      browser,
      "/enroll/confirm/service?to=invite",
      kim(ADMIN),
    );
    expect(answer.location).toBe(invite);
    const form = hiddenIn(await browser.get(invite), invite);
    const made = await browser.post(invite, { ...form, name: "Sam" });
    expect(made.body).toContain("Send this link to Sam");
  });
});

describe("a trip to the provider that didn't finish", () => {
  const cancelled = (sent: { location?: string | undefined }) => {
    const state = new URL(sent.location ?? "").searchParams.get("state") ?? "";
    return new URLSearchParams({
      error: "access_denied",
      state,
      iss: ISSUER,
    });
  };
  const SAYS = "That didn&#39;t finish";

  it("to link, says that nothing changed, and leads back", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const sent = await alex.browser.get(`${HOW}/service`);
    const answer = await alex.browser.get(
      `/enroll/callback?${cancelled(sent)}`,
    );
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(SAYS);
    expect(answer.body).toContain("Nothing was changed.");
    expect(answer.body).toContain(`href="${HOW}"`);
    expect(answer.body).not.toContain("You weren&#39;t signed in");
  });

  it("to confirm, leads back to what was being confirmed", async () => {
    const t = setup();
    const { browser } = await t.signInThere(kim({ auth_time: undefined }));
    const sent = await browser.get("/enroll/confirm/service?to=add");
    const answer = await browser.get(`/enroll/callback?${cancelled(sent)}`);
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("Nothing was changed.");
    expect(answer.body).toContain('href="/enroll/confirm?to=add"');
    expect(answer.body).not.toContain("You weren&#39;t signed in");
  });

  it("as the provider is down, says so, both on the way there and back", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { provider } = t;
    if (provider === null) throw new Error("there is no provider");
    const discovery = provider.answers[DISCOVERY_URL];
    provider.answers[DISCOVERY_URL] = new Error("down");
    const down = await alex.browser.get(`${HOW}/service`);
    expect(down.status).toBe(503);
    expect(down.body).toContain("didn&#39;t answer");
    expect(down.body).toContain("Nothing was changed.");
    expect(down.body).toContain(`href="${HOW}"`);
    // Their passkey needs no provider.
    expect((await t.signIn(alex.device)).answer.location).toBe("/enroll");
    provider.answers[DISCOVERY_URL] = discovery;
    t.wait(MINUTE_MS);

    await t.link(alex.browser, kim());
    const sent = await alex.browser.get("/enroll/confirm/service?to=passkeys");
    const back = t.approve(sent.location ?? "", kim());
    provider.answerNext(new Error("down"));
    const answer = await alex.browser.get(`/enroll/callback?${back}`);
    expect(answer.status).toBe(503);
    expect(answer.body).toContain("Nothing was changed.");
    const again = "/enroll/confirm?to=passkeys";
    expect(answer.body).toContain(`href="${again}"`);
    const confirmed = await answerWith(
      alex.browser,
      await alex.browser.get(again),
      alex.device,
    );
    expect(confirmed.location).toBe(HOW);
  });
});

it("makes codes once when two windows add the first passkey", async () => {
  const t = setup();
  const { browser } = await t.signInThere(kim());
  const shown = [
    await browser.get(`${HOW}/add`),
    await browser.get(`${HOW}/add`),
  ];
  const answers = await Promise.all(
    shown.map((page) => answerWith(browser, page, t.device())),
  );
  const shownCodes = answers.map(codesIn).filter(({ length }) => length > 0);
  expect(shownCodes).toHaveLength(1);
  expect(t.accounts.passkeysOf(KIM_ID)).toHaveLength(2);
  expect(t.codes.countOf(KIM_ID)).toBe(shownCodes[0]?.length);
});

it("ends the invitations of an account that gives way to another", async () => {
  const t = setup();
  await t.signInThere(kim({ groups: ["budgets", "admins"] }));
  const { secret } = t.links.make({
    kind: "invitation",
    name: "Sam",
    madeBy: KIM_ID,
  });
  const alex = await t.firstAdmin();
  await t.link(alex.browser, kim());
  expect(t.links.open(secret)).toBeNull();
});

it("says that a link is damaged, and not that it is another's", async () => {
  const t = setup();
  await t.signInThere(kim());
  t.database.run("UPDATE provider_links SET label = 'x'");
  const alex = await t.firstAdmin();
  const answer = await t.toLink(alex.browser, kim());
  expect(answer.body).toContain("record of that account is damaged");
});

describe("the Users page", () => {
  const RESET = "/enroll/admin/reset";
  /** As an admin makes the link, and they use it with a device of theirs. */
  const reset = async (
    t: ReturnType<typeof setup>,
    admin: PageBrowser,
    device = t.device(),
  ) => {
    const asks = await admin.get(`${RESET}?id=${KIM_ID}`);
    const made = await admin.post(RESET, hiddenIn(asks, RESET));
    const secret = /join#([\w-]{43})</.exec(made.body)?.[1] ?? "";
    const using = t.browser();
    await answerWith(using, await t.openLink(secret, using), device);
    return asks;
  };

  it("leaves no passkey of an admin's on an account that is used at the provider", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(kim());
    t.people.enroll(whoOf("kim"), BUDGET);
    // The admin makes the link and uses it themselves.
    const theirs = t.device();
    const asks = await reset(t, alex.browser, theirs);
    expect(asks.body).toContain("sign-in service");
    expect(t.people.byId(KIM_ID)?.budgets ?? []).toEqual([]);
    expect(t.providerLinks.by(whoOf("kim"))).toBeNull();
    // Kim, who did nothing, isn't let into an account with that passkey, where
    // they would paste their key again.
    expect((await browser.get(HOW)).location).toBe("/enroll");
    const { answer } = await t.signInThere(kim());
    expect(answer.status).toBe(403);
    expect(answer.body).toContain(
      "If you didn&#39;t create a new passkey, ask an admin to reset your sign-in again",
    );
    // A second reset, used by Kim, puts the other passkey out.
    const own = t.device();
    await reset(t, alex.browser, own);
    expect((await t.signIn(theirs)).answer.status).toBe(403);
    expect((await t.signIn(own)).answer.location).toBe("/enroll");
  });

  it("takes the link away by a reset made while they had a passkey", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(kim());
    await t.addPasskey(browser);
    const asks = await alex.browser.get(`${RESET}?id=${KIM_ID}`);
    const made = await alex.browser.post(RESET, hiddenIn(asks, RESET));
    const secret = /join#([\w-]{43})</.exec(made.body)?.[1] ?? "";
    const [passkey] = t.accounts.passkeysOf(KIM_ID);
    await browser.post(`${HOW}/remove`, { id: passkey?.id ?? "" });
    expect(t.accounts.passkeysOf(KIM_ID)).toEqual([]);
    const using = t.browser();
    await answerWith(using, await t.openLink(secret, using), t.device());
    expect(t.accounts.passkeysOf(KIM_ID)).toHaveLength(1);
    expect(t.providerLinks.by(whoOf("kim"))).toBeNull();
  });

  it("keeps the link by the command's own, which is the server admin's", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.link(alex.browser, kim());
    const { secret } = t.links.make({
      kind: "admin-recovery",
      personId: alex.id,
    });
    const using = t.browser();
    await answerWith(using, await t.openLink(secret, using), t.device());
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: alex.id,
    });
  });

  it("gives a passkey to someone who lost their account at the provider", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    await t.signInThere(kim());
    t.people.enroll(whoOf("kim"), BUDGET);
    t.connect("app", KIM_ID, "kim");
    const device = t.device();
    const asks = await reset(t, alex.browser, device);
    expect(asks.body).toContain("at the sign-in service");
    expect((await t.signIn(device)).answer.location).toBe("/enroll");
    // As any reset does, so that an admin can't read their budgets with it.
    expect(t.people.byId(KIM_ID)?.budgets ?? []).toEqual([]);
    expect(t.connections.listOf(KIM_ID)).toEqual([]);
  });

  it("removes both ways in, and the rule can let them in anew", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    await alex.browser.get("/enroll/admin");
    await alex.browser.post("/enroll/admin/remove", { id: KIM_ID });
    expect(t.providerLinks.all()).toEqual([]);
    expect((await t.signIn(device)).answer.status).toBe(403);
    await t.signInThere(kim());
    expect(t.accounts.passkeysOf(KIM_ID)).toEqual([]);
    expect(t.accounts.byId(KIM_ID)).not.toBeNull();
  });

  it("disables someone, and lets them back in both ways", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(kim());
    const { device } = await t.addPasskey(browser);
    await alex.browser.get("/enroll/admin");
    await alex.browser.post("/enroll/admin/disable", { id: KIM_ID });
    expect((await t.signInThere(kim())).answer.status).toBe(403);
    await alex.browser.post("/enroll/admin/enable", { id: KIM_ID });
    expect((await t.signInThere(kim())).answer.location).toBe("/enroll");
    expect((await t.signIn(device)).answer.location).toBe("/enroll");
  });
});
