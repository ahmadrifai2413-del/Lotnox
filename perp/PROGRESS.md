# Phase A1 progress

Completed on 8 December 2026 WIB. Reviewed the full Developer A PRD and Shared Integration Contract v1.0 before implementation. The workspace started empty, with no Git metadata or Developer B/F files. All project changes are under `perp/`.

## Completed implementation

- Added the `compute_market` Anchor program. It initializes from the deployed upgrade authority, derives the H100 market and oracle PDAs, supports two-step rotation, registers a checked venue mapping, and enforces bounded, sequenced prices and activation freshness.
- Added the strict `@compute-market/perp` v1 package and lockfiles. The adapter reports blocked Devnet trading and unknown observations. The package exposes no signer, simulator, or transaction builder output in A1.
- Added a read-only Devnet probe, H100 manifest, and reproducible handoff. [Manifest](manifests/h100-devnet.json) · [Devnet observation](evidence/devnet-probe.json) · [Venue access](evidence/venue-access.md)

## Verification

| Check | Result |
|---|---|
| Node.js 24.23.0 and pnpm 11.25.0, frozen lockfile | Install passed. The dependency peer check passed. Native optional build scripts are disabled. The upstream SDK reports its JS bigint implementation is in use. |
| `pnpm typecheck` and `pnpm test` | Typecheck and build passed. 8 tests passed, 0 failed. Includes public exports, blocked operations, unsupported collateral, canonical inputs, cluster gating, owner checks, lossless lamports and sanitized errors. |
| `npm pack --dry-run --ignore-scripts` | Passed. ESM, declaration files, manifest, evidence, and handoff documents were listed. |
| Rust 1.92.0 in WSL, `cargo fmt --all -- --check` | Passed. |
| `cargo build --locked --offline --workspace --features host-tests` | Passed using the recorded lockfile. |
| `cargo test --locked --offline --workspace --features host-tests` | 9 tests passed, 0 failed. Covers compiled Anchor constraints for signer/PDA/owner on price updates, serialization sizes, role rotation, price validation, freshness, replay and overflow. Host tests use an isolated test identity. |
| Devnet RPC and venue identity | PASS at finalized slot `530737756`. Wrapper and matcher are executable under the upgradeable loader. Pinned SDK 8.0.0 agrees with their IDs and decoded the wrapper-owned reference market. The reference market's initialized legacy SPL mint has 6 decimals. |
| Anchor SBF build, generated IDL and local-validator tests | BLOCKED in this environment. `anchor`, `solana`, `solana-test-validator`, and `cargo-build-sbf` were absent. Host build and constraint tests completed independently. |

## Acceptance and Phase A2

| PRD gate | Status | Remaining work |
|---|---|---|
| SC-1 | BLOCKED | SBF build, Anchor runtime tests, generated IDL and client, and approved Devnet deploy/initialize/update/read evidence. No deployment program ID was selected. |
| PERP-1 | BLOCKED | Obtain a verified H100 market and access to setup. Verify H100 mint, price units, oracle/linkage, and matcher/keeper configuration. The playground redirects setup to a waitlist and its listing API returns HTTP 401. |
| PERP-2 | BLOCKED | Verify and fund distinct Devnet role wallets, establish liquidity and margin, and confirm a real long with actual size and margin evidence after approval. |
| PERP-3 | BLOCKED | Prove execution-time no-flip protection with user limit enforcement, then confirm and reconcile an actual close and settlement after approval. |

Phase A2 can start on the registry independently of venue access. Confirm the cross-team Node version before linking with B. External transactions, deployment, commits and pushes were not performed. [A2 handoff](HANDOFF.md)
