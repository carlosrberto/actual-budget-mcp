// Someone an admin stops while a request of theirs is under way, or from
// outside this page: no session of theirs goes on, or begins.

import { expect, it } from "vitest";
import { SESSION_COOKIE } from "../cookies.js";
import { answerWith, passkeysPageTests } from "../testing/passkeys-page.js";

const setup = passkeysPageTests();
const USERS = "/enroll/admin";

/** Two admins, so that one can stop the other. */
async function withTwoAdmins() {
  const t = setup();
  const alex = await t.firstAdmin();
  const sam = await t.invited(alex.id);
  t.accounts.setAdmin(sam.id, true);
  return { t, alex, sam };
}

it("a session of someone stopped is over at their next request", async () => {
  const { t, sam } = await withTwoAdmins();
  expect((await sam.browser.get(USERS)).status).toBe(200);
  t.people.stop(sam.account, "Sam");
  const answer = await sam.browser.post(`${USERS}/enable`, { id: sam.id });
  expect(answer.status).not.toBe(200);
  expect(t.people.byId(sam.id)?.disabled).toBe(true);
  expect((await sam.browser.get(USERS)).location).toBe("/enroll");
  expect((await sam.browser.get("/enroll")).body).toContain("Sign in with");
});

it("someone stopped while their reset ends what ran is not signed in", async () => {
  const { t, alex, sam } = await withTwoAdmins();
  const { secret } = t.links.make({
    kind: "reset",
    personId: sam.id,
    madeBy: alex.id,
  });
  const browser = t.browser();
  const shown = await t.openLink(secret, browser);
  t.duringDrop(() => t.people.stop(sam.account, "Sam"));
  const answer = await answerWith(browser, shown, t.device());
  expect(t.dropped).toEqual([sam.id]);
  expect(answer.status).toBe(403);
  expect(answer.body).toContain("An admin of this server stopped it.");
  expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
});

it("nor is someone removed then", async () => {
  const { t, alex, sam } = await withTwoAdmins();
  const { secret } = t.links.make({
    kind: "reset",
    personId: sam.id,
    madeBy: alex.id,
  });
  const browser = t.browser();
  const shown = await t.openLink(secret, browser);
  t.duringDrop(() => t.accounts.remove(sam.id));
  const answer = await answerWith(browser, shown, t.device());
  expect(answer.status).toBe(403);
  expect(browser.cookies.has(SESSION_COOKIE)).toBe(false);
});
