// The `tokens` mode, as the configuration and the server see it.

import { ConfigError } from "../variables.js";
import type { AuthMode } from "./mode.js";
import { createTokenAuthenticator } from "./tokens.js";
import { type TokensAuthConfig, tokensFileProblem } from "./tokens-config.js";
import { parseTokensFile } from "./tokens-file.js";

export const TOKENS_ENV = { tokensFile: "ACTUAL_TOKENS_FILE" } as const;

export const TOKENS_MODE: AuthMode<TokensAuthConfig> = {
  name: "tokens",
  how: "by a token you made for them",
  page: "never",
  variables: [
    {
      name: TOKENS_ENV.tokensFile,
      required: true,
      what: "The path of the tokens file, which says whose each token is; made and changed with the `token` command. It holds hashes, never a token. No other mode reads it.",
      mayBeLeftSet: true,
    },
  ],
  configure({ map, readFileOf }) {
    const { path, text } = readFileOf(TOKENS_ENV.tokensFile);
    const ids = new Set(map.principals.map((principal) => principal.id));
    const problem = tokensFileProblem(text, ids);
    if (problem !== null) {
      throw new ConfigError(`${TOKENS_ENV.tokensFile} ${problem}`);
    }
    return { mode: "tokens", tokensFile: path };
  },
  create: ({ tokensFile }, { readFile }) => ({
    authenticator: createTokenAuthenticator(async () =>
      parseTokensFile(await readFile(tokensFile)),
    ),
    publicDocuments: new Map(),
  }),
};
