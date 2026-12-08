#!/usr/bin/env bash
set -euo pipefail

root=$(cd -- "$(dirname -- "$0")/.." && pwd)
private_dir=${COMPUTE_MARKET_PRIVATE_DIR:-"$root/.tools/a2/private"}
export SOLANA_PLATFORM_TOOLS_DIR=${SOLANA_PLATFORM_TOOLS_DIR:-"$root/.tools/a2/platform"}
program_keypair="$private_dir/compute_market-keypair.json"
idl="$root/src/generated/compute_market.json"
test -f "$program_keypair"
cd "$root/contracts"

COMPUTE_MARKET_PROGRAM_ID=$(solana-keygen pubkey "$program_keypair")
export COMPUTE_MARKET_PROGRAM_ID
configured_id=$(awk -F '"' '/^compute_market = / {print $2}' Anchor.toml)
if [[ "$COMPUTE_MARKET_PROGRAM_ID" != "$configured_id" ]]; then
  echo 'The program keypair does not match contracts/Anchor.toml.' >&2
  exit 1
fi

anchor_keypair="$root/contracts/target/deploy/compute_market-keypair.json"
mkdir -p -- "$(dirname -- "$anchor_keypair")"
if [[ ! -e "$anchor_keypair" ]]; then
  ln -s -- "$program_keypair" "$anchor_keypair"
fi
if [[ "$(solana-keygen pubkey "$anchor_keypair")" != "$configured_id" ]]; then
  echo 'The ignored Anchor target keypair differs from the dedicated program keypair.' >&2
  exit 1
fi

mkdir -p -- "$(dirname -- "$idl")"
RUSTUP_TOOLCHAIN=${RUSTUP_TOOLCHAIN:-1.92.0} anchor idl build -p compute_market -o "$idl" -- --locked
cargo build-sbf --arch v3 --tools-version v1.56 --sbf-out-dir "$private_dir" -- --locked
python3 - "$idl" "$COMPUTE_MARKET_PROGRAM_ID" "$private_dir/compute_market.so" <<'PY'
import json
import struct
import sys
from pathlib import Path

idl_path, expected, elf_path = sys.argv[1:]
if json.loads(Path(idl_path).read_text(encoding="utf-8"))["address"] != expected:
    raise SystemExit("Generated IDL address differs from the program keypair.")
elf = Path(elf_path).read_bytes()
if not elf.startswith(b"\x7fELF") or struct.unpack_from("<I", elf, 48)[0] != 3:
    raise SystemExit("Expected a little-endian sBPFv3 ELF.")
PY
