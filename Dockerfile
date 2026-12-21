# The server as a container, over HTTP (docs/decisions/0013). How to run
# it: README.md, "Running it as a container".
#
# The base image is pinned by digest, twice: Renovate moves both in one
# pull request. Everything that runs a command runs on the builder's own
# platform, so an image for another one needs no emulation: nothing
# installed is built or chosen per platform. better-sqlite3 13.2.0, the
# only native module, ships a binary for each in its package
# (prebuilds/) and picks one when it loads.

FROM --platform=$BUILDPLATFORM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS manifests
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# The pnpm that package.json pins: Node 26 comes without corepack.
RUN npm install --global "$(node -p 'require("./package.json").packageManager')"

FROM manifests AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build

FROM manifests AS production
RUN pnpm install --frozen-lockfile --prod
RUN mkdir /empty

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e
LABEL org.opencontainers.image.title="actual-budget-mcp" \
      org.opencontainers.image.description="A multi-person, read-only MCP server for Actual Budget" \
      org.opencontainers.image.source="https://github.com/carlosrberto/actual-budget-mcp"
ENV NODE_ENV=production \
    ACTUAL_HTTP_PORT=8080 \
    ACTUAL_HTTP_ADDRESS=0.0.0.0 \
    ACTUAL_PRINCIPALS_FILE=/config/principals.json \
    ACTUAL_TOKENS_FILE=/data/tokens.json
WORKDIR /app
# Root's, so the server can't change its own code.
COPY --from=production /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# The tokens file's folder belongs to the server's user, and so does a
# new named volume mounted there. It isn't declared a VOLUME: forgetting
# to mount one should lose the tokens with the container, not leave them
# in a volume nobody named.
COPY --from=production --chown=1000:1000 /empty /data
# The base image's `node` user, by number, so an orchestrator can check
# that it isn't root. Any other user works too.
USER 1000:1000
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD ["node", "/app/dist/index.js", "health"]
ENTRYPOINT ["node", "/app/dist/index.js"]
