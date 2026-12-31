// What is relied on of merging payees in Actual, or is why something is refused
// or said (decision 0053). These tests hold the installed version of Actual to
// what was read of it, against the real one: when an update of it breaks one,
// the test's name says what changed. User U's contract budget is this file's.

import * as api from "@actual-app/api";
import { expect, it } from "vitest";
import { readDeletedPayees } from "../../src/actual/categories.js";
import { readPayeeUse } from "../../src/actual/payee-use.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";

const { userUContract: person } = context();
const payee = (name: string) => person.payeeIds[name] as string;

type Library = Awaited<ReturnType<typeof api.init>>;

const merge = (library: Library, targetId: string, mergeIds: string[]) =>
  library.send("payees-merge", { targetId, mergeIds });

const rowsOf = async (query: ReturnType<typeof api.q>) =>
  ((await api.aqlQuery(query)) as { data: Record<string, unknown>[] }).data;
const count = async (id: string, splits = "inline") =>
  (
    (await api.aqlQuery(
      api
        .q("transactions")
        .filter({ payee: id })
        .options({ splits })
        .calculate({ $count: "$id" }),
    )) as { data: number }
  ).data;
const isThere = async (id: string) =>
  (await api.getPayees()).some((item) => item.id === id);
const accountPayee = async () => {
  const found = (await api.getPayees()).find((item) => item.transfer_acct);
  if (found === undefined) throw new Error("no account's payee");
  return found.id;
};

it("does nothing, and says nothing, if the one to keep is an account's", () =>
  inActual(person, async (library) => {
    await merge(library, await accountPayee(), [payee("Three")]);
    expect(await isThere(payee("Three"))).toBe(true);
    expect(await count(payee("Three"))).toBe(1);
  }));

it("leaves an account's payee out, and says nothing", () =>
  inActual(person, async (library) => {
    const id = await accountPayee();
    await merge(library, payee("Kept"), [id]);
    expect(await isThere(id)).toBe(true);
  }));

it("finds a deleted payee by its name alone, whatever is in it", () =>
  inActual(person, async () => {
    const named = async (name: string) => {
      const id = await api.createPayee({ name });
      await api.deletePayee(id);
      return { id, name };
    };
    for (const name of ["Joe's Çafé", "$1 Shop", "A \\$ B", "' OR 1=1 --"]) {
      const made = await named(name);
      expect(await readDeletedPayees([name.toUpperCase()])).toEqual([made]);
    }
    // Actual's query takes it for a parameter: not found, and no failure.
    await named(":Colon");
    expect(await readDeletedPayees([":Colon"])).toEqual([]);
    expect(await readDeletedPayees([])).toEqual([]);
    // One that is there isn't deleted.
    expect(await readDeletedPayees(["Kept", payee("Kept")])).toEqual([]);
  }));

it("fails for an id that no payee ever had", () =>
  inActual(person, async (library) => {
    await expect(
      merge(library, payee("Kept"), ["no-such-payee"]),
    ).rejects.toBeTruthy();
  }));

it("gives the parts and the whole of a split to the one kept", () =>
  inActual(person, async (library) => {
    expect(await count(payee("Split"))).toBe(2);
    expect(await count(payee("Split"), "none")).toBe(1);
    const had = await count(payee("Three"));
    await merge(library, payee("Three"), [payee("Split")]);
    expect(await count(payee("Three"))).toBe(had + 2);
    expect(await count(payee("Three"), "none")).toBe(had + 1);
    expect(await count(payee("Split"), "all")).toBe(0);
  }));

it("moves transactions, rules and schedules, also through a second merge", () =>
  inActual(person, async (library) => {
    const [one, two, kept] = ["One", "Two", "Kept"].map(payee) as [
      string,
      string,
      string,
    ];
    await api.updatePayee(one, { favorite: true } as never);
    await library.send("payee-location-create", {
      payeeId: one,
      latitude: 1,
      longitude: 1,
    });
    // As the tool reads it, of a payee that has all of it.
    expect(await readPayeeUse([one, two])).toEqual([
      {
        id: one,
        transactions: 1,
        splits: 0,
        favorite: true,
        learnsCategories: true,
        locations: 1,
      },
      expect.objectContaining({ id: two, favorite: false, locations: 0 }),
    ]);
    await merge(library, two, [one]);
    await merge(library, kept, [two]);
    expect(await count(kept)).toBe(3);
    const values = (await api.getRules()).flatMap(({ conditions }) =>
      conditions
        .filter(({ field }) => field === "payee")
        .map(({ value }) => value),
    );
    // The rule for One, and the one of the schedule for Two.
    expect(values).toEqual([kept, kept]);
    const [schedule] = await rowsOf(api.q("schedules").select(["_payee"]));
    expect(schedule?._payee).toBe(kept);

    // Deleted, with its name, for a repeat to find.
    const gone = await readDeletedPayees([one, "TWO "]);
    expect([...gone].sort((a, b) => (a.name < b.name ? -1 : 1))).toEqual([
      { id: one, name: "One" },
      { id: two, name: "Two" },
    ]);

    // What the answer says is lost.
    // The place stays the deleted one's.
    const placesOf = (payeeId: string) =>
      library.send("payee-locations-get", { payeeId });
    expect(await placesOf(one)).toHaveLength(1);
    expect(await placesOf(kept)).toEqual([]);
    expect(await readPayeeUse([kept])).toEqual([
      expect.objectContaining({
        transactions: 3,
        favorite: false,
        learnsCategories: true,
        locations: 0,
      }),
    ]);

    // And why a rule for what the bank writes is offered.
    const again = await api.importTransactions(
      person.accountIds.checking as string,
      [
        {
          account: person.accountIds.checking as string,
          date: "2026-12-01",
          amount: -500,
          payee_name: "One",
        },
      ],
    );
    expect(again.added).toHaveLength(1);
    const made = (await api.getPayees()).find(({ name }) => name === "One");
    expect(made?.id).toBeTruthy();
    expect(made?.id).not.toBe(one);
  }));
