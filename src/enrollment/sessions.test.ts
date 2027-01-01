// A session's life: each way it ends, by a clock the test moves.

import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { personId } from "./people.js";
import {
  createSessions,
  IDLE_MS,
  isFormTokenOf,
  LIFE_MS,
  MAX_PER_PERSON,
} from "./sessions.js";
import type { Visitor } from "./visitor.js";

const visitor = (identity: string): Visitor => ({
  who: { issuer: "i", claim: "sub", identity },
  label: identity,
  mayEnroll: true,
  isAdmin: false,
});

function setup() {
  let time = 1_000_000;
  const sessions = createSessions({
    random: randomBytes,
    now: () => new Date(time),
    personOf: personId,
  });
  return {
    sessions,
    pass: (ms: number) => {
      time += ms;
    },
  };
}

describe("a session", () => {
  it("is found by its cookie alone, each with a form token of its own", () => {
    const { sessions } = setup();
    const [a, b] = [visitor("a"), visitor("b")].map(sessions.begin);
    const [ofA, ofB] = [sessions.find(a ?? ""), sessions.find(b ?? "")];
    expect(ofA?.visitor.label).toBe("a");
    expect(ofB?.visitor.label).toBe("b");
    expect(ofA?.formToken).not.toBe(ofB?.formToken);
    expect(ofA?.formToken).not.toBe(a);
    expect(sessions.find("")).toBeNull();
    expect(sessions.find(ofA?.formToken ?? "")).toBeNull();
  });

  it("ends after a while unused", () => {
    const { sessions, pass } = setup();
    const cookie = sessions.begin(visitor("a"));
    pass(IDLE_MS - 1);
    expect(sessions.find(cookie)).not.toBeNull();
    pass(IDLE_MS - 1);
    expect(sessions.find(cookie)).not.toBeNull();
    pass(IDLE_MS);
    expect(sessions.find(cookie)).toBeNull();
  });

  it("ends after an hour, however used", () => {
    const { sessions, pass } = setup();
    const cookie = sessions.begin(visitor("a"));
    const step = IDLE_MS / 3;
    for (let at = step; at < LIFE_MS; at += step) {
      pass(step);
      expect(sessions.find(cookie)).not.toBeNull();
    }
    pass(step);
    expect(sessions.find(cookie)).toBeNull();
  });

  it("is one of five of a person at most; the oldest goes", () => {
    const { sessions } = setup();
    const other = sessions.begin(visitor("b"));
    const cookies = Array.from({ length: MAX_PER_PERSON + 1 }, () =>
      sessions.begin(visitor("a")),
    );
    const found = cookies.map((cookie) => sessions.find(cookie) !== null);
    expect(found).toEqual([false, true, true, true, true, true]);
    expect(sessions.find(other)).not.toBeNull();
  });

  it("ends alone, or with all of that person's", () => {
    const { sessions } = setup();
    const [one, two] = [visitor("a"), visitor("a")].map(sessions.begin);
    const other = sessions.begin(visitor("b"));
    const session = sessions.find(one ?? "");
    if (session === null) throw new Error("no session");
    sessions.end(session);
    expect(sessions.find(one ?? "")).toBeNull();
    expect(sessions.find(two ?? "")).not.toBeNull();
    sessions.endAllOf(session.personId);
    expect(sessions.find(two ?? "")).toBeNull();
    expect(sessions.find(other)).not.toBeNull();
  });
});

it("a form token is one session's, whole", () => {
  const { sessions } = setup();
  const session = sessions.find(sessions.begin(visitor("a")));
  if (session === null) throw new Error("no session");
  const { formToken } = session;
  expect(isFormTokenOf(session, formToken)).toBe(true);
  for (const sent of ["", formToken.slice(1), `${formToken}x`]) {
    expect(isFormTokenOf(session, sent)).toBe(false);
  }
});
