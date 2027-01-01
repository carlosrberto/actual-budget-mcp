import { expect, it } from "vitest";
import { CLOCK_SKEW_SECONDS } from "./access-token.js";
import { signedInAt } from "./signed-in-at.js";

const NOW = new Date("2027-01-01T12:00:00Z");
const SECONDS = NOW.getTime() / 1000;

it("is the token's auth_time, and now for a clock a little ahead", () => {
  expect(signedInAt({ auth_time: SECONDS - 60 }, NOW)).toBe(
    NOW.getTime() - 60_000,
  );
  const ahead = { auth_time: SECONDS + CLOCK_SKEW_SECONDS };
  expect(signedInAt(ahead, NOW)).toBe(NOW.getTime());
});

it.each([
  undefined,
  null,
  String(SECONDS),
  Number.NaN,
  Number.POSITIVE_INFINITY,
  -1,
  SECONDS + CLOCK_SKEW_SECONDS + 1,
])("is unknown for %s", (auth_time) => {
  expect(signedInAt({ auth_time }, NOW)).toBeNull();
});
