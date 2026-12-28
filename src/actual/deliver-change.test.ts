// When a change counts as delivered, over a fake library: only after a
// sync that ran with syncing on. A real Actual can't be made to show the
// others: there, a sync that sent nothing resolves too.

import type * as api from "@actual-app/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliverChange } from "./deliver-change.js";
import { ActualError } from "./errors.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { sync } = vi.hoisted(() => ({ sync: vi.fn() }));
vi.mock("@actual-app/api", () => ({ sync }));

const happened: string[] = [];
const check = vi.fn();
const failing = new Set<string>();
let tell: (event: unknown) => void;
const library = {
  on: (_: string, listener: (event: unknown) => void) => {
    tell = listener;
  },
  send: async (name: string, args: Record<string, string>) => {
    const { token, lastScheduleRun } = args;
    const step = `${name} ${lastScheduleRun ?? (token === "" ? "none" : token)}`;
    happened.push(step);
    if (failing.has(step)) throw new Error("https://secret.example.test");
  },
} as unknown as Library;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 23, 59) });
  check.mockReset();
  happened.length = 0;
  failing.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

/** A sync that emits these events, then resolves, or throws. */
function syncing(events: readonly unknown[], failure?: Error) {
  sync.mockImplementation(async () => {
    happened.push("sync");
    for (const event of events) tell(event);
    if (failure !== undefined) throw failure;
  });
  return deliverChange(library, "key", check);
}

// The day the schedule service last ran, so that it doesn't after the sync.
const ASLEEP = "save-prefs 2026-12-28";
const AROUND = [
  ASLEEP,
  "subscribe-set-token key",
  "sync",
  "subscribe-set-token none",
];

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

const [, GIVEN = "", , TAKEN = ""] = AROUND;
const SENT = [{ type: "success", syncDisabled: false }];

it.each<[string, string[], string, string[]]>([
  [
    "a plain failure when the schedules couldn't be kept asleep: no session was given",
    [ASLEEP],
    "actual-error",
    [ASLEEP],
  ],
  [
    "a plain failure when the session couldn't be given: nothing was sent",
    [GIVEN],
    "actual-error",
    [ASLEEP, GIVEN, TAKEN],
  ],
  [
    "unconfirmed when it couldn't be taken back either",
    [GIVEN, TAKEN],
    "write-unconfirmed",
    [ASLEEP, GIVEN, TAKEN],
  ],
  [
    "unconfirmed when it couldn't be taken back after the sync",
    [TAKEN],
    "write-unconfirmed",
    AROUND,
  ],
])("is %s", async (_, broken, code, steps) => {
  for (const step of broken) failing.add(step);
  const thrown = await syncing(SENT).catch((error) => error);
  expect(thrown).toMatchObject({ code });
  expect(String(thrown.message)).not.toContain("secret");
  expect(happened).toEqual(steps);
});

it("gives no session when the copy may hold more than the change", async () => {
  check.mockImplementation(() => {
    // Once the service can't run any more, or it could after the check.
    expect(happened).toEqual([ASLEEP]);
    throw new ActualError("actual-error");
  });
  await expect(syncing(SENT)).rejects.toMatchObject({ code: "actual-error" });
  expect(happened).toEqual([ASLEEP]);
});
