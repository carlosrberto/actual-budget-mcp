# The server as a container, over HTTP (docs/decisions/0013). How to run
# it: docs/container.md.
#
# The base image is pinned by version and digest, twice: Renovate moves
# both in one pull request, and src/node-version.test.ts checks that they
# are the Node that package.json pins. Everything that runs a command
# runs on the builder's own platform, so an image for another one needs
# no emulation: nothing installed is built or chosen per platform.
# better-sqlite3 13.2.0, the only native module, ships a binary for each
# in its package (prebuilds/) and picks one when it loads.

FROM node:26.15.1-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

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

# The base image's files, for the platform the image is for, without what
# the server never uses: npm, and the right of any program to run as its
# owner (setuid, setgid), which a user without privileges could use to
# get some. Changed here and copied whole, as a command can't run in the
# final stage without emulation.
FROM manifests AS system
COPY --from=base / /system/
RUN rm -r /system/usr/local/lib/node_modules /system/usr/local/include \
      /system/usr/local/bin/npm /system/usr/local/bin/npx \
      /system/usr/local/bin/docker-entrypoint.sh \
  && find /system -type f -perm /6000 -exec chmod ug-s {} +

FROM scratch
COPY --from=system /system/ /
ENV PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# The licenses: the server is MIT, and Actual's library has HyperFormula inside it,
# which is GPL (decision 0049).
LABEL org.opencontainers.image.title="actual-budget-mcp" \
      org.opencontainers.image.description="MCP server for Actual Budget: ask about your money, record payments and plan your month from Claude, ChatGPT and other AI apps." \
      org.opencontainers.image.source="https://github.com/carlosrberto/actual-budget-mcp" \
      org.opencontainers.image.licenses="MIT AND GPL-3.0-only"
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
# Node 26.15.1 says as text, in the log of JSON lines, that `node:sqlite` is
# experimental, when the page where people enroll is on (decision 0020).
ENTRYPOINT ["node", "--disable-warning=ExperimentalWarning", "/app/dist/index.js"]
