import { describe, expect, it } from "vitest";
import { type Step, steps } from "./steps.js";

/** Each step as it is drawn and read: done, now, or neither. */
const drawn = (now: Step) =>
  [...steps(now).text.matchAll(/<li([^>]*)>(.*?)<\/li>/g)].map(
    ([, attributes = "", text = ""]) =>
      [
        text.replace(/<[^>]*>/g, ""),
        attributes.includes('class="done"') ? "(done)" : "",
        attributes.includes('aria-current="step"') ? "(now)" : "",
      ]
        .filter((part) => part !== "")
        .join(" "),
  );

describe("the steps", () => {
  it.each([
    ["sign-in", ["Sign in (now)", "API key", "Budget", "Connected"]],
    ["key", ["Sign in, done (done)", "API key (now)", "Budget", "Connected"]],
    [
      "budget",
      [
        "Sign in, done (done)",
        "API key, done (done)",
        "Budget (now)",
        "Connected",
      ],
    ],
    [
      "connected",
      [
        "Sign in, done (done)",
        "API key, done (done)",
        "Budget, done (done)",
        "Connected, done (done) (now)",
      ],
    ],
  ] as const)("at %s", (now, expected) => {
    expect(drawn(now)).toEqual(expected);
  });

  it("are a list, to Safari too", () => {
    expect(steps("key").text).toContain('<ol class="steps" role="list">');
  });
});
