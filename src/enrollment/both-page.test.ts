// The whole page where people sign in with a passkey or at a provider: one
// account however they come, linking and unlinking, and what each refuses.

import type { JWTPayload } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { identityKey } from "../connections/holder.js";
import { connectionFor } from "../connections/storage.js";
import { fakePerson, found } from "../testing/fake-people.js";
import {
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
      "already has budgets of its own",
    ],
    [
      "apps",
      (t: ReturnType<typeof setup>) => t.connect("app", KIM_ID, "kim"),
      "already has connected apps",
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
    expect(answer.body).toContain("These accounts can&#39;t be linked yet");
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
    expect(answer.body).toContain("already linked to someone&#39;s account");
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
      "stopped the access of the other one",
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
    expect(answer.body).toContain("You have access twice");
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

describe("the Users page", () => {
  it("resets only whoever has a passkey, and leaves their link", async () => {
    const t = setup();
    const alex = await t.firstAdmin();
    const { browser } = await t.signInThere(kim());
    const reset = `/enroll/admin/reset`;
    const list = await alex.browser.get("/enroll/admin");
    expect(list.body).not.toContain(`reset?id=${KIM_ID}`);
    expect((await alex.browser.get(`${reset}?id=${KIM_ID}`)).status).toBe(409);
    await t.addPasskey(browser);
    const form = hiddenIn(
      await alex.browser.get(`${reset}?id=${KIM_ID}`),
      reset,
    );
    const made = await alex.browser.post(reset, form);
    const secret = /join#([\w-]{43})</.exec(made.body)?.[1] ?? "";
    const using = t.browser();
    await answerWith(using, await t.openLink(secret, using), t.device());
    expect(t.providerLinks.by(whoOf("kim"))).toMatchObject({
      personId: KIM_ID,
    });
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
