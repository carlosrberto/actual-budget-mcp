// The links to who people are at a provider, over a real database: each opens
// one account, and a row that was changed by hand opens none.

import { describe, expect, it } from "vitest";
import { idOf, keptPasskeysTests, keyLines } from "../testing/kept-passkeys.js";

const setup = keptPasskeysTests();
const PROVIDER = { issuer: "https://id.example.test", claim: "sub" };
const WHO = { ...PROVIDER, identity: "subject-a" };
const LABELS = { label: "alex@example.com", isAdminThere: false };

function linked() {
  const t = setup();
  const account = t.accounts.addLocal("Alex", false);
  t.providerLinks.add({ ...WHO, ...LABELS, personId: account.personId });
  return { ...t, id: account.personId };
}

describe("a link to a provider's account", () => {
  it("is found from both sides, at its own provider alone", () => {
    const t = linked();
    const link = { ...WHO, ...LABELS, personId: t.id, linkedAt: 1798804800 };
    expect(t.providerLinks.by(WHO)).toEqual(link);
    expect(t.providerLinks.of(t.id, PROVIDER)).toEqual(link);
    expect(t.providerLinks.by({ ...WHO, identity: "b" })).toBeNull();
    const other = { ...PROVIDER, claim: "email" };
    expect(t.providerLinks.of(t.id, other)).toBeNull();
    expect(t.providerLinks.countElsewhere(other)).toBe(1);
    expect(t.providerLinks.countElsewhere(PROVIDER)).toBe(0);
  });

  it("says what was heard last, and gives way to another of the account", () => {
    const t = linked();
    t.providerLinks.hear(WHO, { label: "new@example.com", isAdminThere: true });
    expect(t.providerLinks.by(WHO)).toMatchObject({
      label: "new@example.com",
      isAdminThere: true,
    });
    const other = { ...WHO, identity: "subject-b" };
    t.providerLinks.add({ ...other, ...LABELS, personId: t.id });
    expect(t.providerLinks.by(WHO)).toBeNull();
    expect(t.providerLinks.by(other)).toMatchObject({ personId: t.id });
  });

  it("goes with its account, or alone", () => {
    const t = linked();
    expect(t.providerLinks.remove(t.id)).toBe(true);
    expect(t.providerLinks.remove(t.id)).toBe(false);
    t.providerLinks.add({ ...WHO, ...LABELS, personId: t.id });
    t.providerLinks.setAllowed(t.id, true);
    t.accounts.remove(t.id);
    expect(t.providerLinks.by(WHO)).toBeNull();
    expect(t.providerLinks.isAllowed(t.id)).toBe(false);
  });

  it.each([
    "UPDATE provider_links SET label = 'x'",
    "UPDATE provider_links SET is_admin_there = 1",
    "UPDATE provider_links SET linked_at = 1",
  ])("is broken, and not nobody's, once changed by hand: %s", (sql) => {
    const t = linked();
    t.database.run(sql);
    expect(t.providerLinks.by(WHO)).toBe("broken");
    expect(t.providerLinks.of(t.id, PROVIDER)).toBeNull();
  });

  it("can't be pointed at another account by hand", () => {
    const t = linked();
    const other = t.accounts.addLocal("Sam", true);
    t.database.run("UPDATE provider_links SET person_id = :id", {
      id: other.personId,
    });
    expect(t.providerLinks.by(WHO)).toBe("broken");
  });
});

describe("whether the rule allows someone", () => {
  it("is no until it was heard, and then what was heard last", () => {
    const t = linked();
    expect(t.providerLinks.isAllowed(t.id)).toBe(false);
    t.providerLinks.setAllowed(t.id, true);
    expect(t.providerLinks.isAllowed(t.id)).toBe(true);
    t.providerLinks.setAllowed(t.id, false);
    expect(t.providerLinks.isAllowed(t.id)).toBe(false);
  });

  it("is no once changed by hand, and can be heard again", () => {
    const t = linked();
    t.providerLinks.setAllowed(t.id, false);
    t.database.run("UPDATE admissions SET is_allowed = 1");
    expect(t.providerLinks.isAllowed(t.id)).toBe(false);
    t.providerLinks.setAllowed(t.id, true);
    expect(t.providerLinks.isAllowed(t.id)).toBe(true);
  });
});

it("gives a provider's person an account that stays who they are", () => {
  const t = setup();
  const since = new Date("2026-12-01T10:00:00Z");
  const account = t.accounts.addOf(WHO, "Alex", since);
  expect(account).toMatchObject({
    ...WHO,
    personId: idOf(WHO),
    isAdmin: false,
    createdAt: since.getTime() / 1000,
  });
  expect(t.accounts.byId(idOf(WHO))).toEqual(account);
  t.accounts.rename(account.personId, "Alex M");
  expect(t.accounts.byId(account.personId)?.name).toBe("Alex M");
  t.database.run("UPDATE accounts SET name = 'x'");
  expect(t.accounts.byId(account.personId)).toBeNull();
  expect(t.accounts.isTaken(account.personId)).toBe(true);
});

it("has its rows sealed again, and their keys known, with the others", () => {
  const t = linked();
  t.providerLinks.setAllowed(t.id, true);
  const after = t.open({ keys: keyLines(2, 1) });
  expect(after.keyIds()).toHaveLength(1);
  expect(after.resealAll()).toBe(0);
  const alone = t.open({ keys: keyLines(2) });
  expect(alone.providerLinks.by(WHO)).toMatchObject({ personId: t.id });
  expect(alone.providerLinks.isAllowed(t.id)).toBe(true);
});
