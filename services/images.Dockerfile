# syntax=docker/dockerfile:1.7
#
# ONE Go build for every Go image in the deploy.
#
# Every Go service used to carry its own three-stage Dockerfile with the same
# builder, so a deploy compiled the shared `services` module eight times (plus
# twice more through ko) on one runner — over an hour of serialized builds in
# which any single stalled slot blocked the release (2026-10-07). Here the
# `builder` stage compiles every binary once and each image is a thin final
# stage selected with `--target` (see /docker-bake.hcl, which emits the same
# image names Terraform and the VKE chart already use).
#
# Build context: `services`. Targets (one per image):
#   shorted-jobs, shorted-jobs-browser, shorts, chat-service,
#   house-price-collector, enrichment-processor, asx-discovery,
#   market-data-sync, market-data, weekly-report-generator
#
# Private module: github.com/skunkworq/stealth. CI passes a GitHub token as the
# `github_token` secret; a laptop can instead pass a local checkout as the
# `stealth` build context (`--set '*.contexts.stealth=../stealth'`).

# Where the final stages take their binaries from: the `builder` stage below
# (the default), or `prebuilt`, a build context holding out/<binary> that the
# deploy compiled on the runner with ./build-binaries.sh (docker-bake.hcl,
# GO_PREBUILT). With `prebuilt` the builder stage is not built at all.
ARG BINARIES=builder

FROM scratch AS stealth

FROM --platform=$BUILDPLATFORM golang:1.27.4 AS builder
ARG TARGETOS TARGETARCH
ENV GOTOOLCHAIN=auto GOWORK=off GOPRIVATE=github.com/skunkworq/* GONOSUMCHECK=github.com/skunkworq/*
WORKDIR /app

# Module files first so the download layer caches across source changes.
COPY go.mod go.sum ./
COPY jobs/go.mod jobs/go.sum ./jobs/
COPY asx-discovery/go.mod asx-discovery/go.sum ./asx-discovery/
COPY market-data-sync/go.mod market-data-sync/go.sum ./market-data-sync/

# The nested modules' pinned parent is for standalone builds. Both the
# download and compile layers must resolve it to this Docker build's checkout.
RUN --mount=type=cache,id=shorted-gomod,target=/go/pkg/mod \
    --mount=type=secret,id=github_token \
    --mount=type=bind,from=stealth,target=/stealth-src \
    if [ -f /run/secrets/github_token ]; then \
      git config --global url."https://x-access-token:$(cat /run/secrets/github_token)@github.com/skunkworq/".insteadOf "https://github.com/skunkworq/"; \
    elif [ -f /stealth-src/go.mod ]; then \
      cp -r /stealth-src /stealth && \
      go mod edit -replace github.com/skunkworq/stealth=/stealth && \
      go mod edit -replace github.com/skunkworq/stealth=/stealth ./jobs/go.mod && \
      cp go.mod /tmp/go.mod.stealth && \
      cp jobs/go.mod /tmp/jobs.go.mod.stealth; \
    fi && \
    go mod download && \
    (cd jobs && go mod download) && \
    for module in asx-discovery market-data-sync; do \
      (cd "$module" && go mod edit -replace github.com/castlemilk/shorted.com.au/services=.. && go mod download) || exit 1; \
    done && \
    rm -f ~/.gitconfig

COPY . .
RUN [ -f /tmp/go.mod.stealth ] && cp /tmp/go.mod.stealth go.mod || true
RUN [ -f /tmp/jobs.go.mod.stealth ] && cp /tmp/jobs.go.mod.stealth jobs/go.mod || true

# One compile, by the same script the deploy runs on its runner.
RUN --mount=type=cache,id=shorted-gomod,target=/go/pkg/mod \
    --mount=type=cache,id=shorted-gobuild,target=/root/.cache/go-build \
    GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH} ./build-binaries.sh /out

FROM ${BINARIES} AS binaries

# ---------------------------------------------------------------------------
# Shared runtime layers for the two Playwright images. Built once, reused by
# both targets; they do not depend on the Go sources so they cache for months.
# ---------------------------------------------------------------------------
FROM node:22.23.5-bookworm-slim AS legacy-playwright-node

FROM node:26.13.1-bookworm-slim AS playwright-base
RUN apt-get update && apt-get install -y \
    curl \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libatspi2.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libwayland-client0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    xdg-utils \
    && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
RUN mkdir -p /tmp/asx-downloads /root/.cache/ms-playwright-go && \
    chmod 777 /tmp/asx-downloads && \
    chmod 777 /root/.cache/ms-playwright-go
ENV DOWNLOAD_DIR=/tmp/asx-downloads

# ---------------------------------------------------------------------------
# Image targets. Names match the Artifact Registry repositories.
# ---------------------------------------------------------------------------

# shorted-jobs — the jobs monolith (`shorted <job>`), Cloud Run Jobs + VKE.
FROM gcr.io/distroless/static-debian12 AS shorted-jobs
COPY --from=binaries /out/shorted /shorted
ENTRYPOINT ["/shorted"]

# shorted-jobs-browser — the same binary with Chromium for the browser jobs.
FROM playwright-base AS shorted-jobs-browser
RUN PLAYWRIGHT_BROWSERS_PATH=/ms-playwright npx --yes playwright@1.61.1 install chromium \
    && { PLAYWRIGHT_BROWSERS_PATH=/ms-playwright npx --yes playwright@1.61.1 install-deps chromium || true; } \
    && rm -rf /root/.npm /root/.cache
# The playwright-go driver, baked in. Without it every run downloaded the
# driver (playwright-core from npm and Node.js from nodejs.org) at start-up,
# with no time limit: on the omega cluster the 20 Dec run hung there until all
# three 30-minute attempts ran out. The layout is the one playwright-go
# expects (<dir>/package/cli.js) with the image's own Node.js. 1.61.1 must
# match playwrightCliVersion in github.com/mxschmitt/playwright-go
# (services/jobs/go.mod); bump the three 1.61.1s here together with it.
RUN mkdir -p /opt/playwright-go && cd /tmp \
    && npm pack --silent playwright-core@1.61.1 \
    && tar -xzf playwright-core-1.61.1.tgz -C /opt/playwright-go \
    && rm -f playwright-core-1.61.1.tgz && rm -rf /root/.npm \
    && chmod -R a+rwX /opt/playwright-go \
    && node /opt/playwright-go/package/cli.js --version | grep -q '1.61.1'
ENV PLAYWRIGHT_DRIVER_PATH=/opt/playwright-go \
    PLAYWRIGHT_NODEJS_PATH=/usr/local/bin/node
# --link: the binary is a layer of its own that does not depend on the layers
# under it, so BuildKit does not have to download the 342 MB Chromium layer
# from the registry cache to add it. Without it, every deploy that changed any
# Go file spent about 3m50s of this batch on that download (the deploy line is
# slow in both directions), to place one file at a path Chromium never touches.
COPY --link --from=binaries /out/shorted /shorted
ENTRYPOINT ["/shorted"]

# shorts — the API (Connect-RPC + MCP). No Python: key metrics are refreshed by
# the `shorted key-metrics` job on VKE, not by a fork in this process.
FROM alpine:3.19 AS shorts
RUN apk --no-cache add ca-certificates
WORKDIR /root/
COPY --from=binaries /out/shorts-service .
EXPOSE 9091
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:9091/health || exit 1
CMD ["./shorts-service"]

# chat-service — Gemini chat backend.
FROM gcr.io/distroless/static-debian12:nonroot AS chat-service
COPY --from=binaries /out/chat-service /chat-service
EXPOSE 8080
ENTRYPOINT ["/chat-service"]

# house-price-collector — official housing ingest.
FROM gcr.io/distroless/static-debian12 AS house-price-collector
COPY --from=binaries /out/house-price-collector /house-price-collector
ENTRYPOINT ["/house-price-collector"]

# market-data / weekly-report-generator — previously built by ko. Same shape
# as ko's output: a static nonroot base and the binary under /ko-app.
FROM gcr.io/distroless/static-debian12:nonroot AS market-data
COPY --from=binaries /out/market-data /ko-app/market-data
ENTRYPOINT ["/ko-app/market-data"]

FROM gcr.io/distroless/static-debian12:nonroot AS weekly-report-generator
COPY --from=binaries /out/weekly-report-generator /ko-app/weekly-report-generator
ENTRYPOINT ["/ko-app/weekly-report-generator"]

# market-data-sync — legacy price sweep service (superseded by `shorted sync`).
FROM alpine:3.19 AS market-data-sync
RUN apk --no-cache add ca-certificates
WORKDIR /app
COPY --from=binaries /out/market-data-sync .
ENV PORT=8080
EXPOSE 8080
CMD ["./market-data-sync"]

# asx-discovery — legacy ASX discovery crawler (superseded by `shorted discovery`).
FROM playwright-base AS asx-discovery
# Use Node 22 for the older browser installer. The runtime image uses Node 26.
RUN --mount=type=bind,from=legacy-playwright-node,source=/usr/local/bin/node,target=/tmp/playwright-node/node \
    export PATH="/tmp/playwright-node:$PATH" \
    && npx --yes playwright@1.57.0 install chromium \
    && { npx --yes playwright@1.57.0 install-deps chromium || true; } \
    && rm -rf /root/.npm /root/.cache
# --link, for the same reason as shorted-jobs-browser. /app is the base's own
# WORKDIR, a real directory, which is what --link requires of the destination.
COPY --link --from=binaries /out/asx-discovery /app/asx-discovery
CMD ["./asx-discovery"]

# enrichment-processor — Go binary over a Python/ML runtime (rembg, easyocr).
FROM python:3.11-slim-bookworm AS enrichment-processor
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libgl1-mesa-glx \
    libglib2.0-0 \
    libpng-dev \
    libjpeg-dev \
    libfreetype6-dev \
    libcairo2 \
    libpangocairo-1.0-0 \
    libsm6 \
    libxext6 \
    libxrender-dev \
    g++ \
    git \
    wget \
    chromium \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libatspi2.0-0 \
    libcups2 \
    libdbus-1-3 \
    libdrm2 \
    libgbm1 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libwayland-client0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxkbcommon0 \
    libxrandr2 \
    && pip install --upgrade pip setuptools wheel \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /tmp/* \
    && rm -rf /var/tmp/*
WORKDIR /app
COPY enrichment-processor/requirements.txt ./
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
    torch>=2.0.0 torchvision>=0.15.0 \
    && pip cache purge
RUN pip install --no-cache-dir -r requirements.txt \
    && pip cache purge \
    && rm -rf /root/.cache/pip \
    && rm -rf /tmp/* \
    && rm -rf /var/tmp/*
RUN wget --tries=5 --waitretry=10 --timeout=60 --retry-connrefused \
    https://raw.githubusercontent.com/ChaoningZhang/MobileSAM/master/weights/mobile_sam.pt -O mobile_sam.pt \
    && rm -rf /tmp/* /var/tmp/*
RUN python -c "from rembg import remove; import numpy as np; from PIL import Image; remove(np.zeros((10,10,3), dtype=np.uint8))" \
    && rm -rf /tmp/* /var/tmp/* /root/.cache/*
RUN python -c "import easyocr; reader = easyocr.Reader(['en'])" \
    && rm -rf /tmp/* /var/tmp/* /root/.cache/*
# --link on both: each file is a layer of its own that does not depend on the
# layers under it, so BuildKit does not download the PyTorch, rembg and easyocr
# layers from the registry cache to add them. Without it this image took 6m13s
# of the 2026-12-05 04:00 deploy, nearly all of it that download. /app is this
# stage's WORKDIR, written out because --link wants a destination that is not
# resolved through the layers below.
COPY --link --from=binaries /out/enrichment-processor /app/enrichment-processor
COPY --link enrichment-processor/logo_processor.py /app/logo_processor.py
ENV PYTHONUNBUFFERED=1
ENV MOBILE_SAM_CHECKPOINT=/app/mobile_sam.pt
ENV CHROME_PATH=/usr/bin/chromium
ENV CHROMIUM_PATH=/usr/bin/chromium
CMD ["./enrichment-processor"]
