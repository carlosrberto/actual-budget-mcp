// The page where people enroll, with Keycloak: the page's client has a
// secret, and who may is by a group.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe } from "vitest";
import { ENROLL_ENV } from "../../src/enrollment/variables.js";
import { createCleanup } from "../harness/cleanup.js";
import {
  ADMINS,
  CONTAINER_HOOK_MS,
  ENROLLERS,
  PAGE_CLIENT_SECRET,
  startKeycloak,
} from "../harness/oidc-providers.js";
import { tempRoot } from "./helpers.js";
import { type PageServer, startPageServer } from "./page.js";
import { itAdministers } from "./page-admin.js";
import { itEnrollsPeople } from "./page-enroll.js";
import { itSignsPeopleIn } from "./page-sign-in.js";

let page: PageServer;
const cleanup = createCleanup();

beforeAll(async () => {
  const secretPath = join(await tempRoot(), "client-secret");
  await writeFile(secretPath, `${PAGE_CLIENT_SECRET}\n`, { mode: 0o600 });
  page = await startPageServer(
    cleanup,
    ({ publicUrl, callback }) => startKeycloak(publicUrl, callback),
    () => ({
      [ENROLL_ENV.clientSecretFile]: secretPath,
      [ENROLL_ENV.allowed]: ENROLLERS,
      [ENROLL_ENV.admins]: ADMINS,
    }),
  );
}, CONTAINER_HOOK_MS);

afterAll(() => cleanup.stop(), CONTAINER_HOOK_MS);

describe("the page, signed in to at Keycloak", () => {
  itSignsPeopleIn(() => page);
  itEnrollsPeople(() => page, [PAGE_CLIENT_SECRET]);
  itAdministers(() => page);
});
