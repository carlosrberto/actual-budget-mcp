// Two OIDC providers in containers, each with four people and two
// clients: one client is for this server, the other for some other
// service. They differ where it matters here:
//
// - Dex 2.46.1 puts the client's id in `aud` and has no other audience to
//   offer a client by itself; its `sub` is an encoding of the person's id
//   and the connector they came through; `/federated_claims` has both as
//   they are, for the scope `federated:id` (server/oauth2.go, `newIDToken`).
// - Keycloak 26.8.4 puts in `aud` what the client's mappers say, here this
//   server's address; its `sub` is the person's id. Its keys come with one
//   for encryption, which is never for signatures.
//
// Either gets one client more for the page where people enroll, when a test
// gives the page's address: public at Dex, with a secret at Keycloak, which
// also puts people's groups in its ID tokens. Dex's static people have no
// groups, but a verified address.

import { testcontainers } from "./testcontainers.js";

const DEX_IMAGE =
  "dexidp/dex:v2.46.1@sha256:65b72ca0f4b0bf6d4ada84ec21da8851782563404ac7b8f926923d27ceced9ab";
const KEYCLOAK_IMAGE =
  "quay.io/keycloak/keycloak:26.8.4@sha256:787cf57bff6f1b363a17e15bb87e08b9807159c67c22dc643cf794b740157504";

/**
 * How long a provider may take to be ready. Keycloak takes about 20
 * seconds on a quiet machine, and has taken over 3 minutes on a busy one.
 * Past it Testcontainers removes the container and says what it waited for
 * (11.14.0, build/wait-strategies/wait-for-container.js).
 */
const STARTUP_MS = 420_000;
/** For the hooks that start and stop one: longer, so that one speaks first. */
export const CONTAINER_HOOK_MS = STARTUP_MS + 120_000;

/** Where a client is sent back to; nothing listens there, the test reads it. */
export const CALLBACK_URL = "http://localhost:3118/callback";
/** The client this server is configured for, and one it isn't. */
export const CLIENT_ID = "actual-budget-mcp";
export const OTHER_CLIENT_ID = "other-service";

/** Everyone's password: Dex wants its bcrypt hash, and these are nobody. */
const PASSWORD = "password";
const PASSWORD_HASH =
  "$2a$10$2b2cU8CPhOTaGrs1HRQuAueS7JTT5ZHsHSzYiFPm1leZck7Mc8T4W";

/** The page's own client, for signing in to it (decision 0022). */
export const PAGE_CLIENT_ID = "enrollment-page";
/** Nobody's either: it is the same each run, for a realm that lives as long. */
export const PAGE_CLIENT_SECRET = "the page's own: secret";

/**
 * The people both providers know. The principals file has only the first two.
 * User P has several budgets on the page (test/e2e/page-budgets.ts).
 */
const PEOPLE = ["user-a", "user-b", "user-c", "admin-d", "user-p"] as const;
/**
 * What Dex calls user C, to see it shown as text. Keycloak takes no such
 * name.
 */
export const ODD_NAME = "<script>alert(1)</script>";

export type PersonName = (typeof PEOPLE)[number];

/** Whom Keycloak has in a group; user C is in none. */
export const ENROLLERS = "budgets";
export const ADMINS = "admins";
const GROUP_OF: Readonly<Partial<Record<PersonName, string>>> = {
  "user-a": ENROLLERS,
  "user-b": ENROLLERS,
  "admin-d": ADMINS,
  "user-p": ENROLLERS,
};

/** A person's id at the provider: invented, and the same each run. */
export const idOf = (name: PersonName) =>
  `00000000-0000-4000-8000-00000000000${PEOPLE.indexOf(name) + 1}`;
export const emailOf = (name: PersonName) => `${name}@example.com`;

export interface OidcProvider {
  readonly issuer: string;
  /** What a person types in its sign-in form, by the field's name. */
  form(name: PersonName): Readonly<Record<string, string>>;
  stop(): Promise<void>;
}

/** Dex, on a port chosen before it starts: its issuer is in its configuration. */
export async function startDex(
  port: number,
  pageCallback?: string,
): Promise<OidcProvider> {
  const issuer = `http://127.0.0.1:${port}/dex`;
  const { GenericContainer, Wait } = await testcontainers();
  const client = (id: string, callback = CALLBACK_URL) => ({
    id,
    name: id,
    public: true,
    redirectURIs: [callback],
  });
  const config = {
    issuer,
    storage: { type: "memory" },
    web: { http: "0.0.0.0:5556" },
    oauth2: { skipApprovalScreen: true },
    enablePasswordDB: true,
    staticClients: [
      client(CLIENT_ID),
      client(OTHER_CLIENT_ID),
      ...(pageCallback === undefined
        ? []
        : [client(PAGE_CLIENT_ID, pageCallback)]),
    ],
    staticPasswords: PEOPLE.map((name) => ({
      email: emailOf(name),
      hash: PASSWORD_HASH,
      username: name === "user-c" ? ODD_NAME : name,
      userID: idOf(name),
    })),
  };
  const container = await new GenericContainer(DEX_IMAGE)
    .withExposedPorts({ container: 5556, host: port })
    // YAML, of which JSON is a part.
    .withCopyContentToContainer([
      { content: JSON.stringify(config), target: "/etc/dex/test.yaml" },
    ])
    .withCommand(["dex", "serve", "/etc/dex/test.yaml"])
    .withWaitStrategy(
      Wait.forHttp("/dex/.well-known/openid-configuration", 5556),
    )
    .withStartupTimeout(STARTUP_MS)
    .start();
  return {
    issuer,
    form: (name) => ({ login: emailOf(name), password: PASSWORD }),
    stop: async () => {
      await container.stop();
    },
  };
}

/** Keycloak, whose tokens for CLIENT_ID are for `audience`. */
export async function startKeycloak(
  audience: string,
  pageCallback?: string,
): Promise<OidcProvider> {
  const { GenericContainer, Wait } = await testcontainers();
  const client = (id: string, protocolMappers: unknown[]) => ({
    clientId: id,
    publicClient: true,
    standardFlowEnabled: true,
    redirectUris: [CALLBACK_URL],
    protocolMappers,
  });
  const realm = {
    realm: "people",
    enabled: true,
    sslRequired: "none",
    clients: [
      client(CLIENT_ID, [
        {
          name: "audience",
          protocol: "openid-connect",
          protocolMapper: "oidc-audience-mapper",
          config: {
            "included.custom.audience": audience,
            "access.token.claim": "true",
            "id.token.claim": "false",
          },
        },
      ]),
      client(OTHER_CLIENT_ID, []),
      ...(pageCallback === undefined
        ? []
        : [
            {
              ...client(PAGE_CLIENT_ID, [
                {
                  name: "groups",
                  protocol: "openid-connect",
                  protocolMapper: "oidc-group-membership-mapper",
                  config: {
                    "claim.name": "groups",
                    "full.path": "false",
                    "id.token.claim": "true",
                  },
                },
              ]),
              publicClient: false,
              secret: PAGE_CLIENT_SECRET,
              redirectUris: [pageCallback],
            },
          ]),
    ],
    groups: [{ name: ENROLLERS }, { name: ADMINS }],
    users: PEOPLE.map((name) => ({
      id: idOf(name),
      username: name,
      enabled: true,
      email: emailOf(name),
      emailVerified: true,
      groups: GROUP_OF[name] === undefined ? [] : [`/${GROUP_OF[name]}`],
      firstName: "User",
      lastName: name.slice(-1).toUpperCase(),
      credentials: [{ type: "password", value: PASSWORD, temporary: false }],
    })),
  };
  const container = await new GenericContainer(KEYCLOAK_IMAGE)
    .withExposedPorts(8080)
    .withCopyContentToContainer([
      {
        content: JSON.stringify(realm),
        target: "/opt/keycloak/data/import/people-realm.json",
      },
    ])
    .withCommand(["start-dev", "--import-realm"])
    .withWaitStrategy(
      Wait.forHttp("/realms/people/.well-known/openid-configuration", 8080),
    )
    .withStartupTimeout(STARTUP_MS)
    .start();
  return {
    // Taken from the address it is asked at (start-dev has no hostname).
    issuer: `http://127.0.0.1:${container.getMappedPort(8080)}/realms/people`,
    form: (name) => ({ username: name, password: PASSWORD }),
    stop: async () => {
      await container.stop();
    },
  };
}
