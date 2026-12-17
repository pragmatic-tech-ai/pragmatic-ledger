# syntax=docker/dockerfile:1
# pragmatic-ledger: the clients ledger (server on pragmatic-app-host, staff UI bundle, Paddle webhook listener).
# The image carries its component descriptor at /pragmatic/component.json and the descriptor's digest as the label
# ai.pragmatic-tech.component.digest. The label value must be known when the build starts, so the digest is computed
# first (`npm run component:digest`, or docker/build-image.sh) and passed as COMPONENT_DIGEST; the build emits the
# descriptor and refuses one that does not hash to it. Packages come from GitHub Packages: pass an .npmrc with the
# @pragmatic-tech-ai registry mapping and a read:packages token as the build secret `npmrc`. The repository's own
# .npmrc (which reads the CI_TOKEN env var) is kept out of the build context by .dockerignore, so the build authenticates
# only through that secret.
# Runs as uid 10001, writes nothing (works with a read-only root filesystem), listens on 8080 (mesh: staff UI, its
# API, the ledger internal API) and 8081 (public: the Paddle webhook alone).

ARG NODE_IMAGE=node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee

# Build once on the runner's platform: TypeScript and the UI bundle are architecture-independent.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
ARG COMPONENT_DIGEST
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/pragmatic-commerce-paddle/package.json packages/pragmatic-commerce-paddle/
COPY server/package.json server/
COPY ui/package.json ui/
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc,required=true \
    npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages/pragmatic-commerce-paddle/ packages/pragmatic-commerce-paddle/
COPY server/ server/
COPY ui/ ui/
RUN npm run build \
    && test -n "$COMPONENT_DIGEST" \
    && node server/dist/bin/pragmatic-ledger-component.js emit --out /component/component.json --digest "$COMPONENT_DIGEST"

# Production dependencies, installed for the target platform (the few native addons in the graph resolve their
# prebuilt binary for the image's architecture). No install script runs.
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/pragmatic-commerce-paddle/package.json packages/pragmatic-commerce-paddle/
COPY server/package.json server/
COPY ui/package.json ui/
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc,required=true \
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && mkdir -p server/node_modules \
    && find node_modules server/node_modules -type f \( -name '*.map' -o -name '*.tsbuildinfo' -o -name '*.md' \) -delete

FROM ${NODE_IMAGE}
ARG VERSION=dev
ARG COMPONENT_DIGEST
LABEL org.opencontainers.image.title="pragmatic-ledger" \
      org.opencontainers.image.description="The clients ledger: commercial record, Paddle billing, entitlement statements, staff UI" \
      org.opencontainers.image.source="https://github.com/pragmatic-tech-ai/pragmatic-ledger" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="UNLICENSED" \
      ai.pragmatic-tech.component.digest="${COMPONENT_DIGEST}"
ENV NODE_ENV=production
RUN groupadd --system --gid 10001 pragmatic && useradd --system --no-create-home --uid 10001 --gid 10001 pragmatic
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# Workspace installs do not always hoist every runtime dependency to the root node_modules; npm may place a
# server-only dependency (e.g. pragmatic-realm-custom, resolved by the daemon) under server/node_modules. Ship it
# too so the server resolves its imports regardless of hoisting. The deps stage always creates the directory, so
# this copy holds whatever npm nested there and is empty when everything hoisted.
COPY --from=deps /app/server/node_modules ./server/node_modules
COPY --from=build /src/package.json ./
COPY --from=build /src/packages/pragmatic-commerce-paddle/package.json ./packages/pragmatic-commerce-paddle/
COPY --from=build /src/packages/pragmatic-commerce-paddle/dist ./packages/pragmatic-commerce-paddle/dist
COPY --from=build /src/server/package.json ./server/
COPY --from=build /src/server/dist ./server/dist
COPY --from=build /src/ui/dist ./ui/dist
COPY --from=build /component/component.json /pragmatic/component.json
USER 10001:10001
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PRAGMATIC_LEDGER_PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server/dist/bin/pragmatic-ledgerd.js"]
