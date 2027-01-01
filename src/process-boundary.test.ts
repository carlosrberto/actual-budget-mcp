// The main process never loads Actual's library (decision 0007): only a
// worker does. This walks the value imports reachable from main.ts
// (type-only imports are erased by the compiler, so they load nothing)
// and fails if @actual-app/api or the in-process adapter is among them.
// The worker's entry must reach the adapter, which shows the walk works.

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));

/** The specifiers a module loads at run time: value imports and re-exports. */
function valueImports(text: string): string[] {
  const found: string[] = [];
  const statement =
    /^\s*(import|export)\s+(type\s+)?([^;]*?)\s+from\s+"([^"]+)"/gms;
  for (const match of text.matchAll(statement)) {
    if (match[2] !== undefined) continue;
    const clause = match[3] ?? "";
    // `import { type A, type B } from` loads nothing either.
    const braces = /^\{([^}]*)\}$/s.exec(clause.trim());
    const names = (braces?.[1] ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter((part) => part !== "");
    if (names.length > 0 && names.every((part) => part.startsWith("type "))) {
      continue;
    }
    found.push(match[4] ?? "");
  }
  for (const match of text.matchAll(/^\s*import\s+"([^"]+)"/gm)) {
    found.push(match[1] ?? "");
  }
  return found;
}

/** Those it loads only once it gets there. */
const dynamicImports = (text: string): string[] =>
  [...text.matchAll(/import\(\s*"([^"]+)"\s*\)/g)].map(
    (match) => match[1] ?? "",
  );

/** Every module reachable from `entry`: source paths, and bare package names. */
function reachable(entry: string, { dynamic = true } = {}): Set<string> {
  const seen = new Set<string>();
  const visit = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    if (!path.startsWith("/")) return;
    const text = readFileSync(path, "utf8");
    for (const specifier of [
      ...valueImports(text),
      ...(dynamic ? dynamicImports(text) : []),
    ]) {
      if (specifier.startsWith(".")) {
        visit(resolve(dirname(path), specifier).replace(/\.js$/, ".ts"));
      } else {
        seen.add(specifier);
      }
    }
  };
  visit(join(SRC, entry));
  return seen;
}

const LOCAL_ADAPTER = join(SRC, "actual/local.ts");

describe("the process boundary", () => {
  it("keeps Actual's library out of the main process", () => {
    const loaded = reachable("main.ts");
    expect(loaded.has("@actual-app/api")).toBe(false);
    expect(loaded.has(LOCAL_ADAPTER)).toBe(false);
    expect(loaded.has(join(SRC, "actual/index.ts"))).toBe(false);
  });

  it("loads what makes tokens, and the database, only by the mode that needs them", () => {
    // `reachable` follows an `import()` too: this is what main.ts loads
    // before it knows its mode.
    const loaded = reachable("main.ts", { dynamic: false });
    expect(loaded.has("oidc-provider")).toBe(false);
    expect(loaded.has("node:sqlite")).toBe(false);
    // The page is of other modes too.
    const page = reachable("enrollment/start-page.ts");
    expect(page.has("oidc-provider")).toBe(false);
    const later = reachable("main.ts");
    expect(later.has("oidc-provider")).toBe(true);
    expect(later.has("node:sqlite")).toBe(true);
  });

  it("loads it in the worker, so the walk does find it", () => {
    const loaded = reachable("worker.ts");
    expect(loaded.has(LOCAL_ADAPTER)).toBe(true);
    expect(loaded.has("@actual-app/api")).toBe(true);
  });
});
