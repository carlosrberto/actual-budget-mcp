// The request keys a person used, by budget: a repeat in the same budget
// goes on, one in another is refused, and only a call that surely saved
// nothing gives its key back.

import { describe, expect, it } from "vitest";
import { ToolFailure } from "./types.js";
import { createUsedKeys } from "./used-keys.js";

const KEY = "a-key-for-this-one";
const saves = async () => "saved";
const failing = (code: string) => async () => {
  throw new ToolFailure(code, "It failed.");
};
const codeOf = (call: Promise<unknown>) =>
  call.then(
    () => "ok",
    (thrown: unknown) =>
      thrown instanceof ToolFailure ? thrown.code : "another error",
  );

describe("a request key", () => {
  it("can be repeated in its budget, and used in no other", async () => {
    const keys = createUsedKeys();
    let ran = 0;
    const run = async () => {
      ran += 1;
    };
    await keys.use(KEY, "home", run);
    await keys.use(KEY, "home", run);
    expect(await codeOf(keys.use(KEY, "shop", run))).toBe("request-key-used");
    expect(ran).toBe(2);
    expect(await codeOf(keys.use("another-key", "shop", run))).toBe("ok");
  });

  it.each(["write-unconfirmed", "internal-error"])(
    "stays used after %s, which may have saved it",
    async (code) => {
      const keys = createUsedKeys();
      expect(await codeOf(keys.use(KEY, "home", failing(code)))).toBe(code);
      expect(await codeOf(keys.use(KEY, "shop", saves))).toBe(
        "request-key-used",
      );
      expect(await codeOf(keys.use(KEY, "home", saves))).toBe("ok");
    },
  );

  it("stays used after an error nobody foresaw", async () => {
    const keys = createUsedKeys();
    const breaks = () => Promise.reject(new Error("unforeseen"));
    expect(await codeOf(keys.use(KEY, "home", breaks))).toBe("another error");
    expect(await codeOf(keys.use(KEY, "shop", saves))).toBe("request-key-used");
  });

  it("is free again after a refusal, so the right budget can be named", async () => {
    const keys = createUsedKeys();
    await codeOf(keys.use(KEY, "home", failing("not-found")));
    expect(await codeOf(keys.use(KEY, "shop", saves))).toBe("ok");
    expect(await codeOf(keys.use(KEY, "home", saves))).toBe("request-key-used");
  });

  it("isn't freed by a repeat that is refused, once something was saved", async () => {
    const keys = createUsedKeys();
    await keys.use(KEY, "home", saves);
    await codeOf(keys.use(KEY, "home", failing("invalid-request")));
    expect(await codeOf(keys.use(KEY, "shop", saves))).toBe("request-key-used");
  });

  it("is used from the start of a call, until the last with it ends", async () => {
    const keys = createUsedKeys();
    const ends: (() => void)[] = [];
    const refusedLater = () =>
      new Promise<never>((_, reject) => {
        ends.push(() => reject(new ToolFailure("busy", "Too many.")));
      });
    const calls = [1, 2].map(() => codeOf(keys.use(KEY, "home", refusedLater)));
    ends[0]?.();
    await calls[0];
    expect(await codeOf(keys.use(KEY, "shop", saves))).toBe("request-key-used");
    ends[1]?.();
    await calls[1];
    expect(await codeOf(keys.use(KEY, "shop", saves))).toBe("ok");
  });

  it("isn't in the refusal", async () => {
    const keys = createUsedKeys();
    await keys.use(KEY, "home", saves);
    const refusal = await keys.use(KEY, "shop", saves).catch(String);
    expect(refusal).not.toContain(KEY);
  });

  it("isn't forgotten past the limit while its call runs", async () => {
    const keys = createUsedKeys(2);
    let refuse: () => void = () => undefined;
    const running = codeOf(
      keys.use("key-1", "home", () => {
        return new Promise<never>((_, reject) => {
          refuse = () => reject(new ToolFailure("busy", "Too many."));
        });
      }),
    );
    for (const key of ["key-2", "key-3", "key-4"]) {
      await keys.use(key, "home", saves);
    }
    expect(await codeOf(keys.use("key-1", "shop", saves))).toBe(
      "request-key-used",
    );
    refuse();
    await running;
    expect(await codeOf(keys.use("key-1", "shop", saves))).toBe("ok");
  });

  it("is forgotten, the oldest first, past the limit", async () => {
    const keys = createUsedKeys(2);
    for (const key of ["key-1", "key-2", "key-3"]) {
      await keys.use(key, "home", saves);
    }
    expect(await codeOf(keys.use("key-3", "shop", saves))).toBe(
      "request-key-used",
    );
    expect(await codeOf(keys.use("key-1", "shop", saves))).toBe("ok");
  });
});
