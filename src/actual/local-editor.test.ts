// An editor over a fake library: once closed, it takes no change. Its own
// file, because a source claims the process.

import { expect, it, vi } from "vitest";
import { createLocalBudgetSource } from "./local.js";

const { send } = vi.hoisted(() => ({
  send: vi.fn(async (_name: string) => undefined),
}));
vi.mock("@actual-app/api", () => ({
  init: async () => ({ send, on: () => undefined }),
  downloadBudget: async () => undefined,
}));

it("refuses a change once closed, asking nothing of the library", async () => {
  const source = createLocalBudgetSource(
    {
      serverUrl: "https://actual.example.test",
      credential: { kind: "api-key", key: `actual_${"D".repeat(43)}` },
      syncId: "00000000-0000-4000-8000-000000000000",
    },
    { writes: true },
  );
  const editor = await source.openToEdit();
  await editor.close();
  send.mockClear();
  await expect(
    editor.setCategory({ transactionId: "t", from: null, to: "food" }),
  ).rejects.toMatchObject({ code: "closed" });
  expect(send).not.toHaveBeenCalled();
});
