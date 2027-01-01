// What a browser is given to bring back from signing in: good once, for ten
// minutes, and what is remembered of it here has an end.

import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createPendingSeal, PENDING_MS } from "./pending-sign-in.js";

const NEXT = { kind: "connect", id: "a-request" } as const;

function setup() {
  let now = Date.parse("2026-12-22T10:00:00Z");
  const pending = createPendingSeal({
    random: randomBytes,
    now: () => new Date(now),
  });
  const sealed = (state: string) =>
    pending.seal({ state, nonce: "n", verifier: "v" }, NEXT);
  return {
    pending,
    sealed,
    pass: (ms: number) => {
      now += ms;
    },
  };
}

it("is taken once, whatever else is taken", () => {
  const { pending, sealed, pass } = setup();
  const [one, two] = [sealed("one"), sealed("two")];
  expect(pending.take(one)).toEqual({
    pending: { state: "one", nonce: "n", verifier: "v" },
    next: NEXT,
  });
  expect(pending.take(two)).not.toBeNull();
  pass(PENDING_MS - 1);
  expect(pending.take(one)).toBeNull();
  expect(pending.take(two)).toBeNull();
});

it("remembers ten thousand taken, and no more", () => {
  const { pending, sealed } = setup();
  const first = sealed("first");
  pending.take(first);
  for (let n = 1; n < 10_000; n++) pending.take(sealed(`${n}`));
  expect(pending.take(first)).toBeNull();
  pending.take(sealed("one more"));
  expect(pending.take(first)).not.toBeNull();
});
