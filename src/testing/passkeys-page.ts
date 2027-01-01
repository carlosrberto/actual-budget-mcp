// The whole page of a server with passkeys and no provider, over a real
// database in a folder of the test's own, and people with a browser and a
// device each.

import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { afterEach } from "vitest";
import { openKept } from "../connections/kept.js";
import { lifetimesOf } from "../connections/terms.js";
import { MIGRATIONS } from "../enrollment/migrations.js";
import { createPeople, personId } from "../enrollment/people.js";
import { createSealer } from "../enrollment/seal.js";
import { startPasskeysPage } from "../enrollment/start-passkeys-page.js";
import type { LogEntry } from "../log/index.js";
import { openKeptPasskeys } from "../passkeys/kept.js";
import type { LinkFor } from "../passkeys/links.js";
import { openDatabase } from "../storage/database.js";
import { sealingKeysFrom } from "../storage/key-file.js";
import { createRowSealer } from "../storage/row-seal.js";
import {
  type Authenticator,
  createAuthenticator,
  type Twist,
} from "./authenticator.js";
import { fakeList } from "./fake-people.js";
import { fakeChecks, fakeTokenMaker, SERVER, VERSION } from "./page.js";
import { type PageBrowser, pageBrowser, type Shown } from "./page-browser.js";
import { tempDirs } from "./temp-dir.js";

const ORIGIN = "https://mcp.example.com";
const PUBLIC_URL = `${ORIGIN}/mcp`;

const unescaped = (text: string) =>
  text.replace(/&#(\d+);/g, (_all, code) => String.fromCharCode(Number(code)));

/** What a page has the script ask the browser. */
export function askedIn({ body }: Shown) {
  const form = /data-passkey="(\w+)" data-options="([^"]+)"/.exec(body);
  const asked = /name="asked" value="([^"]+)"/.exec(body)?.[1];
  const action = /action="([^"]+)" data-passkey/.exec(body)?.[1];
  if (!form || asked === undefined || action === undefined) {
    throw new Error(`no passkey is asked for in: ${body}`);
  }
  return {
    does: form[1],
    options: JSON.parse(unescaped(form[2] ?? "")),
    asked,
    action,
  };
}

/** What the form that goes to this address sends by itself. */
export function hiddenIn(
  { body }: Shown,
  action: string,
): Readonly<Record<string, string>> {
  const form = body
    .split("<form ")
    .find((text) => text.includes(`action="${action}"`))
    ?.split("</form>")[0];
  if (form === undefined) throw new Error(`no form goes to ${action}: ${body}`);
  return Object.fromEntries(
    [...form.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(
      ([, name = "", value = ""]) => [name, unescaped(value)],
    ),
  );
}

/** Sends a form as someone who isn't signed in: without a session's token. */
export const postOpen = (
  browser: PageBrowser,
  path: string,
  fields: Readonly<Record<string, string>>,
) => browser.post(path, new URLSearchParams(fields).toString());

/** As the script does: the device's answer, in the form that asked. */
export function answerWith(
  browser: PageBrowser,
  page: Shown,
  device: Authenticator,
  fields: Readonly<Record<string, string>> = {},
  twist?: Twist,
): Promise<Shown> {
  const { does, options, asked, action } = askedIn(page);
  const answer =
    does === "create"
      ? device.create(options, twist)
      : device.get(options, twist);
  const token = /name="form_token" value="([^"]+)"/.exec(page.body)?.[1];
  return postOpen(browser, action, {
    asked,
    answer,
    // There is one where they are signed in already.
    ...(token === undefined ? {} : { form_token: token }),
    ...fields,
  });
}

/** The recovery codes a page shows. */
export const codesIn = ({ body }: Shown): readonly string[] =>
  [...body.matchAll(/<li><code>([^<]+)<\/code><\/li>/g)].map(
    ([, code = ""]) => code,
  );

export function passkeysPageTests() {
  const newDir = tempDirs("abm-passkeys-page-");
  const ends: (() => void)[] = [];
  afterEach(() => {
    for (const end of ends.splice(0)) end();
  });

  return function setup() {
    let at = Date.parse("2027-01-01T12:00:00Z");
    const now = () => new Date(at);
    const keys = sealingKeysFrom(Buffer.alloc(32, 1).toString("base64url"));
    const sealer = createSealer(keys, randomBytes);
    const rowSealer = createRowSealer(keys);
    const database = openDatabase(join(newDir(), "people.sqlite"), MIGRATIONS);
    const { connections, appRows } = openKept({
      database,
      sealer: rowSealer,
      resource: PUBLIC_URL,
      lifetimes: lifetimesOf({ tokenMinutes: 60, connectionDays: 180 }),
      now,
    });
    const kept = openKeptPasskeys({
      database,
      sealer: rowSealer,
      rpId: "mcp.example.com",
      personIdOf: personId,
      random: randomBytes,
      now,
    });
    const people = createPeople({ database, sealer, now });
    const logged: LogEntry[] = [];
    const dropped: string[] = [];
    let whileDropping = () => {};
    const tokenMaker = fakeTokenMaker();
    const checks = fakeChecks();
    const page = startPasskeysPage(
      {
        passkeys: { id: "mcp.example.com", origin: ORIGIN, name: "A server" },
        serverUrl: SERVER,
        details: [],
      },
      {
        kept,
        publicUrl: PUBLIC_URL,
        browserUrl: null,
        version: VERSION,
        apps: {
          server: tokenMaker,
          connections,
          rows: appRows,
          connectionDays: 180,
        },
        people,
        file: fakeList(),
        fileIds: [],
        checks,
        drop: async (id) => {
          dropped.push(id);
          await null;
          whileDropping();
        },
        refresh: async () => undefined,
        random: randomBytes,
        now,
        log: { write: (entry) => logged.push(entry) },
      },
    );
    ends.push(() => {
      page.stop();
      database.close();
    });
    const browser = () => pageBrowser(page.answer, ORIGIN);
    const device = () => createAuthenticator(ORIGIN);

    /** As the script does with a link's address. */
    const openLink = (secret: string, using = browser()) =>
      postOpen(using, "/enroll/join", { secret });

    /** Someone new, by a link, with a browser and a device of their own. */
    const join_ = async (what: LinkFor, name = "Alex") => {
      const using = browser();
      const theirs = device();
      const { secret } = kept.links.make(what);
      const shown = await openLink(secret, using);
      const answer = await answerWith(using, shown, theirs, { name });
      const account = kept.accounts.all().at(-1);
      // Its forms have the token that the next one sends.
      await using.get("/enroll");
      if (answer.status !== 200 || account === undefined) {
        throw new Error(`they didn't join: ${answer.body}`);
      }
      return {
        browser: using,
        device: theirs,
        codes: codesIn(answer),
        answer,
        id: account.personId,
        account,
      };
    };
    const firstAdmin = () => join_({ kind: "first-admin" });
    const invited = (madeBy: string, name = "Sam") =>
      join_({ kind: "invitation", name, madeBy }, name);

    const signIn = async (
      theirs: Authenticator,
      using = browser(),
      twist?: Twist,
    ) => {
      const shown = await using.get("/enroll/sign-in");
      const answer = await answerWith(using, shown, theirs, {}, twist);
      if (answer.status === 303) await using.get("/enroll");
      return { browser: using, answer };
    };

    return {
      ...kept,
      connections,
      people,
      tokenMaker,
      checks,
      logged,
      dropped,
      now,
      wait(ms: number) {
        at += ms;
      },
      browser,
      device,
      openLink,
      join: join_,
      firstAdmin,
      invited,
      signIn,
      codesLogged: () => logged.map(({ code }) => code),
      /** What happens while what someone has running is stopped. */
      duringDrop(work: () => void) {
        whileDropping = work;
      },
    };
  };
}
