# Compute Market perp

Phase A3 prepares the finalized Solana Devnet registry for backend consumption. `@compute-market/perp` exposes the read-only registry client and generated Anchor IDL. Percolator trading remains blocked pending verified H100 venue access and execution rules. [Finalized registry evidence](evidence/registry-a2-finalized.json) · [Phase A3 evidence](evidence/registry-a3-devnet.json) · [Developer handoff](HANDOFF.md)

## Local build and verification

Use Node.js 24.23.0 and pnpm 11.25.0 for the standalone package and consumer checks.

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
# Run from the perp directory in your Linux or WSL shell.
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

Run `pnpm install --frozen-lockfile` and `pnpm build` in `perp/`. Developer B can then use `file:../perp` or `pnpm pack` and install `compute-market-perp-0.1.0.tgz`. The package emits ESM and TypeScript declarations for Shared Integration Contract v1.0 Section III. Use `@compute-market/perp/idl/compute_market.json` with `with { type: 'json' }` when an operator or integration test needs the Anchor IDL.

```ts
import { createPerpAdapter, registryAvailability } from '@compute-market/perp';

const adapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://api.devnet.solana.com' });
const market = await adapter.getMarket('h100-perp');
const registry = await adapter.getRegistry('h100-perp');
const customRegistry = registryAvailability(registry);
```

The optional `registryRpcUrl` accepts an HTTPS Devnet endpoint. Without it, `getRegistry()` returns `null`. With it, the adapter verifies Devnet genesis, executable identity, canonical PDAs, account owners, version and discriminators, distinct authorities, and the finalized Clock. It returns `null` for absent or incomplete pre-initialization state. Missing attested accounts or inconsistent state raise `INTEGRATION_BLOCKED`. RPC failures raise `RPC_UNAVAILABLE` with sanitized messages.

`registryAvailability(null)` is `blocked`. A paused market or stale reference is `degraded`. An active market with a fresh reference is `ready`. At age 60 seconds the deployed oracle still reports fresh. Beyond 60 seconds it reports stale. `getOraclePrice()` is the venue feed boundary. Read the test reference through `getRegistry().referencePrice` when the registry is available. The SDK accepts Devnet mode and returns `INVALID_INPUT` for `mode: 'mock'`. Developer B selects its own deterministic mock adapter explicitly. [Capability and method details](HANDOFF.md#backend-integration)

## Isolated package smoke test

Run from `perp/` in a shell with Node.js 24 and pnpm 11.25.0. The consumer installs only the tarball and the pinned TypeScript tools. It compiles the public declarations, tests blocked operations and mock rejection, and reads the finalized Devnet registry.

```sh
pnpm install --frozen-lockfile
pnpm build
consumer=$(mktemp -d)
pnpm pack --pack-destination "$consumer"
cp tests/consumer.mts "$consumer/"
cd "$consumer"
printf '%s\n' '{"name":"perp-smoke","private":true,"type":"module"}' > package.json
pnpm add ./compute-market-perp-0.1.0.tgz --ignore-scripts
pnpm add -D typescript@5.9.3 @types/node@24.10.1 --ignore-scripts
pnpm install --frozen-lockfile --ignore-scripts
pnpm exec tsc --module NodeNext --target ES2022 --strict --exactOptionalPropertyTypes --noUncheckedIndexedAccess --verbatimModuleSyntax --resolveJsonModule consumer.mts
pnpm exec node consumer.mjs
```

## Demo oracle

Run `node scripts/registry-devnet.mjs oracle-status` to read the public publisher balance and current observation. `node scripts/registry-devnet.mjs oracle-update 3.80` prepares and simulates an unsigned test price update when the publisher can pay the fee. For an authorized publication and recovery instructions, follow the [demo oracle runbook](HANDOFF.md#demo-oracle-runbook).
