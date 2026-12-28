// Someone with two budgets through the page (decision 0042), and what their
// MCP client gets while they add, rename and remove them: a call in a
// budget taken away ends, and one in the other goes on; an old name is
// refused with the names there are; an admin allows changes in one alone.
// Both budgets are only read. The tests of one server are in order.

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

export function itServesSeveralBudgets(running: () => PageServer): void {
  describe("someone with two budgets", () => {
    const { userB, userE } = context();
    let p: Browser;
    let client: Client;

    const accountsIn = async (budget?: string) =>
      JSON.stringify(
        await client.callTool({
          name: "list_accounts",
          arguments: budget === undefined ? {} : { budget },
        }),
      );
    const addSecond = (names = {}) =>
      enroll(p, userE.apiKey, userE, { name: SECOND, ...names });
    const removeSecond = () =>
      p.submit({}, "/remove-budget", (form) =>
        form.includes(`value="${userE.syncId}"`),
      );

    beforeAll(async () => {
      const { files } = running();
      files.withPeople((_, database) => {
        database.run("DELETE FROM budgets");
        database.run("DELETE FROM people");
      });
      p = await signedIn(running(), "user-p");
      await enroll(p, userB.apiKey, userB);
      ({ client } = await clientOf(running(), "user-p"));
    });

    it("are each read by their name, once the second is added", async () => {
      expect(whoseAccounts(await accountsIn(), userB, userE)).toBe("theirs");
      await addSecond({ first_name: FIRST });
      expect(p.page.html).toContain("Your budgets");
      expect(whoseAccounts(await accountsIn(), userB)).toMatch(
        /^refused: .*Say which budget/,
      );
      expect(whoseAccounts(await accountsIn(FIRST), userB, userE)).toBe(
        "theirs",
      );
      expect(whoseAccounts(await accountsIn(SECOND), userE, userB)).toBe(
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
      expect(whoseAccounts(await accountsIn(), userB, userE)).toBe("theirs");
    });

    it("goes on with a call in the other while one is removed", async () => {
      const { proxy } = running();
      await addSecond();
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const reading = accountsIn(FIRST);
      await heldDuring(held, reading);
      await removeSecond();
      proxy.release();
      expect(whoseAccounts(await reading, userB, userE)).toBe("theirs");
    });

    it("refuses a budget's old name after a rename, with the names there are", async () => {
      await addSecond();
      await p.submit({ name: RENAMED }, "/rename", (form) =>
        form.includes(`value="${userB.syncId}"`),
      );
      expect(p.page.status).toBe(200);
      expect(whoseAccounts(await accountsIn(FIRST), userB)).toMatch(
        new RegExp(`^refused: .*"${RENAMED}", "${SECOND}"`),
      );
      expect(whoseAccounts(await accountsIn(RENAMED), userB, userE)).toBe(
        "theirs",
      );
    });

    it("may be changed in one alone, once an admin allows it there", async () => {
      const admin = await signedIn(running(), "admin-d");
      await admin.open(`${running().pageUrl}/admin`);
      expect(admin.page.html).not.toContain(SECOND);
      await admin.submit({}, "/admin/writes-on", (form) =>
        form.includes(`value="${budgetId(userE.syncId)}"`),
      );
      expect(admin.page.status).toBe(200);
      const listed = await client.callTool({
        name: "list_budgets",
        arguments: {},
      });
      expect(listed.structuredContent).toEqual({
        budgets: [
          { name: RENAMED, canChange: false },
          { name: SECOND, canChange: true },
        ],
      });
      const { proxy } = running();
      const before = proxy.requests.length;
      const refused = await client.callTool({
        name: "create_transaction",
        arguments: {
          budget: RENAMED,
          account: userB.accountIds.checking ?? "?",
          amount: "1.00",
          direction: "out",
          date: "2026-12-01",
          requestKey: `budgets-${running().pageUrl}`,
        },
      });
      expect(JSON.stringify(refused)).toContain("writes-off");
      expect(proxy.requests.length).toBe(before);
    });

    it("leaves their names out of the log, which has the budgets' ids", () => {
      const lines = logLines(running().server.stderr());
      const ids = new Set(lines.map(({ budget }) => budget));
      expect(ids).toContain(budgetId(userB.syncId));
      expect(ids).toContain(budgetId(userE.syncId));
      expect(
        leakedSecrets(running().server.stderr(), [FIRST, SECOND, RENAMED]),
      ).toEqual([]);
    });
  });
}
