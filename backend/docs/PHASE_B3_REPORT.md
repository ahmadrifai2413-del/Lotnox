# Phase B3 verification report

8 December 2026. Developer B checkout `D:\Lotnox`, branch `dev/backend`, starting commit `db56569`. The working tree was clean before implementation. Read-only Git and GitHub checks confirmed remote dev/backend at db56569, main at 78a5e83, and open PR #1 from dev/backend to main. B3 extends the existing Fastify application and B2 SQLite journal. All source changes are under `backend/`.

| Gate                 | Result                                                                      | Evidence                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RISK-1               | PASS locally                                                                | For 300 GPU hours the initial and scenario bills were USD 1,050 and 1,290. Additional bill was 240, gross estimated PnL was 90, and the remaining gap before costs was 150. Unknown fees or funding yielded null net PnL and null remaining after costs. The calculator tests exercise signed funding, short exposure, precision, units, zero exposure and fee inclusion. |
| Shared contract v1.0 | PASS locally                                                                | Compared the TypeScript types and interface from PRD sections III and IV against the implementation using bidirectional compiler assignability. All 33 matched. Compared all 26 HTTP method/path pairs with exported OpenAPI. The runtime checks validate request bodies and success/error payloads.                                                                      |
| Frontend mock API    | PASS locally                                                                | The compiled loopback service answered the mock smoke exercise, including two quote-to-intent flows, recovery lookup and mock submission rejection. Swagger UI and the deterministic exchange export are available locally.                                                                                                                                               |
| Perp integration     | PASS for mock and injected adapter contract tests. Live integration BLOCKED | Tests exercise capability gating, oracle freshness, verified legacy preparation, exact signed-message matching and partial-fill reporting. A local verifier supplied the test fill. Developer A's package, reviewed instruction decoder and reconciliation evidence remain external prerequisites.                                                                        |
| PM-1                 | BLOCKED                                                                     | Public Devnet verified PREDICT program, mUSDC and DAO account at finalized slot 530799332. Sponsor checks and funded-role preflight were blocked. The funded H100 pool quote, purchase, resolution and claim have no live transaction evidence.                                                                                                                           |
| TX-1                 | PASS for local lifecycle cases. Live verification BLOCKED                   | Locally signed transactions using an injected transport exercised durable pre-send reservation, duplicate requests, same-byte retry, verified failure, contradictory observations, state attribution, conservative expiry and restart recovery. The external Devnet operation was read-only.                                                                              |

## Baseline and checks

Node 24.16.0 and repository-pinned pnpm 11.25.0 ran from `backend/`. The launcher at the repository root reported 12.26.0. B1/B2 had 55 passing tests in five files. Frozen install, peers, lint, strict typecheck, build and export passed at baseline. Baseline formatting failed on the workspace YAML and three portable bigint vendor files. Fastify 5.12.8 emitted FSTDEP023 for the top-level logging option.

Final suite: **75 tests passed in seven files**. The original 55 cases are included. One B1 assertion now expects HTTP 400 for a malformed request to the implemented relay; B1 previously expected 404 for its absent route. The runtime uses PREDICT SDK 0.2.0 and web3.js 1.98.4. The existing pnpm lockfile includes the pinned Swagger UI dependency. Its optional telemetry installer is disabled.

From `backend/`, the frozen install, peer compatibility check, lint, formatting, strict typecheck, tests, build and contract export passed. To reproduce:

```powershell
pnpm install --frozen-lockfile
pnpm peers check
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build
pnpm export:contract
$env:MODE = 'mock'
pnpm start
```

Run `pnpm smoke` in a second terminal. Its 14 exchanges check liveness, readiness, capabilities, both markets, the calculator, perp quote/open, prediction quote/buy, intent lookup, mock submit rejection, missing quote and RPC denial. It also checks the local Swagger entry point. The client checks the mode and wire schemas. This exercise uses local synthetic fixtures. A separate loopback run against both compiled application modes checked all Swagger assets, blocked Devnet perpetual and prediction reads, and JSON-RPC error behavior. An authorization-header marker and a test payload marker were absent from captured request logs. Two consecutive exports produced identical SHA-256 hashes for all five JSON artifacts.

`pnpm check:integration --public` succeeded on public Devnet. The separate height read was 517841618. `pnpm check:integration`, `pnpm check:wallets` and Devnet-mode `pnpm prediction preflight` reported missing prerequisites. Neither sponsor had a configured URL. The latter command found zero configured providers out of two.

## Endpoint inventory

| Method | Path                                     | Success data or behavior |
| ------ | ---------------------------------------- | ------------------------ |
| GET    | /health                                  | Liveness                 |
| GET    | /ready                                   | Per-feature readiness    |
| GET    | /openapi.json                            | OpenAPI 3.1              |
| GET    | /v1/capabilities                         | Capabilities             |
| POST   | /v1/rpc                                  | Restricted JSON-RPC 2.0  |
| GET    | /v1/perp/market                          | MarketInfo               |
| GET    | /v1/perp/oracle                          | OraclePrice              |
| GET    | /v1/perp/registry                        | RegistryInfo or null     |
| GET    | /v1/perp/collateral/:wallet              | CollateralInfo           |
| POST   | /v1/perp/quote                           | PerpQuoteResponse        |
| POST   | /v1/perp/open                            | PreparedIntent           |
| POST   | /v1/perp/close                           | PreparedIntent           |
| POST   | /v1/perp/deposit                         | PreparedIntent           |
| POST   | /v1/perp/withdraw                        | PreparedIntent           |
| GET    | /v1/perp/positions/:wallet               | PositionSnapshot or null |
| GET    | /v1/perp/settlements/:signature?wallet=… | Settlement or null       |
| GET    | /v1/prediction/markets                   | PredictionMarket array   |
| GET    | /v1/prediction/markets/:marketId         | PredictionMarket         |
| POST   | /v1/prediction/quote                     | PredictionQuote          |
| POST   | /v1/prediction/buy                       | PreparedIntent           |
| GET    | /v1/prediction/positions/:wallet         | PredictionPosition array |
| POST   | /v1/prediction/claim                     | PreparedIntent           |
| POST   | /v1/calculator/hedge                     | HedgeResult              |
| POST   | /v1/transactions/submit                  | TransactionObservation   |
| GET    | /v1/transactions/:signature              | TransactionObservation   |
| GET    | /v1/transaction-intents/:intentId        | TransactionObservation   |

`GET /docs` serves Swagger UI and its local static assets. The [frontend handoff](../HANDOFF.md) includes startup, mock examples, wallet rejection, status polling, refresh recovery and the A integration procedure. The [architecture](ARCHITECTURE.md) describes storage ownership and reconciliation.

## Findings and fixes

- Fastify's route registration order left route-specific rate limiting inactive. Registering the routes after the plugin now enforces the 15-per-minute relay/submit limit. A regression test exercises the actual HTTP 429 response. The logging option now uses Fastify's supported LogController.
- B2's journal stored quotes without a capacity limit and keyed pending requests narrowly. B3 bounds quotes, persists approved terms and timestamps, binds a quote to one public intent, and checks pending signed work across the wallet and market. The SQLite migration test retains a B2 unknown record and blocks competing preparation.
- A message can be finalized while the business result remains uncertain. The lifecycle now matches receipt bytes and signer, checks contradictions and matches token-account indices to the intended wallet's associated accounts. Unavailable or conflicting evidence preserves unknown. A successful simulation supplies a quote or preflight result only.
- Request IDs, the expected message hash, signer, payer, network, program/account set, original blockhash and signature survive restart. Public lookup exposes only the shared observation. Same-byte retry requires revalidation and an atomic lease. Only an adequately evidenced expiration or failure releases the replacement-signature flag.
- Tests exercise changed or expired quote terms, wrong-wallet lookup, an excessive prediction debit, modified signed bytes, extra signer, fee payer, program/account restrictions and unsupported v0. Tests also cover CORS, JSON-RPC method and parameter restrictions, body limits, wrong genesis, fallback and sanitized upstream errors. The ignored database, keypair and local environment paths were checked with Git.

## Change inventory

| Area                            | Files                                                                                                                                                                                      |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Application and wire contract   | src/app.ts, src/config/env.ts, src/api/contracts.ts, src/api/openapi.ts, src/api/requests.ts, src/api/docs.ts                                                                              |
| Market services                 | src/perp/mock.ts, src/perp/boundary.ts, src/perp/service.ts, src/prediction/fixtures.ts, src/prediction/runtime.ts, src/prediction/service.ts                                              |
| RPC, intents and recovery       | src/rpc/client.ts, src/transaction/prediction-store.ts, src/transaction/message.ts, src/transaction/public.ts, src/transaction/receipt.ts, src/transaction/reconcile.ts                    |
| Verification and export         | scripts/export-contract.ts, scripts/api-examples.ts, scripts/smoke.ts, tests/api.test.ts, tests/calculator.test.ts, tests/rpc.test.ts, tests/b3-api.test.ts, tests/b3-transactions.test.ts |
| Package and baseline formatting | package.json, pnpm-lock.yaml, pnpm-workspace.yaml, vendor/bigint-buffer-js/{README.md,index.cjs,package.json}                                                                              |
| Configuration and handoff       | .env.example, AGENTS.md, README.md, HANDOFF.md, docs/{ARCHITECTURE,INTEGRATION_STATUS,PREDICTION_HANDOFF,PHASE_B3_REPORT}.md                                                               |
| Contract artifacts              | docs/contract-v1/{openapi,schemas,api-examples}.json. Existing B1/B2 market and prediction fixtures remain available.                                                                      |

## Remaining integration work

1. F can start the mock service now, import OpenAPI and compare its client against the exported exchanges. The test wallet can exercise long/open, safe close and prediction buy. Claim UI states have deterministic fixtures.
2. A and B must review the built adapter and Devnet deployment manifest, exercise the action-specific instruction and effects verifiers, and confirm non-reversal at the venue before enabling safe close. Registry linkage needs on-chain evidence. The current backend declines v0 transactions pending lookup-table verification.
3. Configure both sponsor URLs and the public trader, LP and resolver addresses and budgets. Run the read-only checks. Preserve the frozen run directory and journal. Use separate operator approval for funding and each external lifecycle action. Collect real pool quotes, signatures, fees, balances and final state to evaluate PM-1 and live TX-1.
4. Busy wallets or providers with incomplete history can exceed the bounded non-execution proof. Those intents require continued reconciliation or operator evidence. A lost signed byte string cannot be reconstructed by the public backend. Pre-B3 CLI records retain their original CLI recovery workflow.

At handoff the branch still points to `db56569`. The working tree contains 29 modified tracked files and 14 new files, all unstaged. B3 edits are local and uncommitted. The shared PRD and sibling developer directories have no working-tree changes.
