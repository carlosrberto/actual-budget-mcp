// Someone with two budgets through the page (decision 0042), and what their
// MCP client gets while they add, rename and remove them: a request key
// used while they had one is refused in the second; a call in a budget
// taken away ends, and one in the other goes on; an old name is refused
// with the names there are; an admin allows changes in one alone. User P's
// budgets (test/seed/several.ts), which these tests change. The tests of
// one server are in order.

import type { Client } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { budgetId } from "../../src/principals/budget-names.js";
import { DOWNLOAD_PATH } from "../harness/hold-proxy.js";
import type { Browser } from "./browser.js";
import { context, heldDuring } from "./helpers.js";
import { leakedSecrets, logLines } from "./mcp.js";
import { type PageServer, signedIn } from "./page.js";
import { clientOf, enroll, whoseAccounts } from "./page-enroll.js";

/** Names no log line could have by chance. */
const FIRST = "Vault 7q";
const SECOND = "Shop 7q";
const RENAMED = "Safe 7q";

/** A payment, by the names the seed gave. */
const PAYMENT = {
  account: "Checking",
  amount: "12.34",
  direction: "out",
  category: "Food",
  date: "2026-12-01",
  requestKey: "page-budgets-one",
};

export function itServesSeveralBudgets(running: () => PageServer): void {
  describe("someone with two budgets", () => {
    const { userP } = context();
    const { home, shop } = userP;
    let p: Browser;
    let admin: Browser;
    let client: Client;

    const call = async (name: string, args: Record<string, unknown>) =>
      JSON.stringify(await client.callTool({ name, arguments: args }));
    const accountsIn = (budget?: string) =>
      call("list_accounts", budget === undefined ? {} : { budget });
    const addSecond = (names = {}) =>
      enroll(p, shop.apiKey, shop, { name: SECOND, ...names });
    const removeSecond = () =>
      p.submit({}, "/remove-budget", (form) =>
        form.includes(`value="${shop.syncId}"`),
      );
    const writesOn = async (syncId: string) => {
      await admin.open(`${running().pageUrl}/admin`);
      await admin.submit({}, "/admin/writes-on", (form) =>
        form.includes(`value="${budgetId(syncId)}"`),
      );
      expect(admin.page.status).toBe(200);
    };

    beforeAll(async () => {
      const { files } = running();
      files.withPeople((_, database) => {
        database.run("DELETE FROM budgets");
        database.run("DELETE FROM people");
      });
      p = await signedIn(running(), "user-p");
      admin = await signedIn(running(), "admin-d");
      await enroll(p, home.apiKey, home);
      ({ client } = await clientOf(running(), "user-p"));
    });

    it("are refused a request key used while they had one, in the second", async () => {
      await writesOn(home.syncId);
      expect(await call("create_transaction", PAYMENT)).toContain(
        '"created":true',
      );
      await addSecond({ first_name: FIRST });
      await writesOn(shop.syncId);
      const { proxy } = running();
      const asked = proxy.requests.length;
      expect(
        await call("create_transaction", { ...PAYMENT, budget: SECOND }),
      ).toMatch(/request-key-used/);
      expect(proxy.requests.length).toBe(asked);
      // In the first it is the same change, found and not made again.
      expect(
        await call("create_transaction", { ...PAYMENT, budget: FIRST }),
      ).toContain('"created":false');
    });

    it("are each read by their name", async () => {
      expect(p.page.html).toContain("Your budgets");
      expect(whoseAccounts(await accountsIn(), home)).toMatch(
        /^refused: .*Say which budget/,
      );
      expect(whoseAccounts(await accountsIn(FIRST), home, shop)).toBe("theirs");
      expect(whoseAccounts(await accountsIn(SECOND), shop, home)).toBe(
        "theirs",
      );
    });

    it("stops a call in the budget removed meanwhile", async () => {
      const { proxy } = running();
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const reading = accountsIn(SECOND);
      await heldDuring(held, reading);
      await removeSecond();
      expect(await reading).toContain('"isError":true');
      proxy.refuse();
      // One budget again: the tools take none.
      expect(whoseAccounts(await accountsIn(), home, shop)).toBe("theirs");
    });

    it("goes on with a call in the other while one is removed", async () => {
      const { proxy } = running();
      await addSecond();
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const reading = accountsIn(FIRST);
      await heldDuring(held, reading);
      await removeSecond();
      proxy.release();
      expect(whoseAccounts(await reading, home, shop)).toBe("theirs");
    });

    it("refuses a budget's old name after a rename, with the names there are", async () => {
      await addSecond();
      await p.submit({ name: RENAMED }, "/rename", (form) =>
        form.includes(`value="${home.syncId}"`),
      );
      expect(p.page.status).toBe(200);
      expect(whoseAccounts(await accountsIn(FIRST), home)).toMatch(
        new RegExp(`^refused: .*"${RENAMED}", "${SECOND}"`),
      );
      expect(whoseAccounts(await accountsIn(RENAMED), home, shop)).toBe(
        "theirs",
      );
    });

    it("may be changed in one alone: one added again starts read-only", async () => {
      await admin.open(`${running().pageUrl}/admin`);
      expect(admin.page.html).not.toContain(SECOND);
      const listed = await client.callTool({
        name: "list_budgets",
        arguments: {},
      });
      expect(listed.structuredContent).toEqual({
        budgets: [
          { name: RENAMED, canChange: true },
          { name: SECOND, canChange: false },
        ],
      });
      const { proxy } = running();
      const asked = proxy.requests.length;
      expect(
        await call("create_transaction", {
          ...PAYMENT,
          budget: SECOND,
          requestKey: "page-budgets-two",
        }),
      ).toContain("writes-off");
      expect(proxy.requests.length).toBe(asked);
    });

    it("leaves their names out of the log, which has the budgets' ids", () => {
      const lines = logLines(running().server.stderr());
      const ids = new Set(lines.map(({ budget }) => budget));
      expect(ids).toContain(budgetId(home.syncId));
      expect(ids).toContain(budgetId(shop.syncId));
      expect(
        leakedSecrets(running().server.stderr(), [FIRST, SECOND, RENAMED]),
      ).toEqual([]);
    });
  });
}
