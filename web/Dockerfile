# Production DeepHost / VKE standalone image for shorted.com.au web frontend.
#
# Build from the repository root so monorepo assets (content/, docs/, proto/,
# api/, scripts/) are available during `next build` and runtime disk reads:
#   docker build --platform linux/amd64 -f web/Dockerfile -t registry.apps.deephost.benebsworth.com/<org>/shorted-web:<tag> .
#
# DeepHost runtime contract (docs/container-images.md):
#   - linux/amd64, non-root UID/GID 10001
#   - readOnlyRootFilesystem: true with writable /tmp
#   - listens on 0.0.0.0:${PORT:-8080}, health check on /api/version

FROM --platform=$BUILDPLATFORM node:26.13.1-slim AS builder
ARG TARGETARCH

ENV NEXT_TELEMETRY_DISABLED=1 \
    SKIP_ENV_VALIDATION=1

# Build-time public configuration baked into client bundles.
ARG NEXT_PUBLIC_API_URL=https://api.shorted.com.au
ARG NEXT_PUBLIC_SITE_URL=https://shorted.com.au
ARG NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT=https://api.shorted.com.au
ARG NEXT_PUBLIC_MARKET_DATA_API_URL=https://api.shorted.com.au
ARG NEXT_PUBLIC_CHAT_SERVICE_ENDPOINT=https://api.shorted.com.au
ARG NEXT_PUBLIC_FIREBASE_API_KEY=""
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=""
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID=""
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=""
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=""
ARG NEXT_PUBLIC_FIREBASE_APP_ID=""
ARG NEXT_PUBLIC_ALGOLIA_APP_ID=""
ARG NEXT_PUBLIC_ALGOLIA_SEARCH_KEY=""
ARG NEXT_PUBLIC_GA_ID=""
ARG NEXT_PUBLIC_GA_MEASUREMENT_ID=""
ARG NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN=""
ARG NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_MANUAL_ENABLED=""
ARG SHORTED_RELEASE_SHA=""
# A directory for the browser code's source maps, or empty for none (the source-maps stage below).
ARG SHORTED_SOURCE_MAPS_DIR=""

ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT=$NEXT_PUBLIC_SHORTS_SERVICE_ENDPOINT \
    NEXT_PUBLIC_MARKET_DATA_API_URL=$NEXT_PUBLIC_MARKET_DATA_API_URL \
    NEXT_PUBLIC_CHAT_SERVICE_ENDPOINT=$NEXT_PUBLIC_CHAT_SERVICE_ENDPOINT \
    NEXT_PUBLIC_FIREBASE_API_KEY=$NEXT_PUBLIC_FIREBASE_API_KEY \
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=$NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN \
    NEXT_PUBLIC_FIREBASE_PROJECT_ID=$NEXT_PUBLIC_FIREBASE_PROJECT_ID \
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=$NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET \
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=$NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID \
    NEXT_PUBLIC_FIREBASE_APP_ID=$NEXT_PUBLIC_FIREBASE_APP_ID \
    NEXT_PUBLIC_ALGOLIA_APP_ID=$NEXT_PUBLIC_ALGOLIA_APP_ID \
    NEXT_PUBLIC_ALGOLIA_SEARCH_KEY=$NEXT_PUBLIC_ALGOLIA_SEARCH_KEY \
    NEXT_PUBLIC_GA_ID=$NEXT_PUBLIC_GA_ID \
    NEXT_PUBLIC_GA_MEASUREMENT_ID=$NEXT_PUBLIC_GA_MEASUREMENT_ID \
    NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN=$NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_TOKEN \
    NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_MANUAL_ENABLED=$NEXT_PUBLIC_CLOUDFLARE_WEB_ANALYTICS_MANUAL_ENABLED \
    SHORTED_RELEASE_SHA=$SHORTED_RELEASE_SHA \
    SHORTED_SOURCE_MAPS_DIR=$SHORTED_SOURCE_MAPS_DIR

WORKDIR /repo

# Copy root & web manifests first for Docker layer caching.
COPY package*.json ./
COPY web/package*.json ./web/
RUN cd web && npm ci --legacy-peer-deps

# Copy monorepo inputs required by Next.js build and runtime disk loaders.
COPY content ./content
COPY docs ./docs
COPY proto ./proto
COPY api ./api
COPY scripts ./scripts
COPY web ./web

RUN cd web && npx next build

# The build gets no answer from the API, so the pages that refresh themselves are drawn without
# data. Leave them out: each is then drawn in full for its first visitor.
RUN node scripts/drop-refreshing-pages.mjs web/.next/standalone/web/.next

# When cross-building (e.g. Apple Silicon -> linux/amd64), swap host sharp native
# binaries in standalone output for the target architecture so /_next/image and
# compactSocialJpeg run natively on linux/amd64 without QEMU build emulation.
RUN if [ "$TARGETARCH" = "amd64" ] && [ "$(uname -m)" != "x86_64" ]; then \
      mkdir -p /tmp/sharp-x64 && cd /tmp/sharp-x64 && \
      npm init -y >/dev/null 2>&1 && \
      npm install --no-save --os=linux --cpu=x64 --libc=glibc sharp@0.33.5 && \
      for dir in /repo/web/.next/standalone/node_modules/@img /repo/web/.next/standalone/web/node_modules/@img; do \
        if [ -d "$dir" ]; then \
          rm -rf "$dir"/sharp-linux-arm64 "$dir"/sharp-libvips-linux-arm64; \
          cp -r /tmp/sharp-x64/node_modules/@img/sharp-linux-x64 "$dir"/; \
          cp -r /tmp/sharp-x64/node_modules/@img/sharp-libvips-linux-x64 "$dir"/; \
        fi; \
      done; \
      rm -rf /tmp/sharp-x64; \
    fi

# ---- Source maps ----
# Its own small image, for the release job alone: it sends this build's maps to Flaggr. It is never
# pushed, and the runtime image below has no maps. Built only with `--target source-maps`.
FROM --platform=$BUILDPLATFORM node:26.13.1-slim AS source-maps
COPY --from=builder /repo/scripts/upload-source-maps.mjs /repo/scripts/
COPY --from=builder /repo/web/src/config/source-maps.mjs /repo/web/src/config/
COPY --from=builder /source-maps /source-maps
USER node
CMD ["node", "/repo/scripts/upload-source-maps.mjs", "upload", "/source-maps"]

# ---- Runtime stage ----
FROM node:26.13.1-slim AS runner

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080 \
    KEEP_ALIVE_TIMEOUT=65000 \
    NODE_OPTIONS="--max-old-space-size=768"

WORKDIR /app

# Create UID/GID 10001 matching DeepHost's non-root container contract.
RUN groupadd --gid 10001 deephost && \
    useradd --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin deephost

# Copy Next.js standalone bundle (preserves monorepo web/ layout when traced from /repo).
COPY --from=builder --chown=10001:10001 /repo/web/.next/standalone ./
COPY --from=builder --chown=10001:10001 /repo/web/cache-handler.cjs ./web/cache-handler.cjs
COPY --from=builder --chown=10001:10001 /repo/web/.next/static ./web/.next/static
COPY --from=builder --chown=10001:10001 /repo/web/public ./web/public

# Runtime disk assets read by blog/docs/suburb-geometry/OG helpers.
COPY --from=builder --chown=10001:10001 /repo/content ./content
COPY --from=builder --chown=10001:10001 /repo/docs ./docs
COPY --from=builder --chown=10001:10001 /repo/api ./api

# Redirect Next.js ISR/image/route caches to writable /tmp for readOnlyRootFilesystem: true.
RUN rm -rf /app/web/.next/cache /app/web/.next/server/route-cache && \
    mkdir -p /app/web/.next/server && \
    ln -s /tmp/next-cache /app/web/.next/cache && \
    ln -s /tmp/next-route-cache /app/web/.next/server/route-cache

USER 10001:10001
EXPOSE 8080

# Standalone monorepo entrypoint; server.js serves from /app/web.
CMD ["sh", "-c", "mkdir -p /tmp/next-cache /tmp/next-route-cache && exec node /app/web/server.js"]
