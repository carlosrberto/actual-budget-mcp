import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createWaitingRequests } from "./waiting-requests.js";

function setup() {
  let time = 0;
  const made = () =>
    createWaitingRequests({ random: randomBytes, now: () => new Date(time) });
  return {
    requests: made(),
    another: made(),
    pass: (seconds: number) => {
      time += seconds * 1000;
    },
  };
}
const request = (id: string, state = "the-state") => ({
  id,
  params: { client_id: "https://app.example.com/client.json", state },
  expiresAt: 900,
});

describe("the requests that wait in a browser", () => {
  it("are found by its cookie alone, and say nothing to it", () => {
    const t = setup();
    const cookie = t.requests.add(null, request("one")) ?? "";
    expect(t.requests.find(cookie, "one")).toEqual(request("one"));
    expect(t.requests.find(cookie, "two")).toBeNull();
    expect(t.requests.find(null, "one")).toBeNull();
    const text = Buffer.from(cookie, "base64url").toString("latin1");
    expect(text).not.toContain("the-state");
  });

  it("have only what the others don't", () => {
    const t = setup();
    const { params, ...rest } = request("one");
    const more = { ...params, scope: "budget", resource: "https://x" };
    const cookie = t.requests.add(null, { ...rest, params: more });
    expect(t.requests.find(cookie, "one")).toEqual(request("one"));
  });

  it("can't be made up, changed, or brought from another run", () => {
    const t = setup();
    const cookie = t.requests.add(null, request("one")) ?? "";
    const changed = `${cookie.startsWith("A") ? "B" : "A"}${cookie.slice(1)}`;
    for (const other of ["", "made-up", changed, cookie.slice(0, -4)]) {
      expect(t.requests.find(other, "one")).toBeNull();
    }
    expect(t.another.find(cookie, "one")).toBeNull();
    // A cookie that isn't one is as none: what is added is there.
    const next = t.requests.add(changed, request("two"));
    expect(t.requests.find(next, "two")).not.toBeNull();
  });

  it("are a few in one browser, and the oldest goes when they don't fit", () => {
    const t = setup();
    const state = "s".repeat(900);
    let cookie: string | null = null;
    for (const id of ["one", "two", "three", "four"]) {
      cookie = t.requests.add(cookie, request(id, state));
      // With its name, no more than browsers take.
      expect(cookie?.length).toBeLessThanOrEqual(4000);
    }
    const found = ["one", "two", "three", "four"].filter(
      (id) => t.requests.find(cookie, id) !== null,
    );
    expect(found).toEqual(["three", "four"]);
  });

  it("are refused when one alone is too long", () => {
    const t = setup();
    expect(t.requests.add(null, request("one", "s".repeat(3000)))).toBeNull();
  });

  it("are over when their time is, or once they are answered", () => {
    const t = setup();
    const first = t.requests.add(null, request("one"));
    const cookie = t.requests.add(first, request("two"));
    expect(t.requests.answer("one")).toBe(true);
    expect(t.requests.answer("one")).toBe(false);
    // The browser has its old cookie still, which says nothing new.
    expect(t.requests.find(first, "one")).toBeNull();
    expect(t.requests.find(cookie, "two")).not.toBeNull();
    t.pass(900);
    expect(t.requests.find(cookie, "two")).toBeNull();
  });
});
