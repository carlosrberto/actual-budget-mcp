// The website's commands (website/README.md):
//   node scripts/website.ts serve   at http://localhost:1313, or PORT
//   node scripts/website.ts build   into website/public
//   node scripts/website.ts check   the same, into a folder that goes after
// Runs on Node alone, without `pnpm install`, plus hugo and tailwindcss from
// the PATH. SITE_REF is what the site is built from; see refForLinks.

import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative, resolve } from "node:path";
import { parse } from "./release-tag.ts";
import { problemsOf } from "./website-check.ts";
import { docsInNoMenu, namesWithoutTabs } from "./website-docs.ts";

const REPO_FOLDER = resolve(import.meta.dirname, "..");
const WEBSITE = join(REPO_FOLDER, "website");
const CSS = ["-i", "assets/css/main.css", "-o", "assets/css/tailwind.css"];
const TEXT = new Set([".html", ".css", ".js", ".xml", ".txt", ".json", ".md"]);

const say = (line: string) => process.stdout.write(`${line}\n`);

class Failure extends Error {}

/** What links to files on GitHub name: a release's own tag, or else main,
 * as a branch that a fix is published from goes away. */
function refForLinks(ref = "main"): string {
  return parse(ref) === null ? "main" : ref;
}

function run(command: string, args: string[]): string {
  const { error, status, stdout, stderr } = spawnSync(command, args, {
    cwd: WEBSITE,
    encoding: "utf8",
    env: { ...process.env, HUGO_PARAMS_REF: refForLinks(process.env.SITE_REF) },
  });
  if (error) {
    throw new Failure(
      `${command} didn't run (${error.message}): see website/README.md`,
    );
  }
  const output = `${stdout}${stderr}`;
  // Hugo goes on after a warning; here nothing does.
  if (status !== 0 || /^WARN /m.test(output)) {
    const lines = output
      .split("\n")
      .filter((line) => /^(ERROR|WARN) /.test(line));
    throw new Failure(lines.length > 0 ? lines.join("\n") : output);
  }
  return output;
}

/** The site's address and the repo's, as website/hugo.toml has them. */
function addresses(): { base: string; repo: string } {
  const { baseurl, params } = JSON.parse(
    run("hugo", ["config", "--format", "json"]),
  );
  return { base: baseurl, repo: params.repo };
}

function filesIn(folder: string): Map<string, string> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return new Map(
    files.map((file) => [
      relative(folder, file).replaceAll("\\", "/"),
      TEXT.has(extname(file)) ? readFileSync(file, "utf8") : "",
    ]),
  );
}

function repoFile(path: string): string | undefined {
  const found = statSync(join(REPO_FOLDER, path), { throwIfNoEntry: false });
  if (found === undefined) return undefined;
  return found.isDirectory()
    ? ""
    : readFileSync(join(REPO_FOLDER, path), "utf8");
}

function checkDocs(): void {
  const docs = readdirSync(join(REPO_FOLDER, "docs"), { recursive: true })
    .map((file) => `docs/${String(file).replaceAll("\\", "/")}`)
    .sort();
  const problems = [
    ...docsInNoMenu(docs, readFileSync(join(WEBSITE, "docs.toml"), "utf8")),
    ...docs
      .filter((doc) => doc.endsWith(".md"))
      .flatMap((doc) => namesWithoutTabs(doc, repoFile(doc) ?? "")),
  ];
  if (problems.length > 0) throw new Failure(problems.join("\n"));
}

function build(folder: string): void {
  checkDocs();
  const { base, repo } = addresses();
  run("tailwindcss", [...CSS, "--minify"]);
  run("hugo", ["--gc", "--minify", "--cleanDestinationDir", "-d", folder]);
  const files = filesIn(folder);
  const ref = refForLinks(process.env.SITE_REF);
  const problems = problemsOf({ base, files, repo, ref, repoFile });
  if (problems.length > 0) throw new Failure(problems.join("\n"));
  const pages = [...files.keys()].filter((file) => file.endsWith(".html"));
  say(`The website is good: ${pages.length} pages, links to ${ref} on GitHub.`);
}

function check(): void {
  const folder = mkdtempSync(join(tmpdir(), "website-"));
  try {
    build(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function serve(): void {
  const port = process.env.PORT ?? "1313";
  run("tailwindcss", CSS);
  const start = (command: string, args: string[]): ChildProcess =>
    spawn(command, args, { cwd: WEBSITE, stdio: "inherit" });
  const children = [
    start("tailwindcss", [...CSS, "--watch=always"]),
    start("hugo", [
      "server",
      "--port",
      port,
      "-b",
      `http://localhost:${port}/`,
    ]),
  ];
  const stop = () => {
    for (const child of children) child.kill();
  };
  // Either one ending, or Ctrl-C, ends both.
  for (const child of children) child.on("exit", stop);
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, stop);
}

const commands: Record<string, () => void> = {
  serve,
  check,
  build: () => build(join(WEBSITE, "public")),
};

const command = commands[process.argv[2] ?? ""];
try {
  if (!command) throw new Failure("Say which: serve, build or check.");
  command();
} catch (error) {
  if (!(error instanceof Failure)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
