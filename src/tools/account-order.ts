// The order Actual's sidebar lists accounts in (26.12.0, sidebar/
// Accounts.tsx): on-budget ones, off-budget ones, then the closed. Within
// each it is the adapter's, which is Actual's (`sort_order`, then name).

import type { Account } from "../actual/index.js";

export function inSidebarOrder(
  accounts: readonly Account[],
): readonly Account[] {
  const open = accounts.filter((account) => !account.closed);
  return [
    ...open.filter((account) => !account.offBudget),
    ...open.filter((account) => account.offBudget),
    ...accounts.filter((account) => account.closed),
  ];
}
