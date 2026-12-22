// The built server with the page's database: people whose rows the test
// writes are served beside those of the principals file, each their own
// budget, and stop being as soon as their row says so, with no restart.
// The provider is a small web server of the test's own.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SignJWT } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENV } from "../../src/config.js";
import { type Enrollment, personId } from "../../src/enrollment/people.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import {
  type SigningKey,
  signingKey,
} from "../../src/testing/oidc-provider.js";
import type { SeededPerson } from "../global-setup.js";
import { createCleanup } from "../harness/cleanup.js";
import { type PageFiles, pageFiles } from "./enrolled.js";
import { context } from "./helpers.js";
import { type HttpServer, startHttp } from "./http.js";
import { leakedSecrets, logLines, runToExit } from "./mcp.js";
import {
  askWith,
  lastCode,
  type OidcServer,
  startOidcServer,
  untouched,
} from "./oidc.js";

let web: Server;
let issuer: string;
let key: SigningKey;
let files: PageFiles;
let oidc: OidcServer;
let env: Record<string, string>;
const cleanup = createCleanup();

const settings = (): Record<string, string> => ({
  [OIDC_ENV.oidcIssuer]: issuer,
  [ENROLL_ENV.clientId]: "the-page",
  [ENROLL_ENV.allowed]: "budgets",
  [ENROLL_ENV.admins]: "admins",
  ...files.env,
});

beforeAll(async () => {
  key = await signingKey("one");
  web = createServer((request, response) => {
    const document = request.url?.endsWith("/keys")
      ? { keys: [key.jwk] }
      : { issuer, jwks_uri: `${issuer}/keys` };
    response.end(JSON.stringify(document));
  });
  await new Promise<void>((ready) => web.listen(0, "127.0.0.1", ready));
  issuer = `http://127.0.0.1:${(web.address() as AddressInfo).port}`;
  files = await pageFiles(context().serverUrl);
  // User A is in the principals file; user B enrolls.
  oidc = await cleanup.add(
    startOidcServer({ "user-a": "subject-a" }, async (publicUrl) => {
      env = { ...settings(), [OIDC_ENV.oidcPublicUrl]: publicUrl };
      return settings();
    }),
  );
});

afterAll(async () => {
  await cleanup.stop();
  await new Promise((closed) => web.close(closed));
});

const tokenOf = (sub: unknown) =>
  new SignJWT({ sub: sub as string, aud: oidc.publicUrl })
    .setIssuer(issuer)
    .setIssuedAt()
    .setExpirationTime("5m")
    .setProtectedHeader({ alg: key.alg, kid: key.kid })
    .sign(key.privateKey);

const who = (identity: string) => ({ issuer, claim: "sub", identity });
const B = "subject-b";
const ID_B = () => personId(who(B));

const enrollmentOf = (person: SeededPerson): Enrollment => ({
  label: "Someone",
  serverUrl: context().serverUrl,
  syncId: person.syncId,
  credential: {
    apiKey: person.apiKey,
    ...(person.encryptionPassword === undefined
      ? {}
      : { encryptionPassword: person.encryptionPassword }),
  },
});

const askAs = async (sub: string) => askWith(oidc, await tokenOf(sub));

/** Whether an answer has a person's accounts, and nobody else's. */
const isOf = (body: string, person: SeededPerson, other: SeededPerson) =>
  Object.values(person.accountIds).some((id) => body.includes(id)) &&
  !Object.values(other.accountIds).some((id) => body.includes(id));

async function isRefused(sub: string, status: number, code: string) {
  await untouched(oidc, async () => {
    expect((await askAs(sub)).status).toBe(status);
    expect(await lastCode(oidc.server)).toBe(code);
  });
}

describe("someone enrolled while the server runs", () => {
  it("is served at once, their own budget only, and so is the file's", async () => {
    const { userA, userB } = context();
    await isRefused(B, 403, "unknown-identity");
    files.withPeople((people) => people.enroll(who(B), enrollmentOf(userB)));
    const [a, b] = [await askAs("subject-a"), await askAs(B)];
    expect(isOf(a.body, userA, userB)).toBe(true);
    expect(isOf(b.body, userB, userA)).toBe(true);
    const served = logLines(oidc.server.stderr())
      .filter(({ event }) => event === "tool")
      .map(({ principal }) => principal);
    expect(served).toEqual(["user-a", ID_B()]);
  });

  it("is refused while disabled, and served again after", async () => {
    files.withPeople((people) => people.disable(ID_B()));
    await isRefused(B, 403, "person-disabled");
    files.withPeople((people) => people.enable(ID_B()));
    expect((await askAs(B)).status).toBe(200);
  });

  it("reads another budget once they picked another", async () => {
    const { userB, userD } = context();
    files.withPeople((people) => people.enroll(who(B), enrollmentOf(userD)));
    const { body } = await askAs(B);
    const idsOf = (person: SeededPerson) => Object.values(person.accountIds);
    expect(idsOf(userD).some((id) => body.includes(id))).toBe(true);
    expect(idsOf(userB).some((id) => body.includes(id))).toBe(false);
    files.withPeople((people) => people.enroll(who(B), enrollmentOf(userB)));
  });

  it("gets an error and no budget when their row was changed", async () => {
    const { userD } = context();
    files.withPeople((_, database) =>
      database.run("UPDATE people SET sync_id = :syncId", {
        syncId: userD.syncId,
      }),
    );
    const before = oidc.proxy.requests.length;
    const { body } = await askAs(B);
    expect(body).toContain('"isError":true');
    expect(oidc.proxy.requests.length).toBe(before);
    expect(logLines(oidc.server.stderr())).toContainEqual(
      expect.objectContaining({ code: "seal-broken", principal: ID_B() }),
    );
    files.withPeople((people) =>
      people.enroll(who(B), enrollmentOf(context().userB)),
    );
    expect((await askAs(B)).body).not.toContain('"isError":true');
  });

  it("isn't read by whoever their row is given to, though it was in use", async () => {
    const { userA, userB } = context();
    expect(isOf((await askAs(B)).body, userB, userA)).toBe(true);
    const give = (from: string, to: string) =>
      files.withPeople((_, database) =>
        database.run(
          "UPDATE people SET identity = :to WHERE identity = :from",
          { from, to },
        ),
      );
    expect(give(B, "subject-other")).toBe(1);
    await isRefused("subject-other", 403, "seal-broken");
    await isRefused(B, 403, "unknown-identity");
    give("subject-other", B);
    expect(isOf((await askAs(B)).body, userB, userA)).toBe(true);
  });

  it("is refused when they are in the file too; the others aren't", async () => {
    const { userB } = context();
    files.withPeople((people) =>
      people.enroll(who("subject-a"), enrollmentOf(userB)),
    );
    await isRefused("subject-a", 403, "ambiguous-identity");
    expect((await askAs(B)).status).toBe(200);
    files.withPeople((people) => people.remove(personId(who("subject-a"))));
    expect((await askAs("subject-a")).status).toBe(200);
  });

  it("is refused as soon as they are removed", async () => {
    files.withPeople((people) => people.remove(ID_B()));
    await isRefused(B, 403, "unknown-identity");
  });

  it("can't be told when the database can't be read; the file's are served", async () => {
    files.withPeople((_, database) =>
      database.run("ALTER TABLE people RENAME TO gone"),
    );
    await isRefused(B, 503, "enrollment-unreadable");
    expect((await askAs("subject-a")).status).toBe(200);
    files.withPeople((_, database) =>
      database.run("ALTER TABLE gone RENAME TO people"),
    );
    await isRefused(B, 403, "unknown-identity");
  });

  it("left no credential in the log", () => {
    const { userB, userD } = context();
    expect(
      leakedSecrets(oidc.server.stderr(), [
        userB.apiKey,
        userB.encryptionPassword ?? "?",
        userD.apiKey,
        userB.syncId,
        files.sealingKey,
        B,
      ]),
    ).toEqual([]);
  });
});

describe("another server with the same database", () => {
  const other = () => ({
    ...env,
    [ENV.authMode]: "oidc",
    [ENV.httpPort]: "1",
  });

  it("doesn't start, until the first was killed", async () => {
    const { code, stdout, stderr } = await runToExit(other());
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(logLines(stderr)).toEqual([
      expect.objectContaining({
        event: "start",
        outcome: "failed",
        message: expect.stringContaining("Another server has this database"),
      }),
    ]);
    oidc.server.child.kill("SIGKILL");
    await oidc.server.exited;
    // With no principals file, and nobody enrolled: it starts all the same.
    const port = new URL(oidc.publicUrl).port;
    const next: HttpServer = await cleanup.add(
      startHttp({ ...other(), [ENV.httpPort]: port }),
    );
    expect(logLines(next.stderr()).at(-1)).toMatchObject({ outcome: "ok" });
  });
});
