# Lotnox backend final handoff

The backend serves Shared Integration Contract v1.0 on branch `integration/mvp`. Use this handoff for API integration and the [manual Devnet guide](LIVE_TRADING_TEST_GUIDE.md) for operator rehearsals.

## Architecture and startup

Fastify publishes the v1 request and response schemas, Swagger, capabilities and the read-only JSON-RPC relay. The hedge calculator is independent of venue availability. Developer A's SDK provides the custom H100 registry read. The pinned PREDICT SDK builds instructions for the derived market, and OrbitFlare provides current finalized reads, simulation and submission. Public Solana Devnet provides independent read-only transaction evidence. The private prediction run directory stores the frozen specification and SQLite journal. Mock mode uses a separate journal and rejects signed submission.

Use Node 24.16+ within 24.x and pnpm 11.25.0. In PowerShell:

```powershell
Set-Location -LiteralPath 'C:\Users\ahmad\.codex\worktrees\integration-mvp\Lotnox'
Push-Location perp
pnpm install --frozen-lockfile
pnpm build
Pop-Location
Set-Location backend
pnpm install --frozen-lockfile
if (!(Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
pnpm build
pnpm start
```

The default API base is `http://127.0.0.1:4000`. Open [Swagger](http://127.0.0.1:4000/docs) or [OpenAPI JSON](http://127.0.0.1:4000/openapi.json).

| Local environment setting                                                                                            | Purpose                                                                                    |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `MODE=devnet` and `NETWORK=devnet`                                                                                   | Real Devnet reads and transaction gates                                                    |
| `ORBITFLARE_URL=https://devnet.rpc.orbitflare.com/?api_key=<license>`                                                | The sole sponsor endpoint. Enter the active Services license in the ignored `backend/.env` |
| `PORT=4000` and `FRONTEND_ORIGIN=http://localhost:3000`                                                              | Loopback port and exactly allowed frontend origin                                          |
| `PREDICTION_RUN_DIR`                                                                                                 | Private directory shared by the Devnet backend and operator CLI                            |
| `TRADER_ADDRESS`, `LP_ADDRESS` and `RESOLVER_ADDRESS`                                                                | The three configured public Devnet addresses                                               |
| `TRADER_MIN_LAMPORTS`, `LP_MIN_LAMPORTS`, `RESOLVER_MIN_LAMPORTS`, `TRADER_MIN_MUSDC_ATOMS` and `LP_MIN_MUSDC_ATOMS` | Planning balances for wallet preflight                                                     |

Set operator keypair paths only in the restricted CLI terminal. Keep the RPC credential, operator paths and SQLite journal out of frontend configuration and source control. For deterministic UI testing, stop the Devnet server, set `$env:MODE = 'mock'` and run `pnpm start`. Run `pnpm smoke` from a second terminal in `backend`.

## API inventory

The 26 OpenAPI paths are below. Swagger is served separately at `/docs`. A registered route can still return a capability or integration error.

| Method | Route                                              | Purpose                                                   |
| ------ | -------------------------------------------------- | --------------------------------------------------------- |
| GET    | `/health`                                          | Process liveness                                          |
| GET    | `/ready`                                           | Dependency and feature readiness                          |
| GET    | `/openapi.json`                                    | Current v1 OpenAPI document                               |
| GET    | `/v1/capabilities`                                 | Perpetual, prediction, registry, calculator and RPC flags |
| POST   | `/v1/rpc`                                          | Allowlisted read-only Solana JSON-RPC calls               |
| GET    | `/v1/perp/market`                                  | H100 market and venue capabilities                        |
| GET    | `/v1/perp/oracle`                                  | Venue price and freshness                                 |
| GET    | `/v1/perp/registry`                                | Independent registry reference, provenance and linkage    |
| GET    | `/v1/perp/collateral/{wallet}`                     | Venue collateral summary                                  |
| POST   | `/v1/perp/quote`                                   | Quote an open order                                       |
| POST   | `/v1/perp/open`                                    | Prepare an open intent from a quote                       |
| POST   | `/v1/perp/close`                                   | Prepare a constrained close                               |
| POST   | `/v1/perp/deposit`                                 | Prepare a collateral deposit                              |
| POST   | `/v1/perp/withdraw`                                | Prepare a collateral withdrawal                           |
| GET    | `/v1/perp/positions/{wallet}`                      | Venue position snapshot                                   |
| GET    | `/v1/perp/settlements/{signature}?wallet={wallet}` | Reconciled close effects                                  |
| GET    | `/v1/prediction/markets`                           | Discover available prediction markets                     |
| GET    | `/v1/prediction/markets/{marketId}`                | Market, resolution rules and outcome                      |
| GET    | `/v1/prediction/positions/{wallet}`                | Outcome balances and claimable collateral                 |
| POST   | `/v1/prediction/quote`                             | Quote a YES or NO purchase                                |
| POST   | `/v1/prediction/buy`                               | Prepare a purchase from an authoritative quote            |
| POST   | `/v1/prediction/claim`                             | Prepare redemption of a winning balance                   |
| POST   | `/v1/calculator/hedge`                             | Venue-independent hedge calculation                       |
| POST   | `/v1/transactions/submit`                          | Submit the signed bytes for an existing intent            |
| GET    | `/v1/transactions/{signature}`                     | Observe an existing transaction by signature              |
| GET    | `/v1/transaction-intents/{intentId}`               | Restore intent status and reconciliation after restart    |

## Frontend integration contract

Keep the API base configurable and consume the generated [OpenAPI schema](backend/docs/contract-v1/openapi.json), [HTTP examples](backend/docs/contract-v1/api-examples.json), and [prediction fixtures](backend/docs/contract-v1/prediction-fixtures.json). Check capabilities on connection and after errors. Show degraded and stale data with its source and age. The custom registry's `admin_test` reference is an observation. The perpetual venue oracle has no verified H100 price. Preserve nulls for unavailable financial values and use integer strings and explicit units or mint and decimals. The calculator remains available when both trading adapters are blocked.

A regular successful reply uses `{ data, meta }` and a failed reply uses `{ error, meta }`. Both carry `meta.mode`, `meta.network`, and `meta.requestId`. For support retain the request ID and error code. OpenAPI and the RPC relay use their own raw formats. Example read-only balance request and response for the unfunded trader:

```http
POST /v1/rpc
Content-Type: application/json

{"jsonrpc":"2.0","id":1,"method":"getBalance","params":["CuLzxYfrKobibe9yotiEuZcCWtt3mLcmhLfmzP4THscn"]}
```

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": { "context": { "slot": 530842963 }, "value": 0 }
}
```

The slot above is illustrative. For a runnable calculator request, load `hedge.body` from the exported HTTP examples and POST it to `/v1/calculator/hedge`. The included 300 GPU-hour example returns `remainingBeforeCosts = { atoms: "150000000", scale: 6, unit: "USD" }`. The example deliberately leaves unresolved costs null.

1. Check the feature capability and obtain a server quote for the connected Devnet wallet. Display the full debit, fee, estimated output, minimum output and expiry.
2. On confirmation prepare the intent with the quote ID and a stable `clientRequestId`. Keep the unmodified `intentId` and wallet across refreshes. An equal request restores the original intent. Use a fresh ID for a different request.
3. Decode `payload.transaction.transactionBase64` in the wallet, verify the declared network, fee payer and required signers, and sign the exact legacy payload. Keep versioned payloads disabled until address-lookup-table verification is supported. A mock payload has `kind: "mock"` and carries no transaction bytes.
4. After approval POST `{ intentId, signedTransactionBase64 }` to `/v1/transactions/submit`. Use `signTransaction` so the backend can reserve the signature durably before transmission. Poll the saved intent route with bounded backoff and show chain confirmation and reconciliation independently.
5. Require finalized matching metadata and verified business effects before showing completed settlement. If the result is unknown, restore the same intent. Retry only the exact signed bytes when `retrySameBytesAllowed` is true. A public or recent-cache null cannot on its own clear the original intent.

| Error                                                                 | Action                                                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `INTEGRATION_BLOCKED` (503)                                           | Refresh capabilities and read the reason. Keep the affected action disabled                                                      |
| `RPC_UNAVAILABLE` (503)                                               | Back off and retry reads. Reconcile a signed submission from the original intent                                                 |
| `INVALID_INPUT` (400)                                                 | Validate network, wallet, market, amount and schema against OpenAPI                                                              |
| `INSUFFICIENT_COLLATERAL`, `QUOTE_EXPIRED` or `INTENT_MISMATCH` (409) | Check usable balances. Refresh an expired unsigned quote. For a mismatch restore the authoritative intent and exact wallet bytes |
| `UNSUPPORTED` (409)                                                   | Keep the action disabled for that mode or venue                                                                                  |

## Current Devnet evidence and operator actions

- OrbitFlare authenticated on Devnet and verified the PREDICT program, six-decimal collateral mint and DAO token account at finalized slot `530843013` or later. The existing synthetic specification matches the resolver, derives `8hV6RqVdTEvnavDam9RtSwp8myyCrZWcAw3uVoYLmHeU`, and expires at 21:30:51 WIB on 8 December 2026. At finalized slot `530843439` the derived market was absent. If the creation window closes, preserve the existing directory. Freeze a new specification in a fresh directory only when the earlier creation intent has no signed submission or its outcome is established.
- The existing wallets were reused. The approved OrbitFlare request for 0.10 SOL returned `-32600`. Both approved PREDICT faucet claims returned HTTP 429. No faucet returned a transaction signature. A finalized recheck at slots 530843843–530843853 found 0 SOL and 0 usable mUSDC for all three wallets. The latest market creation check has a 5,000-lamport fee and 0 mUSDC collateral. Known rent plus the fee is 3,275,250 lamports before metadata. Genuine PREDICT creation, pool funding, buys, resolution and claim require actual funding, successful simulation and separate approval per write. See the [manual trading workflow](LIVE_TRADING_TEST_GUIDE.md#predict-rehearsal-and-approvals).
- Public Devnet verified historical status and matching successful finalized metadata for the existing registry deployment signature `3BTLz6uQzAowcaRz6zMQwdxZa5KnMyJ8vPTxKBCQRGimFDL7Rd8ZAZb3Z8G84eogMNLnuXuSB1XdPXhcTjaHSS3E` at slot `530768832`. OrbitFlare returned `-32011` for the same signature's historical status and transaction metadata, and for registry address history. Send OrbitFlare support the Devnet hostname, UTC probe time around 13:50 on 8 December 2026, this public signature and slot, and the redacted error. Ask them to confirm or enable `getSignatureStatuses` with `searchTransactionHistory: true`, `getTransaction` with finalized commitment, and `getSignaturesForAddress` with finalized history on the existing Devnet license. Request usable history coverage through the transaction validity window. Keep uncertain retries and replacements blocked until the evidence is available. [OrbitFlare archive methods](https://orbitflare.com/help/solana-rpc/solana-historical-data-archive)
- Percolator must provide an authorized H100 Devnet market address and program/layout version, wrapper and matcher accounts, collateral mint and decimals, valid units and ticks/lots, margin and settlement rules, oracle feed and authority, LP and keeper arrangements, and proven long, short and close semantics. The pinned SDK's reduce-only builder has no user limit-price argument. Keep perpetual trading and safe close blocked until execution-time no-reversal and price limits are proven. Ask Developer A for the verified manifest, SDK-backed decoder and finalized execution-effects verifier. Request venue access through the [Percolator waitlist](https://percolator.trade/waitlist). The existing registry is paused and stale and is separately readable.

To verify after setup, run `pnpm check:integration`, `pnpm check:integration --public`, `pnpm check:wallets`, `pnpm prediction preflight` and `pnpm start` in `backend`. A wallet preflight exit code of 2 with returned balance rows means the configured balance gate remains blocked. Request fresh approval before a new faucet attempt. Use the official human faucet directly if the sponsor cannot provide resolver SOL. For repeated PREDICT rate limits, wait for the published limit or ask the PREDICT organizers about an authorized test allocation. [Solana Devnet faucet](https://faucet.solana.com/) · [PREDICT builder kit](https://predict-pm-amm.dev/hackathon.md)
