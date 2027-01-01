// A challenge is good in its own browser, for a while, and once; and nobody
// takes room here with answers that aren't good.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { ASKED_MS, createAsked, REMEMBERED_MS } from "./asked.js";

function setup() {
  let at = Date.parse("2027-01-01T12:00:00Z");
  const asked = createAsked<{ readonly to: string }>({
    random: randomBytes,
    now: () => new Date(at),
  });
  return {
    asked,
    wait(ms: number) {
      at += ms;
    },
  };
}

describe("what a browser was asked", () => {
  it("comes back with what it was for, in that browser", () => {
    const { asked } = setup();
    const { challenge, sealed, browser } = asked.ask({ to: "sign in" }, null);
    expect(asked.open(sealed, browser)).toEqual({
      challenge,
      purpose: { to: "sign in" },
    });
    expect(asked.open(sealed, null)).toBeNull();
    const other = asked.ask({ to: "sign in" }, null).browser;
    expect(asked.open(sealed, other)).toBeNull();
  });

  it("is bound to the cookie a browser has, if it is one of ours", () => {
    const { asked } = setup();
    const first = asked.ask({ to: "one tab" }, null);
    const second = asked.ask({ to: "another" }, first.browser);
    expect(second.browser).toBe(first.browser);
    expect(second.challenge).not.toBe(first.challenge);
    expect(asked.open(first.sealed, first.browser)).not.toBeNull();
    expect(asked.open(second.sealed, first.browser)).not.toBeNull();
    for (const odd of ["", "x", "é".repeat(43), "a".repeat(44)]) {
      expect(asked.ask({ to: "one" }, odd).browser).not.toBe(odd);
    }
  });

  it("is over after a while, and isn't from before its time", () => {
    const { asked, wait } = setup();
    const { sealed, browser } = asked.ask({ to: "sign in" }, null);
    wait(ASKED_MS - 1);
    expect(asked.open(sealed, browser)?.challenge).not.toBeNull();
    wait(1);
    // No answer to it is taken, but the page knows what to ask anew.
    const over = { challenge: null, purpose: { to: "sign in" } };
    expect(asked.open(sealed, browser)).toEqual(over);
    expect(asked.open(sealed, null)).toBeNull();
    wait(REMEMBERED_MS - ASKED_MS);
    expect(asked.open(sealed, browser)).toBeNull();
    wait(-REMEMBERED_MS - 1);
    expect(asked.open(sealed, browser)).toBeNull();
  });

  it("is good once an answer to it was good, and no more", () => {
    const { asked } = setup();
    const { sealed, browser, challenge } = asked.ask({ to: "sign in" }, null);
    // An answer that isn't good counts nothing.
    expect(asked.open(sealed, browser)?.challenge).toBe(challenge);
    expect(asked.open(sealed, browser)?.challenge).toBe(challenge);
    expect(asked.use(challenge)).toBe(true);
    expect(asked.use(challenge)).toBe(false);
    expect(asked.open(sealed, browser)?.challenge).toBeNull();
  });

  it("isn't another server's, another run's, or made up", () => {
    const { asked } = setup();
    const { sealed, browser } = asked.ask({ to: "sign in" }, null);
    expect(setup().asked.open(sealed, browser)).toBeNull();
    expect(asked.open("made up", browser)).toBeNull();
    expect(asked.open("", browser)).toBeNull();
    expect(asked.open(`${sealed.slice(0, -2)}AA`, browser)).toBeNull();
  });
});
