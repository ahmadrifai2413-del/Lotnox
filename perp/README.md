# Compute Market perp

Phase A2 deployed and initialized the custom registry on Solana Devnet. The package includes the registry client, generated Anchor IDL and local SBF integration suite. The H100 Percolator market is blocked pending verification of its venue accounts and execution rules. See [finalized registry evidence](evidence/registry-a2-finalized.json), [progress](PROGRESS.md), and [the A2 handoff](HANDOFF.md).

## Local build and verification

Use Node.js 24.23.0 and pnpm 11.25.0. Developer B/F toolchains were unavailable in this workspace, so the cross-team Node version remains to be confirmed.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm probe:devnet
```

The probe defaults to the public Devnet endpoint. Copy `.env.example` to `.env` to configure a Devnet HTTPS endpoint or optional public signer addresses. It checks genesis before reading any accounts, then verifies the pinned SDK program IDs, program accounts, reference market owner and layout, and legacy SPL mint. Money observed by the probe is emitted as canonical integer strings. The optional signer check reads fee balances. Key ownership and signing authority require separate verification. [Market manifest](manifests/h100-devnet.json) · [Recorded RPC observation](evidence/devnet-probe.json)

Rust host checks run from `contracts/` with Rust 1.92.0. The existing Ubuntu WSL2 environment ran the Rust checks. The Windows PATH had no Rust, Anchor, or Solana executables. `host-tests` selects a deterministic test identity and rejects SBF and IDL builds. [Anchor 0.32.1 toolchain notes](https://www.anchor-lang.com/docs/updates/release-notes/0-32-1)

```sh
cargo fmt --all -- --check
cargo test --locked --workspace --features host-tests
```

For the SBF build, make Anchor 0.32.1, Agave 4.4.1's `solana-keygen` and `cargo-build-sbf` 4.5.0 available in the same shell. `bash scripts/build-registry.sh` checks the dedicated keypair against `Anchor.toml`, regenerates `src/generated/compute_market.json`, and builds an sBPFv3 ELF using Anza platform-tools v1.56. The ignored key and default build output directory is `.tools/a2/private`. Use `COMPUTE_MARKET_PRIVATE_DIR` to select a different secure local directory. Run the SBF tests with Python and the pinned dependencies in `contracts/tests/requirements-sbf.txt`. The tests execute the compiled ELF and use only local accounts. [Anchor release](https://github.com/otter-sec/anchor/releases/tag/v0.32.1) · [Agave release](https://github.com/anza-xyz/agave/releases/tag/v4.4.1) · [Anza sBPF requirements](https://github.com/anza-xyz/cargo-build-sbf)

```sh
cd /mnt/c/trading_gpu/perp
export RUSTUP_HOME="$PWD/.tools/rustup" CARGO_HOME="$PWD/.tools/cargo"
export PATH="$PWD/.tools/a2/bin:$PWD/.tools/a2/agave/bin:$CARGO_HOME/bin:$PATH"
export PYTHONPATH="$PWD/.tools/a2/python"
bash scripts/build-registry.sh
python3 -m unittest discover -s contracts/tests -p 'registry_sbf.py' -v
```

Run the TypeScript build and read-only preflight from `perp/` with the pinned Node and pnpm toolchain.

```sh
pnpm build
node scripts/registry-devnet.mjs preflight
```

The deployment preflight is read-only. It checks Devnet genesis, runtime compatibility, public keys, account presence, wallet balances, the ELF, rents, and message fees. The first-deployment shell guard requires `COMPUTE_MARKET_MAX_FUNDING_LAMPORTS` and `COMPUTE_MARKET_APPROVED_ELF_SHA256` plus an explicit execution flag. The initialization script requires a separate approved execution flag. Both commands reject pre-existing target accounts. For the deployed registry, use `node scripts/registry-devnet.mjs verify-deployment` for the executable byte check and `node scripts/registry-devnet.mjs read` for the public account snapshot.

## Package boundary

Build the package with `pnpm build` before linking `file:../perp` from the backend. The package emits ESM and TypeScript declarations. Section III of Shared Integration Contract v1.0 defines its public methods and types.

```ts
import { createPerpAdapter, registryAvailability } from '@compute-market/perp';

const adapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://api.devnet.solana.com' });
const market = await adapter.getMarket('h100-perp');
const registry = await adapter.getRegistry('h100-perp');
const customRegistry = registryAvailability(registry);
```

`registryRpcUrl` is optional. The existing `{ mode: 'devnet' }` configuration retains the A1 behavior. With an RPC configured, the adapter checks Devnet genesis, reads finalized registry accounts and the Clock sysvar, and validates the executable, account owners, PDAs, IDL and price state. `getRegistry()` returns `null` while initialization is incomplete. Treat `RPC_UNAVAILABLE` and `INTEGRATION_BLOCKED` as registry read failures. Once readable, the registry is `degraded` while paused or stale and `ready` when active with a fresh reference. `getMarket()` and the venue price and trading methods retain their fail-closed behavior independently of registry availability. [Verified public adapter response](evidence/registry-a2-adapter-read.json)
