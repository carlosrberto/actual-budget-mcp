// The admin's view, and each thing an admin can do, over the page as it is
// put together: by an admin, by someone who isn't one, and by nobody.

import { beforeAll, describe, expect, it } from "vitest";
import { fakePerson, found } from "../testing/fake-people.js";
import {
  ISSUER,
  type SigningKey,
  signingKey,
} from "../testing/oidc-provider.js";
import { ADMIN, ALLOWED, HOME, pageTests, SERVER } from "../testing/page.js";
import { personId } from "./people.js";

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
const ID_ADMIN = personId(whoIs("subject-admin"));
const ACTIONS = ["disable", "enable", "remove", "writes-on", "writes-off"];

/** User A enrolled, and an admin with the list open. */
async function administered(label = "User A") {
  const made = setup(key);
  const enroll = () =>
    made.people.enroll(A, {
      label,
      serverUrl: SERVER,
      syncId: HOME.syncId,
      credential: { apiKey: "key-of-a" },
    });
  enroll();
  const { browser: admin } = await made.signIn({
    sub: "subject-admin",
    ...ADMIN,
  });
  await admin.get("/enroll/admin");
  made.logged.length = 0;
  const act = (action: string, id = ID_A) =>
    admin.post(`/enroll/admin/${action}`, { id });
  const list = async () => (await admin.get("/enroll/admin")).body;
  return { ...made, admin, act, list, enroll };
}

describe("the list", () => {
  it("has who enrolled and who is in the file, and no budget or key", async () => {
    const { list, people } = await administered();
    const body = await list();
    for (const shown of ["User A", ID_A, "Enrolled", "user-in-file"]) {
      expect(body).toContain(shown);
    }
    const { stored } = people.find(A) ?? {};
    for (const hidden of [HOME.syncId, "key-of-a", stored?.sealed.keyId]) {
      expect(body).not.toContain(hidden);
    }
  });

  it("names a person to its forms by id, never by name", async () => {
    const { list } = await administered();
    const sent = (await list()).matchAll(/name="id" value="([^"]*)"/g);
    expect([...sent].map(([, id]) => id)).toEqual([ID_A, ID_A, ID_A]);
  });

  it("is a table that says what each cell is, also without its head", async () => {
    const { list } = await administered();
    const body = await list();
    const [, head = ""] = /<thead>(.*?)<\/thead>/s.exec(body) ?? [];
    const heads = [...head.matchAll(/<th scope="col">([^<]*)<\/th>/g)];
    expect(heads.map(([, text]) => text)).toEqual([
      "Person",
      "State",
      "Write tools",
      "Enrolled",
      "Last changed",
      "Actions",
    ]);
    const [, row = ""] = /<tbody>(.*?)<\/tbody>/s.exec(body) ?? [];
    expect(row).toMatch(/<th scope="row">User A</);
    // The person and the buttons say what they are by themselves.
    const labels = [...row.matchAll(/<td[^>]* data-label="([^"]*)"/g)];
    expect(labels.map(([, text]) => text)).toEqual(
      heads.slice(1, -1).map(([, text]) => text),
    );
    expect(row.match(/<td/g)).toHaveLength(heads.length - 1);
    expect(row).toContain('<td data-label="Write tools">Off</td>');
    expect(row).toContain("Enable write tools");
  });

  it("shows write tools on, and the button to turn them off", async () => {
    const { list, people } = await administered();
    people.setWrites(ID_A, true);
    const body = await list();
    expect(body).toContain('<td data-label="Write tools">On</td>');
    expect(body).toContain("Disable write tools");
    expect(body).not.toContain("Enable write tools");
  });

  it("shows a name as text", async () => {
    const { list } = await administered(`<script>"&`);
    const body = await list();
    expect(body).toContain("&#60;script&#62;&#34;&#38;");
    expect(body).not.toContain("<script");
  });

  it("says who changes the file's people, and where", async () => {
    const { list } = await administered();
    expect((await list()).replace(/\s+/g, " ")).toContain(
      "Their access is set in that file, by the server admin. It can't be changed on this page.",
    );
  });

  it("says who is refused, and why", async () => {
    const { list, people, file, act } = await administered();
    file.answers.set("subject-a", found(fakePerson("user-a")));
    expect(await list()).toContain("in the principals file too");
    await act("disable");
    expect(await list()).toContain("Disabled");
    people.leave(ID_A);
    const body = await list();
    expect(body).toContain("they removed their key");
    expect(body).not.toContain("Enable write tools");
    people.enroll(whoIs("subject-b"), {
      label: "",
      serverUrl: "https://old.example.test",
      syncId: "s",
      credential: { apiKey: "k" },
    });
    expect(await list()).toContain("a different Actual server");
  });
});

describe("what an admin does", () => {
  it.each([
    ["disable", "disabled", { disabled: true }],
    ["enable", "enabled", { disabled: false }],
    ["remove", "removed", null],
    ["writes-on", "writes-on", { writes: true }],
    ["writes-off", "writes-off", { writes: false }],
  ])(
    "%s: is done and logged with both ids, and stops their worker",
    async (action, code, after) => {
      const { act, people, logged, dropped } = await administered();
      if (action === "enable") people.disable(ID_A);
      if (action === "writes-off") people.setWrites(ID_A, true);
      const answer = await act(action);
      expect([answer.status, answer.location]).toEqual([303, "/enroll/admin"]);
      const row = people.find(A);
      if (after === null) expect(row).toBeNull();
      else expect(row).toMatchObject(after);
      expect(dropped).toEqual([ID_A]);
      expect(logged).toEqual([
        {
          level: "info",
          event: "enroll",
          outcome: "ok",
          code,
          principal: ID_A,
          by: ID_ADMIN,
        },
      ]);
    },
  );

  it.each([
    ["disable", true],
    ["remove", true],
    ["writes-on", false],
  ])("%s: signs the person out of the page: %s", async (action, isOut) => {
    const { signIn, act, list } = await administered();
    const { browser } = await signIn({ sub: "subject-a", ...ALLOWED });
    await act(action);
    const { body } = await browser.get("/enroll");
    expect(body.includes("Signed in")).toBe(!isOut);
    // Nobody else, the admin included.
    expect(await list()).toContain("Signed in");
  });

  it("a disabled person can sign in, and not enroll until enabled", async () => {
    const { act, signIn, people } = await administered();
    await act("disable");
    const { browser } = await signIn({ sub: "subject-a", ...ALLOWED });
    expect((await browser.get("/enroll")).body).toContain(
      "stopped your access",
    );
    await browser.post("/enroll/remove");
    const tried = await browser.post("/enroll/key", { api_key: "key-home" });
    expect(tried.status).toBe(403);
    await act("enable");
    expect(people.find(A)).toBeNull();
    const again = await browser.post("/enroll/key", { api_key: "key-home" });
    expect(again.status).toBe(303);
  });

  it("an admin who disables themselves gets back in to undo it", async () => {
    const { act, people, admin, signIn } = await administered();
    people.enroll(whoIs("subject-admin"), {
      label: "",
      serverUrl: SERVER,
      syncId: "s",
      credential: { apiKey: "k" },
    });
    await act("disable", ID_ADMIN);
    expect((await admin.get("/enroll/admin")).location).toBe("/enroll");
    const { browser } = await signIn({ sub: "subject-admin", ...ADMIN });
    await browser.get("/enroll/admin");
    await browser.post("/enroll/admin/enable", { id: ID_ADMIN });
    expect(people.byId(ID_ADMIN)?.disabled).toBe(false);
  });

  it("says when there is nobody, nothing to allow, or a damaged row", async () => {
    const { act, people, database, logged, dropped } = await administered();
    expect((await act("disable", "u-nobody")).status).toBe(409);
    database.run("UPDATE people SET sync_id = 'another'");
    expect((await act("writes-on")).status).toBe(409);
    expect(people.find(A)?.writes).toBe(false);
    people.disable(ID_A);
    people.leave(ID_A);
    expect((await act("writes-on")).status).toBe(409);
    expect(logged.map(({ code }) => code)).toEqual([
      "no-such-person",
      "person-damaged",
      "nothing-to-allow",
    ]);
    expect(JSON.stringify(logged)).not.toContain("u-nobody");
    expect(dropped).toEqual([]);
  });
});

describe("someone who isn't an admin", () => {
  it("is refused before their form is read", async () => {
    const { signIn, logged } = await administered();
    const { browser } = await signIn({ sub: "subject-b", ...ALLOWED });
    await browser.get("/enroll");
    logged.length = 0;
    let read = false;
    browser.whileSending = () => {
      read = true;
    };
    const { status } = await browser.post("/enroll/admin/disable", {
      id: ID_A,
    });
    expect(status).toBe(403);
    expect(read).toBe(false);
  });

  it.each(ACTIONS)("can't %s, not even themselves", async (action) => {
    const { signIn, people, dropped, logged } = await administered();
    const { browser } = await signIn({ sub: "subject-a", ...ALLOWED });
    const before = people.all();
    const { body } = await browser.get("/enroll");
    expect(body).not.toContain("/enroll/admin");
    logged.length = 0;
    const answer = await browser.post(`/enroll/admin/${action}`, { id: ID_A });
    expect(answer.status).toBe(403);
    expect((await browser.get("/enroll/admin")).status).toBe(403);
    expect(people.all()).toEqual(before);
    expect(dropped).toEqual([]);
    expect(logged.map(({ code }) => code)).toEqual([
      "admins-only",
      "admins-only",
    ]);
  });

  it.each(ACTIONS)("can't %s signed out", async (action) => {
    const { browser, people, dropped } = await administered();
    const before = people.all();
    const nobody = browser();
    const answer = await nobody.post(`/enroll/admin/${action}`, { id: ID_A });
    expect(answer.location).toBe("/enroll");
    expect((await nobody.get("/enroll/admin")).location).toBe("/enroll");
    expect(people.all()).toEqual(before);
    expect(dropped).toEqual([]);
  });

  it("an admin who isn't allowed to enroll sees the list, and gives no key", async () => {
    const { admin } = await administered();
    const answer = await admin.post("/enroll/key", { api_key: "key-home" });
    expect(answer.status).toBe(403);
  });
});
