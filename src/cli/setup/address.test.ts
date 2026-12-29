// Finding Actual from what was typed, over a fake network.

import { expect, it } from "vitest";
import { addressProblem, type Fetch, findActual } from "./address.js";

const info = (version?: string, name = "@actual-app/sync-server") =>
  Response.json({ build: version === undefined ? {} : { name, version } });
const to = (location: string) =>
  new Response(null, { status: 301, headers: { location } });

/** Answers by address; any other is a page that isn't Actual's. */
function network(answers: Record<string, () => Response>) {
  const asked: string[] = [];
  const fetch: Fetch = async (url) => {
    asked.push(url);
    return (answers[url] ?? (() => new Response("<html>")))();
  };
  return { asked, fetch };
}

const failing =
  (code: string): Fetch =>
  async () => {
    throw new TypeError("fetch failed", { cause: { code } });
  };

it.each([
  "https://actual.example.com",
  " https://actual.example.com/ ",
  "https://actual.example.com/budget",
  "https://actual.example.com/accounts?x=1#y",
])("finds it from %j", async (typed) => {
  const { fetch } = network({
    "https://actual.example.com/info": () => info("26.12.0"),
  });
  expect(await findActual(typed, fetch)).toEqual({
    ok: true,
    serverUrl: "https://actual.example.com",
    version: "26.12.0",
  });
});

it("finds it under a path of its own", async () => {
  const { fetch } = network({
    "https://example.com/actual/info": () => info("27.1.0"),
  });
  expect(await findActual("https://example.com/actual/", fetch)).toMatchObject({
    ok: true,
    serverUrl: "https://example.com/actual",
  });
});

it("takes the secure address of the same server, and no other's", async () => {
  const { fetch, asked } = network({
    "http://actual.example.com/info": () =>
      to("https://actual.example.com/info"),
    "https://actual.example.com/info": () => info("26.12.0"),
    "https://guarded.example.com/info": () => to("https://id.example.com/in"),
  });
  expect(await findActual("http://actual.example.com", fetch)).toMatchObject({
    serverUrl: "https://actual.example.com",
  });
  expect(await findActual("https://guarded.example.com", fetch)).toEqual({
    ok: false,
    problem: expect.stringContaining("leads to https://id.example.com."),
  });
  expect(asked.some((url) => url.includes("id.example.com"))).toBe(false);
});

it.each([
  ["a page", () => new Response("<html>"), "isn't an Actual server"],
  ["other JSON", () => Response.json({ ok: true }), "isn't an Actual server"],
  ["another program", () => info("1.0.0", "other"), "isn't an Actual server"],
  ["an old Actual", () => info("26.11.3"), "That is Actual 26.11.3"],
  ["a limit", () => new Response("", { status: 429 }), "Wait a minute"],
])("says what is wrong with %s", async (_, answer, problem) => {
  const { fetch } = network({ "https://actual.example.com/info": answer });
  expect(await findActual("https://actual.example.com", fetch)).toEqual({
    ok: false,
    problem: expect.stringContaining(problem),
  });
});

it("accepts an Actual that doesn't say its version", async () => {
  const { fetch } = network({
    "https://actual.example.com/info": () => info(),
  });
  expect(await findActual("https://actual.example.com", fetch)).toMatchObject({
    ok: true,
    version: null,
  });
});

it.each([
  ["ECONNREFUSED", "Nothing answers there"],
  ["DEPTH_ZERO_SELF_SIGNED_CERT", "NODE_EXTRA_CA_CERTS"],
  ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "NODE_EXTRA_CA_CERTS"],
])("explains %s", async (code, problem) => {
  expect(await findActual("https://actual.example.com", failing(code))).toEqual(
    { ok: false, problem: expect.stringContaining(problem) },
  );
});

it("refuses what isn't a full address, before asking", () => {
  expect(addressProblem("actual.example.com")).toContain("https://");
  expect(addressProblem("")).toBeDefined();
  expect(addressProblem("https://actual.example.com/budget?a=1")).toBe(
    undefined,
  );
});
