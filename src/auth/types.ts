// What every auth mode is: a request's headers in, and out a person's
// id, a refusal, or "can't tell now". An auth mode is a module that
// makes an `Authenticator`; the transport and the pool know only this.
//
// A refusal and an outage are kept apart, so a client can tell a bad
// credential (401) from a server that can't check one (503).

/** A request's headers, each with every value it was sent with, by lowercase name. */
export type RequestHeaders = Readonly<
  Record<string, readonly string[] | undefined>
>;

export type Authentication =
  | { readonly kind: "person"; readonly principalId: string }
  | {
      readonly kind: "refused";
      /** Why, for the log only: the client isn't told which. */
      readonly code: string;
      /** The `WWW-Authenticate` value to answer a 401 with. */
      readonly challenge: string;
    }
  | {
      /** Known, but not allowed this: a 403. */
      readonly kind: "forbidden";
      readonly code: string;
      /** OAuth's `insufficient_scope` has one; a mode without scopes doesn't. */
      readonly challenge?: string;
    }
  | { readonly kind: "unavailable"; readonly code: string };

export interface Authenticator {
  /** Never rejects, and never says anything of the credential it saw. */
  authenticate(headers: RequestHeaders): Promise<Authentication>;
}

/** An auth mode as the HTTP transport uses it. */
export interface HttpAuth {
  readonly authenticator: Authenticator;
  /**
   * JSON documents the mode publishes, by path, to anyone: how OAuth's
   * clients find where to sign in (RFC 9728).
   */
  readonly publicDocuments: ReadonlyMap<string, unknown>;
  /**
   * Looks, once the server listens, for what would refuse everyone but
   * may mend itself; never rejects. A wrong setting refuses to start.
   */
  warnAtStart?(): Promise<{
    readonly code: string;
    readonly message: string;
  } | null>;
}
