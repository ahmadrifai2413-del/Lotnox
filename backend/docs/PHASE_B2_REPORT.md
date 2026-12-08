# Lotnox Phase B2 results

**PM-1 acceptance is BLOCKED.** The local backend can prepare the five Devnet operations and validate their outcomes. No H100 market creation, liquidity deposit, purchase, resolution or claim was broadcast. There is no actual H100 pool quote, transaction fee, balance delta or signature to report.

## Checkout and baseline

The target is D:\Lotnox on dev/backend. The directory was empty at inspection. Remote main and dev/perp both pointed to 78a5e83ead64a32cdae7a2b8ee36ff3e687bcfef, and origin had no dev/backend branch. The checkout was cloned with sparse checkout for backend, and dev/backend was based on origin/main. The existing uncommitted B1 backend and byte-identical root PRD were restored from the earlier Codex checkout. The PRD SHA-256 is 0963b11ab209eaa0eba7f71d400fdb32c51233493682b4e79bf2c3810dfef50b.

The old B1 checkout has an unborn local branch. D:\Lotnox shares ancestry with the team's remote and is the checkout for future integration. Check remote refs again before any eventual commit or push. The root PRD and backend are untracked in this checkout. Nothing was staged, committed, merged or pushed. The sparse working tree contains neither sibling development directory.

Baseline verification passed lint, formatting, strict typecheck, build and all 37 B1 tests before B2 changes. The first offline install on D: lacked tarballs in that drive's pnpm store. The subsequent locked installation populated the store, and final frozen installation succeeded.

## Deliverables and results

| Component                             | Status                                                       | Evidence                                                                                                                                                                                                                                                                                                        |
| ------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared Integration Contract v1.0      | PASS locally                                                 | Existing wire schemas and B1 fixtures preserved. New B2 prediction routes return the v1 envelopes. Devnet and mock capabilities stay separate.                                                                                                                                                                  |
| SDK and program                       | PASS for read-only deployment checks                         | SDK 0.2.0, web3.js 1.98.4, spl-token 0.4.14 and Anchor core 1.0.1. Public Devnet verified the executable program, initialized six-decimal mint and DAO recipient at finalized slot 530750039.                                                                                                                   |
| Frozen specification                  | PASS locally; live freeze pending                            | Three predetermined synthetic samples yield a mean of 3.90 USD/GPU-hour and YES against the 3.80 threshold. The run-specific UTC observations, dataset hash, resolver and expiry are frozen before market creation. Missing samples, changed hashes, unauthorized resolution and early resolution are rejected. |
| SDK instructions and quote accounting | PASS locally                                                 | Tests used the installed SDK binary account codec and composed legacy unsigned instructions. Injected simulation results exercised both buy directions, exact mint amount, 200 bps inclusive fee, separate fee transfers, min-out and a sufficient-collateral check.                                            |
| Rehearsal and recovery tools          | PASS locally                                                 | Preview, explicit approval digest, matching local signer, durable SQLite signature reservation, finalized metadata and state reconciliation, and identical-message retry. The public HTTP process returns unsigned messages.                                                                                    |
| Sponsor RPC and funded wallets        | BLOCKED                                                      | No sponsor endpoints were configured. The trader, resolver and LP public keys and funding budgets were unavailable. The wallet preflight reported BLOCKED.                                                                                                                                                      |
| Create, fund, buy, resolve and claim  | NOT EXECUTED                                                 | No approved transactions. Actual market address, pool, quote, signatures, fees and balance changes are null in the deployment evidence.                                                                                                                                                                         |
| Phase B3                              | Ready for local adapter integration; live acceptance pending | Stable exports are in src/prediction/index.ts. OpenAPI, fixtures, configuration and the operator sequence are documented. B3 implementation was outside this run.                                                                                                                                               |

The actual account verification and explicit empty evidence fields are in [deployment.json](../evidence/prediction/deployment.json). The prepared [synthetic sample template](../evidence/prediction/synthetic-template.json) has SHA-256 caf215e7bd79b7db444004a38165650bb912720c2aca6704123e1788ad02fb25 over its ordered samples. The actual UTC dataset hash is established by freeze. The market account itself contains pool state. The funds are held in its separate token vault.

## Commands and coverage

- Git inspection used status, branch, ls-remote, ls-tree and log. No remote write operation was used.
- `pnpm install --frozen-lockfile`, `pnpm peers check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm export:contract` succeeded. Formatting was checked with `pnpm format:check`.
- **55 tests passed across five files**, with zero failures and zero skips. The 37 B1 cases and 18 B2 cases include schema compatibility, RPC fallback, mock isolation, expiry at exactly 300 seconds, authority, hash and sampling rules, precision, SDK instruction construction, binary account validation, quote expiry, slippage, claim eligibility, duplicate submission and unknown confirmation. Injected RPC tests exercise SDK and storage integration locally. They do not establish an on-chain trade.
- `pnpm check:integration --public` succeeded. `pnpm check:integration`, `pnpm check:wallets` and the Devnet-mode `pnpm prediction preflight` reported missing prerequisites. No balance was inferred from a missing wallet.
- The pinned program requires end_ts strictly greater than now + 300 for creation. Its resolver requires the market authority and now at or after expiry. The winner's full token balance determines payout and both held outcomes are burned by claim. Source review and executable account checks do not prove deployed binary equivalence. [Pinned PREDICT instructions](https://github.com/sparkfun-labs/pm-amm/tree/b1dbaa7ac04665d6f0c4cb1fb3aef0c704c7283d/anchor/programs/pm_amm/src/instructions)

## Files created or updated relative to B1

- Prediction source additions under src/prediction/ include specification.ts, lifecycle.ts, simulation.ts, runtime.ts, index.ts and b2-fixtures.ts. Transaction additions are src/transaction/prediction-store.ts and reconcile.ts.
- Existing src/rpc/client.ts, src/app.ts and src/api/openapi.ts now support prediction reads, unsigned preparation and restricted CLI submission. The programmatic adapter never loads private keys.
- Added scripts/prediction.ts and tests/prediction-b2.test.ts. Updated scripts/export-contract.ts, tests/rpc.test.ts, package.json, .env.example, .gitignore and manifests/h100-predict.devnet.json.
- Updated README.md, docs/INTEGRATION_STATUS.md and docs/contract-v1/openapi.json. Added docs/PREDICTION_HANDOFF.md, this report, docs/contract-v1/prediction-fixtures.json and the two evidence files under evidence/prediction/.

## Live acceptance prerequisites

Set both sponsor URLs and the public addresses and budgets for three separate Devnet wallets. Check balances, obtain any required funding approval, and freeze the actual run against chain time. Submit each operation only after separate approval of the concrete preview. The handoff includes exact CLI commands and environment names. [Prediction handoff](PREDICTION_HANDOFF.md)
