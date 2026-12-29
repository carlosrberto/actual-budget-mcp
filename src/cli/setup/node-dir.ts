// The folder of the Node that runs setup, as an app's configuration should
// name it: one that is still there after an upgrade.
//
// `process.execPath` has its links resolved. With Homebrew that is a folder
// per version (`/opt/homebrew/Cellar/node/26.13.1/bin`), removed at the next
// upgrade; `opt/node` beside `Cellar` is the formula's link to the one there
// is (https://docs.brew.sh/Formula-Cookbook, `opt_prefix`). Other links are
// left alone: a version manager's may last no longer than its shell.

import { dirname } from "node:path";

const HOMEBREW = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/;

/** `realPath` gives null for a path that isn't there. */
export function lastingNodeDir(
  execPath: string,
  realPath: (path: string) => string | null,
): string {
  const [, prefix, formula] = HOMEBREW.exec(execPath) ?? [];
  const linked = `${prefix}/opt/${formula}/bin`;
  return formula !== undefined && realPath(`${linked}/node`) === execPath
    ? linked
    : dirname(execPath);
}
