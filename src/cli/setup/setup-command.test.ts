// The `setup` command from the first question to the last, with the answers
// written ahead, a fake Actual, and real files in a folder of its own.

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActualError } from "../../actual/errors.js";
import type { Ran } from "./add-to-app.js";
import { homebrewLaunch, launchOf, npxLaunch } from "./apps.js";
import { type Questions, Stopped } from "./questions.js";
import { runSetupCommand, type SetupDeps, USAGE } from "./setup-command.js";
import { setupStore } from "./store.js";

const key = (letter: string) => `actual_${letter.repeat(43)}`;
const HOME_KEY = key("h");
const SHOP_KEY = key("s");
const BOTH_KEY = key("b");
const REVOKED = key("r");
const PASSWORD = "correct horse";
const URL_ = "https://actual.example.com";

const HOME = { syncId: "home-id", name: "Household", encrypted: false };
const SHOP = { syncId: "shop-id", name: "Shop", encrypted: true };
const OPENS = new Map([
  [HOME_KEY, [HOME]],
  [SHOP_KEY, [SHOP]],
  [BOTH_KEY, [HOME, SHOP]],
  [key("n"), []],
]);

/** What the question's text has, and the answer. `null` is Ctrl+C. */
type Answer = readonly [question: string, answer: string | boolean | null];

/** Answers in order, and fails on a question that isn't the next one. */
function scripted(answers: readonly Answer[]) {
  const left = [...answers];
  const said: string[] = [];
  const next = (message: string) => {
    said.push(`? ${message}`);
    const [expected, answer] = left.shift() ?? ["no more questions", null];
    expect(message).toContain(expected);
    if (answer === null) throw new Stopped();
    return answer;
  };
  const typed = (message: string, problem: (text: string) => unknown) => {
    for (;;) {
      const answer = String(next(message));
      const wrong = problem(answer);
      if (wrong === undefined) return answer;
      said.push(`! ${wrong}`);
    }
  };
  const say = (mark: string) => (text: string) => {
    said.push(`${mark} ${text}`);
  };
  const ask: Questions = {
    title: say("#"),
    text: async ({ message, problem }) => typed(message, problem),
    secret: async ({ message, problem }) => typed(message, problem),
    async choose(message, choices) {
      const label = next(message);
      const chosen = choices.find((choice) => choice.label === label);
      if (chosen === undefined) throw new Error(`no choice "${label}"`);
      return chosen.value;
    },
    yes: async (message) => next(message) === true,
    async working(_message, work, done) {
      const result = await work();
      say("v")(done(result));
      return result;
    },
    done: say("v"),
    note: say("i"),
    problem: say("!"),
    toCopy: say("="),
    end: say("#"),
  };
  return { ask, left, said: () => said.join("\n") };
}

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "setup-command-"));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));
const folder = () => join(home, ".config", "actual-budget-mcp");
const saved = () =>
  JSON.parse(readFileSync(join(folder(), "principals.json"), "utf8"));
const secrets = () =>
  Object.fromEntries(
    readdirSync(join(folder(), "secrets")).map((name) => [
      name,
      readFileSync(join(folder(), "secrets", name), "utf8"),
    ]),
  );

async function setup(
  answers: readonly Answer[],
  change: Partial<SetupDeps> = {},
  args: string[] = [],
) {
  const { ask, left, said } = scripted(answers);
  let err = "";
  const ran: string[] = [];
  const store = setupStore(home);
  const code = await runSetupCommand(args, {
    ask,
    store,
    lacksNpx: false,
    launchFor: (principalId) =>
      launchOf(npxLaunch("/node/bin"), {
        principalsFile: store.principalsFile,
        principalId,
        extraCaCerts: undefined,
      }),
    find: async (serverUrl) =>
      serverUrl.includes("nobody")
        ? { ok: false, problem: "Nothing answers there." }
        : { ok: true, serverUrl, version: "26.12.0" },
    checksFor: () => ({
      async list(apiKey) {
        const budgets = OPENS.get(apiKey);
        if (budgets === undefined) throw new ActualError("auth-failed");
        return budgets;
      },
      async open({ apiKey, syncId, encryptionPassword }) {
        const budgets = OPENS.get(apiKey);
        if (budgets === undefined) throw new ActualError("auth-failed");
        const budget = budgets.find((one) => one.syncId === syncId);
        if (budget === undefined) throw new ActualError("budget-not-found");
        if (budget.encrypted && encryptionPassword !== PASSWORD) {
          throw new ActualError("encryption-failed");
        }
      },
    }),
    run: async (command) => {
      ran.push(command.join(" "));
      return { code: 0, output: "" };
    },
    err: (text) => {
      err += text;
    },
    ...change,
  });
  expect(left).toEqual([]);
  // Whatever was asked, no secret is ever said.
  for (const secret of [...OPENS.keys(), REVOKED, PASSWORD]) {
    expect(`${said()}${err}`.includes(secret)).toBe(false);
  }
  return { code, said: said(), err, ran };
}

const CONNECT_HOME: Answer[] = [
  ["address", URL_],
  ["API key", HOME_KEY],
];
const NO_APP: Answer = ["Which app", "None"];
const END: Answer = ["What do you want to do?", "Nothing else"];
const DO = (label: string): Answer => ["What do you want to do?", label];
const HOME_ENTRY = {
  id: "user-a",
  serverUrl: URL_,
  syncId: "home-id",
  apiKeyFile: "secrets/user-a-actual-key",
};

describe("the first time", () => {
  it("connects a budget from an address and a key", async () => {
    const { code, said } = await setup([...CONNECT_HOME, NO_APP]);
    expect(code).toBe(0);
    expect(saved()).toEqual({ principals: [HOME_ENTRY] });
    expect(secrets()).toEqual({ "user-a-actual-key": HOME_KEY });
    expect(said).toContain("Opened Household");
    expect(said).toContain("privacy.md");
  });

  it("asks again for each wrong answer, saying why", async () => {
    const { code, said } = await setup([
      ["address", "actual.example.com"],
      ["address", "https://nobody.example.com"],
      ["address", URL_],
      ["API key", "my server password"],
      ["API key", REVOKED],
      ["API key", key("n")],
      ["API key", ` ${SHOP_KEY}\n`],
      ["encryption password", ""],
      ["encryption password", "wrong"],
      ["encryption password", PASSWORD],
      NO_APP,
    ]);
    expect(code).toBe(0);
    for (const why of [
      "It is not a URL",
      "Nothing answers there.",
      "It is not an Actual API key",
      "Actual refused this key",
      "This key opens no budget",
      "Type the encryption password",
      "The budget needs its encryption password",
    ]) {
      expect(said).toContain(why);
    }
    expect(secrets()).toEqual({
      "user-a-actual-key": SHOP_KEY,
      "user-a-encryption-password": PASSWORD,
    });
  });

  it.each([
    ["http://actual.example.com", true],
    ["http://localhost:5006", false],
    ["http://127.0.0.1:5006", false],
    [URL_, false],
  ])("warns of a key sent in clear, from %s: %s", async (address, warns) => {
    const { said } = await setup([
      ["address", address],
      ["API key", HOME_KEY],
      NO_APP,
    ]);
    expect(said.includes("unencrypted")).toBe(warns);
  });

  it("asks which budget only when the key opens several", async () => {
    await setup([
      ["address", URL_],
      ["API key", BOTH_KEY],
      ["Which one?", "Household"],
      NO_APP,
    ]);
    expect(saved().principals[0].syncId).toBe("home-id");
  });

  it.each([0, 1])("saves nothing when stopped at question %i", async (at) => {
    const answers = CONNECT_HOME.map(
      ([question, answer], index): Answer => [
        question,
        index === at ? null : answer,
      ],
    ).slice(0, at + 1);
    const { code, said } = await setup(answers);
    expect(code).toBe(1);
    expect(said).toContain("Nothing was saved");
    expect(readdirSync(home)).toEqual([]);
  });

  it("tries again what isn't the answer's fault, if the user wants", async () => {
    let times = 0;
    const flaky: Partial<SetupDeps> = {
      checksFor: () => ({
        list: async () => {
          times += 1;
          if (times < 3) throw new ActualError("timeout");
          return [HOME];
        },
        open: async () => {
          throw new ActualError("network-failure");
        },
      }),
    };
    const { code } = await setup(
      [
        ...CONNECT_HOME,
        ["Try again?", true],
        ["Try again?", true],
        ["Try again?", false],
      ],
      flaky,
    );
    expect([code, times]).toEqual([1, 3]);
    expect(readdirSync(home)).toEqual([]);
  });

  it("shows a budget's name without what could move the cursor", async () => {
    const { said } = await setup([...CONNECT_HOME, NO_APP], {
      checksFor: () => ({
        list: async () => [{ ...HOME, name: "Ho\x1b[2Jme\n" }],
        open: async () => {},
      }),
    });
    expect(said).toContain("Opened Ho[2Jme");
  });
});

describe("run again", () => {
  beforeEach(async () => {
    await setup([...CONNECT_HOME, NO_APP]);
  });
  const ADD_SHOP: Answer[] = [
    DO("Add a budget"),
    ["address", URL_],
    ["API key", SHOP_KEY],
    ["encryption password", PASSWORD],
    ["A name for it", "Shop"],
    ["the budget you had", "Home"],
  ];

  it("changes nothing when there is nothing to do", async () => {
    const { code, said } = await setup([END]);
    expect(code).toBe(0);
    expect(said).toContain(`the budget home-id, read-only, at ${URL_}`);
    expect(saved()).toEqual({ principals: [HOME_ENTRY] });
  });

  it("adds a budget, naming both, and never one twice", async () => {
    const { code, said } = await setup([
      DO("Add a budget"),
      ["address", URL_],
      ["API key", HOME_KEY],
      ["API key", BOTH_KEY],
      ["encryption password", PASSWORD],
      ["A name for it", "Shop"],
      ["the budget you had", " shop "],
      ["the budget you had", "Home"],
      END,
    ]);
    expect(code).toBe(0);
    expect(said).toContain("a budget that is here already");
    expect(said).toContain("Another budget here has that name");
    expect(said).toContain("Restart your AI app");
    expect(saved().principals[0].budgets).toMatchObject([
      { name: "Home", syncId: "home-id" },
      { name: "Shop", syncId: "shop-id" },
    ]);
  });

  it("removes one after a yes, with its secrets", async () => {
    await setup([
      ...ADD_SHOP,
      DO("Remove a budget"),
      ["Which one", "Shop"],
      ["Remove Shop?", false],
      END,
    ]);
    expect(saved().principals[0].budgets).toHaveLength(2);
    await setup([
      DO("Remove a budget"),
      ["Which one", "Shop"],
      ["Remove Shop?", true],
      END,
    ]);
    expect(saved().principals[0].budgets).toMatchObject([{ name: "Home" }]);
    expect(secrets()).toEqual({ "user-a-actual-key": HOME_KEY });
  });

  it("goes back from each choice, and changes nothing", async () => {
    await setup([...ADD_SHOP, END]);
    const before = saved();
    const { said } = await setup([
      DO("Remove a budget"),
      ["Which one", "Back"],
      DO("Change a budget"),
      ["Which one", "Back"],
      DO("Change a budget"),
      ["Which one", "Home"],
      ["What do you want to change", "Back"],
      END,
    ]);
    expect(saved()).toEqual(before);
    expect(said).not.toContain("Restart your AI app");
  });

  it("keeps the only one unless the user agrees to replace it", async () => {
    await setup([
      DO("Change a budget"),
      ["What do you want to change", "Connect another budget instead"],
      ["Replace the budget home-id?", false],
      END,
    ]);
    expect(saved()).toEqual({ principals: [HOME_ENTRY] });
  });

  it("asks for the password of a budget encrypted since", async () => {
    await setup(
      [
        DO("Change a budget"),
        ["What do you want to change", "Its API key"],
        ["API key", HOME_KEY],
        ["encryption password", PASSWORD],
        END,
      ],
      {
        checksFor: () => ({
          list: async () => [],
          open: async ({ encryptionPassword }) => {
            if (encryptionPassword !== PASSWORD) {
              throw new ActualError("encryption-failed");
            }
          },
        }),
      },
    );
    expect(secrets()["user-a-encryption-password"]).toBe(PASSWORD);
  });

  it("has no way to remove the only one", async () => {
    await expect(setup([DO("Remove a budget")])).rejects.toThrow("no choice");
  });

  it("saves another key only once it opens the same budget", async () => {
    const { said } = await setup([
      DO("Change a budget"),
      ["What do you want to change", "Its API key"],
      ["API key", SHOP_KEY],
      ["API key", BOTH_KEY],
      END,
    ]);
    expect(said).toContain("This key doesn't open the budget");
    expect(Object.values(secrets())).toEqual([BOTH_KEY]);
  });

  it("keeps the old key when stopped", async () => {
    const { code, said } = await setup([
      DO("Change a budget"),
      ["What do you want to change", "Its API key"],
      ["API key", null],
    ]);
    expect(code).toBe(1);
    expect(said).toContain("What was saved before stays");
    expect(secrets()).toEqual({ "user-a-actual-key": HOME_KEY });
  });

  it("changes the address with the key there is", async () => {
    await setup([
      DO("Change a budget"),
      ["What do you want to change", "Actual's address"],
      ["address", "https://new.example.com"],
      END,
    ]);
    expect(saved()).toEqual({
      principals: [{ ...HOME_ENTRY, serverUrl: "https://new.example.com" }],
    });
  });

  it("asks for a key whose file is gone", async () => {
    rmSync(join(folder(), "secrets", "user-a-actual-key"));
    const { code } = await setup([
      DO("Change a budget"),
      ["What do you want to change", "Actual's address"],
      ["address", URL_],
      ["API key", HOME_KEY],
      END,
    ]);
    expect(code).toBe(0);
    expect(Object.values(secrets())).toEqual([HOME_KEY]);
  });

  it("turns writes on only after a yes, and off at once", async () => {
    const change = (label: string): Answer[] => [
      DO("Change a budget"),
      ["What do you want to change", label],
    ];
    await setup([
      ...change("Let your AI app change it"),
      ["Let it change", false],
      END,
    ]);
    expect(saved()).toEqual({ principals: [HOME_ENTRY] });
    await setup([
      ...change("Let your AI app change it"),
      ["Let it change", true],
      END,
    ]);
    expect(saved().principals[0].writes).toBe(true);
    await setup([...change("Make it read-only"), END]);
    expect(saved()).toEqual({ principals: [HOME_ENTRY] });
  });

  it("gives another budget read-only access, whatever the one before had", async () => {
    await setup([
      DO("Change a budget"),
      ["What do you want to change", "Let your AI app change it"],
      ["Let it change", true],
      DO("Change a budget"),
      ["What do you want to change", "Connect another budget instead"],
      ["Replace the budget home-id?", true],
      ["address", URL_],
      ["API key", SHOP_KEY],
      ["encryption password", PASSWORD],
      END,
    ]);
    expect(saved().principals[0]).toMatchObject({ syncId: "shop-id" });
    expect(saved().principals[0].writes).toBeUndefined();
  });

  it("renames one", async () => {
    await setup([
      ...ADD_SHOP,
      DO("Change a budget"),
      ["Which one", "Shop"],
      ["What do you want to change", "Its name"],
      ["Its new name", "home"],
      ["Its new name", "Bakery"],
      END,
    ]);
    expect(saved().principals[0].budgets).toMatchObject([
      { name: "Home" },
      { name: "Bakery" },
    ]);
  });

  it("edits the user chosen, when the file has several", async () => {
    const other = { ...HOME_ENTRY, id: "user-b", syncId: "b-id" };
    writeFileSync(
      join(folder(), "principals.json"),
      JSON.stringify({ principals: [HOME_ENTRY, other] }),
    );
    const { ran } = await setup([
      ["several users", "user-b"],
      DO("Change a budget"),
      ["What do you want to change", "Let your AI app change it"],
      ["Let it change", true],
      DO("Add it to an AI app"),
      ["Which app", "Claude Code"],
      ["Run it now?", true],
      ["another app", "None"],
      END,
    ]);
    expect(saved().principals).toEqual([
      HOME_ENTRY,
      { ...other, writes: true },
    ]);
    expect(ran[0]).toContain("ACTUAL_PRINCIPAL=user-b");
  });
});

describe("adding it to an app", () => {
  const answers = (...more: Answer[]): Answer[] => [
    ...CONNECT_HOME,
    ...more,
    ["another app", "None"],
  ];
  /** Answers each command by its start; any other works. */
  const running = (results: Record<string, Ran>) => {
    const ran: string[] = [];
    const run: SetupDeps["run"] = async (command) => {
      const line = command.join(" ");
      ran.push(line.split(" ").slice(0, 3).join(" "));
      const known = Object.entries(results).find(([start]) =>
        line.startsWith(start),
      );
      return known?.[1] ?? { code: 0, output: "" };
    };
    return { ran, run };
  };

  it("shows Claude Code's command, and runs it after a yes", async () => {
    const { ran, said } = await setup(
      answers(["Which app", "Claude Code"], ["Run it now?", true]),
    );
    const file = join(folder(), "principals.json");
    const line = `claude mcp add --scope user actual-budget-mcp -e PATH=/node/bin:/usr/bin:/bin -e ACTUAL_PRINCIPALS_FILE=${file} -e ACTUAL_PRINCIPAL=user-a -- /node/bin/npx -y @carlosrberto/actual-budget-mcp@latest`;
    expect(ran).toEqual([line]);
    expect(said).toContain(`= ${line}`);
    expect(said).toContain("Added to Claude Code");
  });

  it("gives an app Homebrew's command alone, with no npx and no PATH", async () => {
    const command = "/opt/homebrew/opt/actual-budget-mcp/bin/actual-budget-mcp";
    const { ran } = await setup(
      answers(["Which app", "Claude Code"], ["Run it now?", true]),
      {
        launchFor: (principalId) =>
          launchOf(homebrewLaunch(command), {
            principalsFile: "/file.json",
            principalId,
            extraCaCerts: undefined,
          }),
      },
    );
    expect(ran).toEqual([
      `claude mcp add --scope user actual-budget-mcp -e ACTUAL_PRINCIPALS_FILE=/file.json -e ACTUAL_PRINCIPAL=user-a -- ${command}`,
    ]);
  });

  it("runs nothing after a no", async () => {
    const { ran } = await setup(
      answers(["Which app", "Claude Code"], ["Run it now?", false]),
    );
    expect(ran).toEqual([]);
  });

  it("replaces the one Claude Code has only after a yes", async () => {
    const there = { code: 1, output: "actual-budget-mcp already exists in x" };
    const no = running({ "claude mcp add": there });
    await setup(
      answers(
        ["Which app", "Claude Code"],
        ["Run it now?", true],
        ["Replace it?", false],
      ),
      { run: no.run },
    );
    expect(no.ran).toEqual(["claude mcp add"]);
    rmSync(folder(), { recursive: true });
    const yes = running({ "claude mcp add": there });
    const { said } = await setup(
      answers(
        ["Which app", "Claude Code"],
        ["Run it now?", true],
        ["Replace it?", true],
      ),
      { run: yes.run },
    );
    expect(yes.ran).toEqual([
      "claude mcp add",
      "claude mcp remove",
      "claude mcp add",
    ]);
    // This one goes on refusing: what it says is shown.
    expect(said).toContain("didn't add it. It says:");
  });

  it("looks whether Codex has one first, as it replaces it in silence", async () => {
    const { ran, run } = running({});
    await setup(
      answers(
        ["Which app", "Codex, or the ChatGPT desktop app"],
        ["Replace it?", false],
      ),
      { run },
    );
    expect(ran).toEqual(["codex mcp get"]);
  });

  it("prints Codex's own format when there is no codex command", async () => {
    const { run } = running({ codex: { code: null, output: "" } });
    const { code, said } = await setup(
      answers(["Which app", "Codex, or the ChatGPT desktop app"]),
      { run },
    );
    expect(code).toBe(0);
    expect(said).toContain("There is no codex command here");
    expect(said).toContain(`= [mcp_servers.actual-budget-mcp]
command = "/node/bin/npx"
args = ["-y", "@carlosrberto/actual-budget-mcp@latest"]
startup_timeout_sec = 30

[mcp_servers.actual-budget-mcp.env]
PATH = "/node/bin:/usr/bin:/bin"
ACTUAL_PRINCIPALS_FILE = "${join(folder(), "principals.json")}"
ACTUAL_PRINCIPAL = "user-a"`);
  });

  it("says so when there is no claude command", async () => {
    const { run } = running({ claude: { code: null, output: "" } });
    const { said } = await setup(
      answers(["Which app", "Claude Code"], ["Run it now?", true]),
      { run },
    );
    expect(said).toContain("There is no claude command here");
  });

  it("says that the budget is connected when stopped here", async () => {
    const { code, said } = await setup([...CONNECT_HOME, ["Which app", null]]);
    expect(code).toBe(1);
    expect(said).toContain("Your budget is connected: run setup again");
  });

  it.each([
    ["Claude Desktop", undefined],
    ["Cursor", undefined],
    ["VS Code, with Copilot", "stdio"],
    ["Another app", undefined],
  ])("prints the JSON for %s", async (app, type) => {
    const { said, ran } = await setup(answers(["Which app", app]));
    const text = said.slice(said.indexOf("= {") + 2, said.lastIndexOf("}") + 1);
    const server = JSON.parse(text).mcpServers["actual-budget-mcp"];
    expect(server.type).toBe(type);
    expect(server.command).toBe("/node/bin/npx");
    expect(server.env.ACTUAL_PRINCIPAL).toBe("user-a");
    expect(ran).toEqual([]);
  });
});

describe("refuses, asking nothing", () => {
  it("arguments, which could be a key", async () => {
    const { code, err } = await setup([], {}, [HOME_KEY]);
    expect([code, err]).toEqual([1, USAGE]);
  });

  it("to run without a terminal, or without npx", async () => {
    const piped = await setup([], { ask: null });
    expect([piped.code, piped.err]).toEqual([
      1,
      expect.stringContaining("needs a terminal"),
    ]);
    const bare = await setup([], { lacksNpx: true });
    expect([bare.code, bare.err]).toEqual([
      1,
      expect.stringContaining("without npx"),
    ]);
  });

  it("a file with a mistake, and leaves it as it is", async () => {
    mkdirSync(folder(), { recursive: true });
    const path = join(folder(), "principals.json");
    writeFileSync(path, "{ not json");
    const { code, err } = await setup([]);
    expect(code).toBe(1);
    expect(err).toContain("It is not valid JSON.");
    expect(readFileSync(path, "utf8")).toBe("{ not json");
  });
});
