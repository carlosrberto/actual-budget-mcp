// npm as the test runs it: the one that comes with this Node, in a folder
// of its own, with a home, a configuration and a cache of its own. So the
// npm account and the settings of whoever runs the test are never used,
// and nothing cached can stand in for what the package fails to bring.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/** Where this Node is, with its npm and npx beside it. */
export const NODE_DIR = dirname(process.execPath);

/** Only this Node, and what a system always has: npm's scripts need `sh`. */
export const PATH = `${NODE_DIR}:/usr/bin:/bin`;

export interface NpmPlace {
  /** An empty folder to install into. */
  readonly dir: string;
  /** All that npm, or npx, gets as its environment. */
  readonly env: Readonly<Record<string, string>>;
  /** Installs into `dir`, with no package's install script run. */
  install(...specs: string[]): void;
  remove(): void;
}

/** `config` is what its `.npmrc` says; without it, npm's defaults. */
export function makeNpmPlace(name: string, config = ""): NpmPlace {
  const root = mkdtempSync(join(tmpdir(), `e2e-package-${name}-`));
  const dir = mkdtempSync(join(root, "install-"));
  const userConfig = join(root, "npmrc");
  writeFileSync(userConfig, config);
  // Its own project, or npm would look for one in the folders above.
  writeFileSync(join(dir, "package.json"), '{"private":true}\n');
  const env = {
    PATH,
    HOME: root,
    npm_config_userconfig: userConfig,
    npm_config_globalconfig: join(root, "npmrc-global"),
    npm_config_cache: join(root, "cache"),
    npm_config_update_notifier: "false",
  };
  return {
    dir,
    env,
    install: (...specs) => {
      execFileSync(
        join(NODE_DIR, "npm"),
        // The scripts stay off to show that none is needed: neither the
        // package nor better-sqlite3 has one.
        ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...specs],
        { cwd: dir, env, stdio: ["ignore", "ignore", "inherit"] },
      );
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
