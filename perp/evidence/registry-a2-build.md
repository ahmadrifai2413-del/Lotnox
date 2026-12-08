# Phase A2 registry verification

## Local build

The WSL2 Ubuntu build used host Rust 1.92.0, Anchor CLI 0.32.1, Agave 4.4.1, its bundled `cargo-build-sbf` 4.5.0, and Anza platform-tools v1.56. GitHub's published platform archive SHA-256 matched the assembled archive. Solana CLI, `solana-keygen`, and `solana-test-validator` all reported 4.4.1. Anchor was installed directly in the workspace. AVM was absent and was unnecessary for the pinned binary. The operator used Node.js 24.23.0 and pnpm 11.25.0 for TypeScript verification. [Platform release](https://github.com/anza-xyz/platform-tools/releases/tag/v1.56) · [Agave release](https://github.com/anza-xyz/agave/releases/tag/v4.4.1)

| Check | Actual result |
|---|---|
| `cargo fmt --all -- --check` and `cargo test --locked --offline --workspace --features host-tests` | Passed, 9 Rust host tests. |
| `anchor idl build -p compute_market -o ../src/generated/compute_market.json -- --locked` | Passed on host Rust 1.92.0. Generated eight instructions and three accounts with the dedicated public program ID. The TypeScript suite cross-checked the IDL, Anchor config, and manifest addresses. |
| `cargo build-sbf --arch v3 --tools-version v1.56 --sbf-out-dir <protected-local-directory> -- --locked` | Passed. `readelf` returned ELF64, Linux BPF, flags `0x3` and CPU version 3. Size **329,136 bytes**. SHA-256 `2cb68cdb37ccd40911f41ce8e9886042c24176eeda4a78c39565d42f25d97609`. The build warned that the existing `cdylib` plus `lib` declaration limits LTO. |
| `python3 -m unittest discover -s contracts/tests -p registry_sbf.py -v` | Passed, 10 tests on the actual ELF in LiteSVM via Solders 0.29.0. The suite covers initialization takeover, duplicates, wrong ownership, PDA or account substitution, market creation, mint checks, oracle signer and price bounds, replay, slot/time/freshness, pause and activation, checked overflow, and two-step authority transfers. The test runtime injects loader metadata, account fixtures and Clock values locally. |
| `pnpm install --frozen-lockfile --offline`, `pnpm peers check`, `pnpm typecheck`, `pnpm test` | Passed, 13 TypeScript tests. The actual generated Anchor client also built the four local setup instructions with the expected account and signer roles. |
| `npm pack --dry-run --ignore-scripts` | Passed. The package includes emitted JavaScript, declarations and the generated Anchor IDL. |
| Operator approval and funding gates | The deploy helper exited with status 2 without an execution flag. The initialization command also rejected an omitted flag. At slot `530764145` the guarded read-only preflight rejected the verified artifact's unfunded deployment payer before any signing or broadcast. |

## Read-only Devnet preflight

At finalized slot `530763731`, both executable and ProgramData accounts were absent. The dedicated deployer and publisher held 0 SOL. The exact local ELF produced a retained program and registry rent estimate of **0.850331950 Devnet SOL**. The conservative funding budget is **1.718282025 Devnet SOL**, including **0.847950075 SOL** of temporary buffer rent and a **0.020000000 SOL** fee reserve. Actual transaction fees will be recorded after an approved deployment. The real `read` command returned `null` before deployment. [Machine-readable preflight](registry-a2-preflight.json)

This was the initial preflight. The later funded preflight, deployment, and atomic initialization are recorded separately. [Funded preflight](registry-a2-funded-preflight.json) · [Finalized receipts](registry-a2-finalized.json)
