import { expect, it } from "vitest";
import { STYLE } from "./style.js";

it("has every color as a light-dark(), so that a browser without it drops them all", () => {
  const root = /:root \{([^}]*)\}/.exec(STYLE)?.[1] ?? "";
  const colors = [...root.matchAll(/(--[\w-]+): ([^;]*);/g)];
  expect(colors.length).toBeGreaterThan(10);
  for (const [, name, value] of colors) {
    expect(value, name).toMatch(/^light-dark\(#\w+, #\w+\)$/);
  }
  expect(STYLE.replace(root, "")).not.toMatch(/: [^;{]*#[0-9a-f]{3,6}\b/i);
});
