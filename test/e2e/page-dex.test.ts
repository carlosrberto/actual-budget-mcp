// The page where people enroll, with Dex: the page's client is a public
// one, and who may is by their verified address. A person is known by the
// id inside `federated_claims`, as at `/mcp`.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OIDC_ENV } from "../../src/auth/oidc-mode.js";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import { createCleanup } from "../harness/cleanup.js";
import {
  CLIENT_ID,
  CONTAINER_HOOK_MS,
  emailOf,
  startDex,
} from "../harness/oidc-providers.js";
import { freePort } from "./http.js";
import { type PageServer, signedIn, startPageServer } from "./page.js";
import { itAdministers } from "./page-admin.js";
import { itServesSeveralBudgets } from "./page-budgets.js";
import { itEnrollsPeople } from "./page-enroll.js";
import { itSignsPeopleIn } from "./page-sign-in.js";

let page: PageServer;
const cleanup = createCleanup();

beforeAll(async () => {
  const port = await freePort();
  page = await startPageServer(
    cleanup,
    ({ callback }) => startDex(port, callback),
    () => ({
      [OIDC_ENV.oidcAudience]: CLIENT_ID,
      [OIDC_ENV.oidcClaim]: "/federated_claims/user_id",
      [OIDC_ENV.oidcScopes]: "openid federated:id",
      [ENROLL_ENV.scopes]: "openid profile email federated:id",
      [ENROLL_ENV.claim]: "email",
      [ENROLL_ENV.allowed]: [
        emailOf("user-a"),
        emailOf("user-b"),
        emailOf("user-p"),
      ].join(", "),
      [ENROLL_ENV.admins]: emailOf("admin-d"),
    }),
  );
}, CONTAINER_HOOK_MS);

afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

describe("the page, signed in to at Dex", () => {
  itSignsPeopleIn(() => page);

  it("shows the name the provider gives as text", async () => {
    const { html } = (await signedIn(page, "user-c")).page;
    expect(html).toContain("&#60;script&#62;alert(1)");
    expect(html).not.toContain("<script>");
  });

  itEnrollsPeople(() => page, []);
  itAdministers(() => page);
  itServesSeveralBudgets(() => page);
});
