import { describe, expect, it } from "vitest";
import { near, opensWhole, whole, withOwnIds } from "./drawing.js";

const room = { width: 1000, height: 800 };

const tall = { width: 800, height: 3200 };
const phone = { width: 350, height: 700 };

describe("whole", () => {
  it.each([
    ["a wide one", { width: 2000, height: 400 }, 0.5],
    ["a tall one", tall, 0.25],
    ["one a little smaller than the room", { width: 800, height: 400 }, 1.25],
    ["a tiny one, not blown up", { width: 100, height: 100 }, 1.5],
  ])("fits %s in the room", (_, drawing, scale) => {
    expect(whole(drawing, room)).toBe(scale);
  });
});

describe("opensWhole", () => {
  it("is for one that isn't smaller so than on the page", () => {
    expect(opensWhole({ width: 1000, height: 800 }, room, 1)).toBe(true);
    expect(opensWhole({ width: 1000, height: 801 }, room, 1)).toBe(false);
  });
});

describe("near", () => {
  it("is as wide as the room, for one too tall to open whole", () => {
    expect(near(tall, room, 1)).toBe(1.25);
  });

  it("has a limit", () => {
    expect(near({ width: 200, height: 3200 }, room, 1)).toBe(1.5);
  });

  it("is never smaller than on the page, though it is wider than a phone", () => {
    expect(near(tall, phone, 0.75)).toBe(0.75);
  });

  it("is twice as large for one that opens whole", () => {
    expect(near({ width: 1000, height: 800 }, room, 1)).toBe(2);
  });
});

describe("withOwnIds", () => {
  it("changes each id, and what refers to it", () => {
    const markup = `<svg id="d-1" aria-labelledby="d-1-title d-1-more"><title id="d-1-title">A</title><desc id="d-1-more">B</desc><style>#d-1 .node{fill:url(#d-1-shade)}</style><g id="d-1-shade"/><use href="#d-1-shade"/></svg>`;
    expect(withOwnIds(markup, "-x")).toBe(
      `<svg id="d-1-x" aria-labelledby="d-1-title-x d-1-more-x"><title id="d-1-title-x">A</title><desc id="d-1-more-x">B</desc><style>#d-1-x .node{fill:url(#d-1-shade-x)}</style><g id="d-1-shade-x"/><use href="#d-1-shade-x"/></svg>`,
    );
  });

  it("leaves what isn't one of its ids", () => {
    const markup = `<svg id="d-1" data-id="d-1"><path fill="#d1d1d1"/><text>#2, d-1</text></svg>`;
    expect(withOwnIds(markup, "-x")).toBe(
      `<svg id="d-1-x" data-id="d-1"><path fill="#d1d1d1"/><text>#2, d-1</text></svg>`,
    );
  });
});
