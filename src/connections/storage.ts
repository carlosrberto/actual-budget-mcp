// What oidc-provider keeps its things in: its `adapter`, an object for each
// of its models, over this layer's own rows and memory (decision 0054). The
// library isn't imported here, only its shape. What it stores isn't kept as
// it gives it, but as our connections; and it is given back what it would
// have stored, made from them.
//
// Read in oidc-provider 9.16.4:
// - lib/models/base_model.js: an adapter gets a token's or a code's own text
//   as its id, and an error it throws reaches the request;
// - lib/models/base_token.js and formats/jwt.js: an access token that is a
//   JWT is never stored;
// - lib/actions/grants/refresh_token.js: a token with `consumed` ends its
//   grant at once, so here one in its grace has none;
// - lib/actions/grants/authorization_code.js: a code is looked up, and later
//   consumed, with other work between: two requests can both find it unused,
//   so the second to consume it is refused here;
// - lib/helpers/revoke.js: a grant ends by `revokeByGrantId` on each model
//   and `destroy` on Grant's.
//
// The library's grant is our connection. It begins, in the database, only
// when the app turns in its code: until then it is in memory, with the code.

import type { AppFinder } from "./app-finder.js";
import { type App, returnHostOf } from "./apps.js";
import {
  type Connection,
  ConnectionGoneError,
  type Connections,
  hashOf,
} from "./connections.js";
import { createExpiring, type Expiring } from "./expiring.js";
import type { HeldWrites } from "./held-writes.js";
import { SIGNING_ALGORITHM } from "./signing-key.js";
import {
  CODE_S,
  type Lifetimes,
  RENEWAL_SCOPE,
  REQUEST_S,
  SCOPE,
  secondsOf,
} from "./terms.js";
import type { WaitingRequest } from "./waiting-requests.js";

type Payload = Record<string, unknown>;

/** One model's, as the library calls it. */
export interface ModelStore {
  upsert(id: string, payload: Payload, expiresIn: number): Promise<void>;
  find(id: string): Promise<Payload | undefined>;
  findByUserCode(userCode: string): Promise<undefined>;
  findByUid(uid: string): Promise<undefined>;
  destroy(id: string): Promise<void>;
  revokeByGrantId(grantId: string): Promise<void>;
  consume(id: string): Promise<void>;
}

/** What happened to a connection, for the log. */
export type ConnectionEvent = "connected" | "renewed" | "ended";

export interface StorageDeps {
  readonly connections: Pick<
    Connections,
    "find" | "findToken" | "begin" | "addToken" | "replaceToken" | "end"
  >;
  readonly apps: AppFinder;
  readonly held: HeldWrites;
  readonly lifetimes: Lifetimes;
  readonly now: () => Date;
  readonly told: (event: ConnectionEvent, personId: string) => void;
}

export interface Storage {
  /** The library's `adapter`: a factory, by the model's name. */
  storeOf(model: string): ModelStore;
  /**
   * A connection someone just allowed: it begins when its app turns in the
   * code that it is about to be given.
   */
  allow(connection: Connection): void;
  /** What someone answered to a request, until their browser comes back. */
  answer(request: WaitingRequest, result: Payload): void;
  /** Forgets those someone allowed and that haven't begun. */
  forget(personId: string): void;
  /** One that began, or was just allowed. */
  connectionOf(id: string): Connection | null;
  /** Ends it, with the writes of the request that it is done in. */
  end(connectionId: string): void;
}

/** A code is kept longer than it works, so that one used twice is seen. */
const KEEP_CODE_S = CODE_S * 10;
/** Of each thing in memory, at most. */
const MAX_WAITING = 1000;

interface KeptCode {
  readonly payload: Payload;
  /** When its app turned it in. */
  consumedAt: number | null;
}

/** A code already turned in: what the library says `invalid_grant` for. */
export class CodeUsedTwiceError extends Error {
  override readonly name = "CodeUsedTwiceError";
}

const nothing = async () => undefined;

/** For a model this server has no use for: looking finds nothing. */
const UNUSED: ModelStore = {
  upsert: async () => {
    throw new Error("nothing of this model is stored");
  },
  find: nothing,
  findByUserCode: nothing,
  findByUid: nothing,
  destroy: nothing,
  revokeByGrantId: nothing,
  consume: async () => {
    throw new Error("nothing of this model is stored");
  },
};

export function createStorage(deps: StorageDeps): Storage {
  const { connections, apps, held, lifetimes, now, told } = deps;
  const inMemory = <T>(lifeS: number): Expiring<T> =>
    createExpiring<T>({ lifeS, max: MAX_WAITING, now });
  /** Those that were answered: the rest wait in their browser. */
  const answered = inMemory<Payload>(REQUEST_S);
  const codes = inMemory<KeptCode>(KEEP_CODE_S);
  const allowed = inMemory<Connection>(KEEP_CODE_S);
  /**
   * By request, the refresh token it renews with: the library says which one
   * is used up, and then which one is new, and not that they go together.
   */
  const renewedWith = new WeakMap<object, string>();

  const connectionOf = (id: string) =>
    connections.find(id) ?? allowed.get(id) ?? null;

  /** Ends it wherever it is: one whose app has yet to come for it, too. */
  const end = (connectionId: string) => {
    allowed.delete(connectionId);
    const connection = connections.find(connectionId);
    let ended = false;
    held.write({
      change() {
        ended = connections.end(connectionId);
      },
      // The library ends one in several ways at once: told only once.
      after() {
        if (ended && connection !== null) told("ended", connection.personId);
      },
    });
  };

  const stores: Readonly<Record<string, Partial<ModelStore>>> = {
    Client: {
      async find(id) {
        // A request that holds its writes is one to `/token` or `/revoke`.
        const app =
          held.current() === null
            ? await apps.toConnect(id)
            : apps.connected(id);
        return app === null ? undefined : clientOf(app);
      },
    },

    // The page's session is the only one: the library's is made anew for
    // each answer, and forgotten.
    Session: { upsert: nothing },

    Interaction: {
      // It goes into the browser's cookie (authorization-server.ts, `url`).
      upsert: nothing,
      async find(id) {
        return answered.get(id);
      },
      async destroy(id) {
        answered.delete(id);
      },
    },

    AuthorizationCode: {
      async upsert(id, payload) {
        const { jti: _itself, ...rest } = payload;
        codes.set(hashOf(id), { payload: rest, consumedAt: null });
      },
      async find(id) {
        const code = codes.get(hashOf(id));
        if (code === undefined) return undefined;
        const { payload, consumedAt } = code;
        return {
          ...payload,
          jti: id,
          ...(consumedAt === null ? {} : { consumed: consumedAt }),
        };
      },
      async consume(id) {
        const code = codes.get(hashOf(id));
        if (code === undefined) throw new ConnectionGoneError();
        if (code.consumedAt !== null) {
          end(String(code.payload.grantId));
          throw new CodeUsedTwiceError();
        }
        code.consumedAt = secondsOf(now());
        held.onDrop(() => {
          code.consumedAt = null;
        });
      },
    },

    Grant: {
      async find(id) {
        const connection = connectionOf(id);
        return connection === null ? undefined : grantOf(connection, lifetimes);
      },
      async destroy(id) {
        end(id);
      },
    },

    RefreshToken: {
      async upsert(id, payload) {
        const connectionId = String(payload.grantId);
        const request = held.current();
        const replaces =
          request === null ? null : (renewedWith.get(request) ?? null);
        let event: ConnectionEvent = "renewed";
        let personId = "";
        held.write({
          change() {
            // One ended meanwhile is in neither place, and `addToken` throws.
            const first = allowed.get(connectionId);
            if (first !== undefined) {
              connections.begin(first);
              apps.keep(first.appId);
              event = "connected";
            }
            connections.addToken(id, connectionId, replaces);
            personId = connections.find(connectionId)?.personId ?? "";
          },
          after() {
            allowed.delete(connectionId);
            told(event, personId);
          },
        });
      },
      async find(id) {
        const token = connections.findToken(id);
        if (token === null) return undefined;
        const { connection, issuedAt, expiresAt, isSpent } = token;
        return {
          kind: "RefreshToken",
          jti: id,
          iat: issuedAt,
          exp: expiresAt,
          iiat: connection.beganAt,
          accountId: connection.personId,
          clientId: connection.appId,
          grantId: connection.id,
          gty: "authorization_code",
          scope: `${SCOPE} ${RENEWAL_SCOPE}`,
          resource: connection.resource,
          ...(isSpent ? { consumed: issuedAt } : {}),
        };
      },
      async consume(id) {
        const request = held.current();
        if (request !== null) renewedWith.set(request, id);
        held.write({ change: () => connections.replaceToken(id) });
      },
      // Each place that removes a token ends its whole connection next.
      destroy: nothing,
      async revokeByGrantId(grantId) {
        end(grantId);
      },
    },
  };

  return {
    storeOf: (model) => ({ ...UNUSED, ...stores[model] }),
    allow: (connection) => allowed.set(connection.id, connection),
    answer({ id, params, expiresAt }, result) {
      answered.set(id, {
        kind: "Interaction",
        jti: id,
        exp: expiresAt,
        params,
        trusted: [],
        result,
      });
    },
    forget(personId) {
      for (const [id, connection] of allowed.all()) {
        if (connection.personId === personId) allowed.delete(id);
      }
    },
    connectionOf,
    end,
  };
}

/** What the library would have stored for a grant. */
function grantOf(connection: Connection, { connectionS }: Lifetimes): Payload {
  return {
    kind: "Grant",
    jti: connection.id,
    iat: connection.beganAt,
    exp: connection.beganAt + connectionS,
    accountId: connection.personId,
    clientId: connection.appId,
    resources: { [connection.resource]: SCOPE },
    openid: { scope: RENEWAL_SCOPE },
  };
}

/**
 * An app as the library has a client. Each is `native`, which lets the port
 * of one on the person's computer differ, and nothing else. One with a secret
 * has its hash in the secret's place, which authorization-server.ts compares.
 */
function clientOf({ id, name, returnAddresses, secretHash }: App): Payload {
  return {
    client_id: id,
    client_name: name,
    redirect_uris: [...returnAddresses],
    application_type: "native",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    response_modes: ["query"],
    id_token_signed_response_alg: SIGNING_ALGORITHM,
    ...(secretHash === null
      ? { token_endpoint_auth_method: "none" }
      : {
          token_endpoint_auth_method: "client_secret_post",
          client_secret: secretHash,
        }),
  };
}

/** A connection as it will begin, for the app and the person who allows it. */
export function connectionFor(given: {
  readonly id: string;
  readonly person: { readonly id: string; readonly identity: string };
  readonly app: App;
  readonly returnAddress: string;
  readonly resource: string;
  readonly at: Date;
}): Connection {
  const { id, person, app, returnAddress, resource, at } = given;
  return {
    id,
    personId: person.id,
    identity: person.identity,
    appId: app.id,
    appName: app.name,
    returnHost: returnHostOf(returnAddress),
    resource,
    beganAt: secondsOf(at),
  };
}
