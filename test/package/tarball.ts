// The packed tarball under test, named by PACKAGE.

import { resolve } from "node:path";

export function tarball(): string {
  const path = process.env.PACKAGE;
  if (!path) throw new Error("Set PACKAGE to the packed tarball to test");
  return resolve(path);
}
