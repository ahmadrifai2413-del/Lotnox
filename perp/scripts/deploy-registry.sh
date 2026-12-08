#!/usr/bin/env bash
set -euo pipefail
umask 077

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
if [[ "${1:-}" != --execute-approved || "$#" != 1 ]]; then
  echo 'Run the read-only preflight and obtain deployment approval before using --execute-approved.' >&2
  exit 2
fi

private_dir=${COMPUTE_MARKET_PRIVATE_DIR:-"$root/.tools/a2/private"}
buffer_keypair="$private_dir/deploy-buffer-keypair.json"
if [[ ! -e "$buffer_keypair" ]]; then
  solana-keygen new --silent --no-bip39-passphrase --outfile "$buffer_keypair" >/dev/null
fi
cd "$root"
if command -v node >/dev/null; then
  COMPUTE_MARKET_PRIVATE_DIR="$private_dir" node scripts/registry-devnet.mjs preflight --require-funding
elif command -v node.exe >/dev/null && command -v wslpath >/dev/null; then
  COMPUTE_MARKET_PRIVATE_DIR=$(wslpath -w "$private_dir") \
    WSLENV="${WSLENV:+$WSLENV:}COMPUTE_MARKET_PRIVATE_DIR/w:COMPUTE_MARKET_MAX_FUNDING_LAMPORTS/w:COMPUTE_MARKET_APPROVED_ELF_SHA256/w" \
    node.exe scripts/registry-devnet.mjs preflight --require-funding
else
  echo 'Node.js is required for Devnet preflight.' >&2
  exit 1
fi
artifact_bytes=$(wc -c < "$private_dir/compute_market.so")

solana --url https://api.devnet.solana.com --commitment finalized \
  --keypair "$private_dir/deployer-keypair.json" program deploy \
  --program-id "$private_dir/compute_market-keypair.json" \
  --upgrade-authority "$private_dir/deployer-keypair.json" \
  --buffer "$buffer_keypair" \
  --max-len "$artifact_bytes" \
  --with-compute-unit-price 0 \
  --max-sign-attempts 1 \
  --output json "$private_dir/compute_market.so"
