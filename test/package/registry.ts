// A registry that has one package, the tarball under test, so that npx can
// be asked for it by its name before it is on npm. Only the package's
// scope is looked up here (`@scope:registry`, in npm's configuration); its
// dependencies come from npm's own registry, as for anyone.

import { createHash } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

export interface Manifest {
  readonly name: string;
  readonly version: string;
}

export interface Registry {
  /** The line of npm's configuration that has the scope looked up here. */
  readonly config: string;
  stop(): Promise<void>;
}

export async function startRegistry(
  file: string,
  manifest: Manifest,
): Promise<Registry> {
  const { name, version } = manifest;
  const data = readFileSync(file);
  const integrity = `sha512-${createHash("sha512").update(data).digest("base64")}`;
  let url = "";
  const server = createServer((request, response) => {
    // npm asks for `@scope%2fname`.
    const path = decodeURIComponent(request.url ?? "");
    if (path === "/package.tgz") {
      response.end(data);
    } else if (path === `/${name}`) {
      const dist = { tarball: `${url}/package.tgz`, integrity };
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          name,
          "dist-tags": { latest: version },
          versions: { [version]: { ...manifest, dist } },
        }),
      );
    } else {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The registry has no port");
  }
  url = `http://127.0.0.1:${address.port}`;
  return {
    config: `${name.split("/")[0]}:registry=${url}/\n`,
    stop: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}
