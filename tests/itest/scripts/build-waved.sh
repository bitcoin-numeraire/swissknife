#!/usr/bin/env bash
set -euo pipefail
ITEST_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
docker build -t swissknife-itest-waved:v0.3.0 - < "${ITEST_DIR}/docker/waved.Dockerfile"
