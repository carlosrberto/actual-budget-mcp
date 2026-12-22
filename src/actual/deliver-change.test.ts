// When a change counts as delivered, over a fake library: only after a
// sync that ran with syncing on. A real Actual can't be made to show the
// others: there, a sync that sent nothing resolves too.

import type * as api from "@actual-app/api";
import { beforeEach, expect, it, vi } from "vitest";
import { deliverChange } from "./deliver-change.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { sync } = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("@actual-app/api", () => ({ sync }));

const happened: string[] = [];
let tell: (event: unknown) => void;
const library = {
  on: (_: string, listener: (event: unknown) => void) => {
    tell = listener;
  },
  send: async (name: string, { token }: { token: string }) => {
    happened.push(`${name} ${token === "" ? "none" : token}`);
  },
} as unknown as Library;

beforeEach(() => {
  happened.length = 0;
});

/** A sync that emits these events, then resolves, or throws. */
function syncing(events: readonly unknown[], failure?: Error) {
  sync.mockImplementation(async () => {
    happened.push("sync");
    for (const event of events) tell(event);
    if (failure !== undefined) throw failure;
  });
  return deliverChange(library, "key");
}

const AROUND = ["subscribe-set-token key", "sync", "subscribe-set-token none"];

it("is delivered by a sync that ran, with the session for that sync only", async () => {
  await syncing([{ type: "start" }, { type: "success", syncDisabled: false }]);
  expect(happened).toEqual(AROUND);
});

it.each([
  ["had syncing off", [{ type: "success", syncDisabled: true }], undefined],
  ["never ran", [], undefined],
  ["ended in an error event", [{ type: "error" }], undefined],
  ["failed", [], new Error("https://secret.example.test")],
  [
    "failed after a success",
    [{ type: "success", syncDisabled: false }],
    new Error("network-failure"),
  ],
])(
  "isn't by one that %s, which takes the session back too",
  async (_, events, failure) => {
    const thrown = await syncing(events, failure).catch((error) => error);
    expect(thrown).toMatchObject({ code: "write-unconfirmed" });
    expect(String(thrown.message)).not.toContain("secret");
    expect(happened).toEqual(AROUND);
  },
);
