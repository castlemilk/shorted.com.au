#!/usr/bin/env bash
set -euo pipefail

npm ci --legacy-peer-deps
node scripts/playwright.mjs install --with-deps chromium
npm run test:visual
