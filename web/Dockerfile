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

FROM node:26.13.1-slim AS builder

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
    SHORTED_RELEASE_SHA=$SHORTED_RELEASE_SHA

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

# More than Node's default, which a small builder's memory sets too low for two looks.
RUN cd web && NODE_OPTIONS=--max-old-space-size=3584 npx next build

# ---- Runtime stage ----
FROM node:26.13.1-slim AS runner

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=8080 \
    NODE_OPTIONS="--max-old-space-size=384"

WORKDIR /app

# Create UID/GID 10001 matching DeepHost's non-root container contract.
RUN groupadd --gid 10001 deephost && \
    useradd --uid 10001 --gid 10001 --home-dir /tmp --shell /usr/sbin/nologin deephost

# Copy Next.js standalone bundle (preserves monorepo web/ layout when traced from /repo).
COPY --from=builder --chown=10001:10001 /repo/web/.next/standalone ./
COPY --from=builder --chown=10001:10001 /repo/web/.next/static ./web/.next/static
COPY --from=builder --chown=10001:10001 /repo/web/public ./web/public

# Runtime disk assets read by blog/docs/suburb-geometry/OG helpers.
COPY --from=builder --chown=10001:10001 /repo/content ./content
COPY --from=builder --chown=10001:10001 /repo/docs ./docs
COPY --from=builder --chown=10001:10001 /repo/api ./api

# Redirect Next.js ISR/image cache to writable /tmp for readOnlyRootFilesystem: true.
RUN rm -rf /app/web/.next/cache && ln -s /tmp/next-cache /app/web/.next/cache

USER 10001:10001
EXPOSE 8080

# Standalone monorepo entrypoint; server.js serves from /app/web.
CMD ["sh", "-c", "mkdir -p /tmp/next-cache && exec node /app/web/server.js"]
