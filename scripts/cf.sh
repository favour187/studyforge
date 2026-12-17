#!/usr/bin/env bash
# Cloudflare CLI wrapper — sets Node 22 (wrangler needs >=22.19), a writable
# XDG_CONFIG_HOME (/home/user/.config is a root-owned file), and the account
# credentials, which are read from .cf.env (gitignored — never commit tokens).
#
# Usage:  bash scripts/cf.sh wrangler d1 execute ...
set -euo pipefail
export PATH="$HOME/.cache/node22/bin:$PATH"
export XDG_CONFIG_HOME="$HOME/.xdgconfig"
export CI=true

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -f "$ROOT/.cf.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/.cf.env"
  set +a
fi
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ] || [ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]; then
  echo "✗ CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID not set." >&2
  echo "  Create $ROOT/.cf.env with:" >&2
  echo "    CLOUDFLARE_API_TOKEN=..." >&2
  echo "    CLOUDFLARE_ACCOUNT_ID=..." >&2
  exit 1
fi
exec "$@"
