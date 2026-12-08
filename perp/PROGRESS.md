# Developer A progress

## A+B integration

The integration build explicitly includes the generated JSON IDL. The clean package-consumer regression passed. `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build`, and `pnpm test` passed with 22 tests. `pnpm pack` included both public exports, declarations, and the registry manifest. The separate consumer installed and imported the archive.

`node scripts/registry-devnet.mjs read` verified the finalized registry at slot 530821475. It was paused with a stale `admin_test` reference from slot 530769260. SC-1 retained its finalized evidence. PERP-1, PERP-2 and PERP-3 remain blocked on verified H100 execution inputs and results. [Combined verification and evidence](../backend/docs/AB_INTEGRATION_REPORT.md)

## Demo publisher funding

- On 8 December 2026 WIB, the separately approved 500,000-lamport Devnet transfer from the deployer to the finalized oracle publisher landed at slot `530796721`. The charged fee was 5,000 lamports. Finalized wallet balances matched the receipt at slot `530796931`, with 1,647,418,050 lamports for the deployer and 500,000 lamports for the publisher. [Funding receipt and preflight evidence](evidence/oracle-demo-funding-devnet.json) · [Devnet transaction](https://explorer.solana.com/tx/2r8crrog2eDL7dDQp5WjEsWxNQqYJbqxfW3yyWjxBzokuo1qREw88MRwmFxiPztVgBR4cDTamLWCSgSae7nJQL7z?cluster=devnet)
- The unsigned `3.80 USD/GPU_HOUR` update at sequence `2` simulated successfully at slot `530797019` with a 5,000-lamport fee estimate. The on-chain sequence remains `1`, the market is paused, and the existing `admin_test` price is stale. After 20 updates at the estimated fee, the projected publisher balance is 400,000 lamports versus the observed 329,600-lamport rent-exempt minimum. A demo publication requires separate explicit approval and a fresh sequence and fee check.

## Phase A3

- Fetched `origin` and verified the clean A2 baseline `f7f7466dc1fb823898755123e6eb18988043ab31` on `dev/perp`. `origin/main` pointed to `78a5e83ead64a32cdae7a2b8ee36ff3e687bcfef`. Developer B's `origin/dev/backend` pointed to `db5656951fd195da24671563ddd19788eb244b93` on an independent branch.
- Published the built IDL as an SDK package subpath and preserved Shared Integration Contract v1.0 method signatures. The Devnet factory returns `INVALID_INPUT` for mock mode. A mock consumer remains B's responsibility. Valid blocked trading requests keep the documented typed errors and unknown values remain null.
- With Node 24.23.0 and pnpm 11.25.0, frozen install, dependency peer checks, strict typecheck and the full suite passed. All 21 TypeScript tests passed, including exact-decimal price handling, Clock boundaries, disappearing attested accounts, sanitized RPC failures, and in-memory oracle send and reconciliation cases.
- Rust 1.92.0 formatting passed. All 9 host tests and all 10 LiteSVM tests passed. LiteSVM ran the existing approved sBPFv3 ELF against local accounts. Package and SDK changes do not require a program redeployment.
- Rechecked the approved 329,136-byte ELF against finalized ProgramData and both A2 transaction signatures at finalized slot `530790463`. At slot `530790344`, Config version was 1 and distinct admin and publisher identities matched A2. Sequence `1` still held `3.50 USD/GPU_HOUR`, source `admin_test`. The market was paused and the 60-second price was stale. [Read-only Devnet evidence](evidence/registry-a3-devnet.json)
- The unsigned oracle-update preflight verified next sequence `2`, a 5,000-lamport fee, and a publisher balance of 0 lamports. It stopped before simulation or signing. Simulation and confirmation paths passed with in-memory fixtures, and the deployed instruction passed in LiteSVM. A live demo publication requires funded publisher fees and explicit approval. [Demo runbook](HANDOFF.md#demo-oracle-runbook)
- At finalized slot `530791535`, the read-only Percolator SDK 8.0.0 probe verified both executable programs and decoded the documented reference market and its 6-decimal legacy SPL mint. Its H100 market address and configuration remain unverified. [Read-only Devnet evidence](evidence/registry-a3-devnet.json)
- Packed `@compute-market/perp@0.1.0` and installed the 25-member tarball in an isolated consumer. The frozen reinstall, strict NodeNext declaration check, ESM and JSON IDL imports, mock rejection, blocked capability checks, and live registry read passed. The initial isolated install needed public npm access to populate its cache and reported an optional `utf-8-validate` peer warning from transitive `ws`. Node 24 ran the smoke test successfully. [Reproduction commands](README.md#isolated-package-smoke-test)
- The source and archive review excludes operator scripts and private deployment material from the consumer package. The remediated local keypair remains ignored with explicit owner and Local System permissions only.

| Gate | Result | Evidence and remaining work |
|---|---|---|
| SC-1 | PASS | Finalized custom registry deployment, initialization and price publication, exact ELF match, and verified SDK reads. |
| PERP-1 | BLOCKED | Obtain authorized H100 market access and verify collateral, units, oracle, liquidity, matcher and keeper. |
| PERP-2 | BLOCKED | Confirm an actual H100 long and verify fill, entry price and margin. |
| PERP-3 | BLOCKED | Verify execution-time no-flip and on-chain limit rules, then confirm a close and reconcile actual venue settlement. |

## Phase A2

- Revalidated the A1 baseline on `dev/perp` at `78a5e83ead64a32cdae7a2b8ee36ff3e687bcfef`. The fetched `main` and `dev/perp` refs both pointed to that commit. `git ls-remote --symref origin HEAD` advertised `dev/perp` as the default during inspection.
- Before source edits, reran the A1 baseline with Rust 1.92.0 and Node.js 24.23.0. Nine Rust tests and eight TypeScript tests passed. The fresh Percolator probe also verified the wrapper, matcher and reference market mint. [A2 venue evidence](evidence/percolator-a2.md)
- Provisioned official workspace-local Anchor CLI 0.32.1 and Agave 4.4.1, including `solana-keygen`, `solana-test-validator`, and its bundled `cargo-build-sbf` 4.5.0. Windows PATH lacked those tools and Rust. The existing Ubuntu WSL2 environment provided the isolated runtime. AVM was absent. [Registry security review](evidence/registry-a2-review.md)
- Derived the planned program ID and PDAs from the dedicated protected Devnet keys. The first Devnet read at finalized slot `530751593` found no program account and zero lamports at both wallet addresses. The SIMD-0500 feature account reported activation at slot `528768000`, so the new deployment requires sBPFv3. [Planned identity](manifests/h100-devnet.json)
- `anchor idl build` generated the IDL at the planned program ID with eight instructions and three accounts. The updated Rust host tests passed 9/9 and the strict TypeScript suite passed 13/13. Frozen package install, peer check, and package dry run passed. The package includes the generated IDL. The actual Devnet registry read returned `null`; the TypeScript schema and readiness tests use local RPC fixtures.
- Platform-tools v1.56 matched the official GitHub SHA-256 digest `afdad6e0672942b00d69fc51ebde0d182c9b9ed21e078357fcedb50f921dae2d`. Its Rust compiler reports `1.89.0-dev`. Use it with the Agave-bundled `cargo-build-sbf` 4.5.0 and build for `--arch v3`. [Official platform-tools release](https://github.com/anza-xyz/platform-tools/releases/tag/v1.56)
- The actual sBPFv3 build passed. LiteSVM executed all 10 integration tests successfully against the 329,136-byte ELF. [Build and test evidence](evidence/registry-a2-build.md)
- At finalized Devnet slot `530763731`, the deployer had 0 SOL and the executable and ProgramData accounts were absent. The retained rent estimate was 0.850331950 SOL, with a conservative funding budget of 1.718282025 Devnet SOL. [Deployment preflight](evidence/registry-a2-preflight.json)
- After the faucet credit, finalized preflight observed 2.5 Devnet SOL, unused deployment accounts and an active sBPFv3 gate. The updated funding bound was 1.700047625 SOL against the approved 2 SOL cap, including temporary buffer funding and a 0.001745 SOL maximum fee estimate. [Funded preflight](evidence/registry-a2-funded-preflight.json)
- Deployed at slot `530768832` and verified executable ownership, the ProgramData upgrade authority, and a byte-for-byte match to the approved ELF. Atomic setup finalized at slot `530769260`, creating Config, Market and Oracle and publishing `3500000` atoms at scale 6, source `admin_test`, sequence `1`, Unix timestamp `1796720133`. The registry remained paused. [Finalized receipts and decoded state](evidence/registry-a2-finalized.json)
- Reconciled 345 deployment transactions and one setup transaction. Total locked rent was 0.850331950 SOL, total fees were 0.001745000 SOL, and the remaining balance was 1.647923050 Devnet SOL. The deployment buffer closed. [Cost and balance evidence](evidence/registry-a2-finalized.json)
- After deployment, Rust formatting and 9 host tests, 10 LiteSVM ELF tests, TypeScript typecheck and 13 TypeScript tests passed. The public adapter read the real finalized PDAs and returned both attested signatures, `admin_test` provenance, and independent registry and venue availability. [Public adapter read](evidence/registry-a2-adapter-read.json)

| A2 gate | Acceptance | Remaining work |
|---|---|---|
| SC-1 | PASS | The SBF build and local tests passed, and the finalized deployment, atomic initialization, and on-chain price read are recorded. |
| PERP-1 | BLOCKED | Obtain legitimate H100 market access and verify collateral, units, oracle, matcher, LP and keeper configuration. |
| PERP-2 | BLOCKED | Obtain a real quote and verify a confirmed long with actual fill and margin after approval. |
| PERP-3 | BLOCKED | Prove no-flip execution with a user price limit, then confirm a close and reconcile on-chain PnL, fees, funding, and position size. |

## Phase A1 archive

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
