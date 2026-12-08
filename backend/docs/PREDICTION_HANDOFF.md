# Lotnox H100 prediction handoff

The B2 adapter uses Shared Integration Contract v1.0. Start in `D:\Lotnox\backend`. Keep the CLI and API on the same frozen run directory. Run only one demo market per directory.

## Local setup

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm test
pnpm check:integration --public
```

Use the copy command on first setup only. Configure `MODE=devnet`, `NETWORK=devnet`, `ORBITFLARE_URL=https://devnet.rpc.orbitflare.com/?api_key=<license>` in the ignored .env. The program and collateral addresses are fixed in manifests/h100-predict.devnet.json.

Use three separate Devnet wallets. For new test keypairs, the following Solana CLI commands create files outside the repository. Run them locally and keep terminal output, seed phrases and keys private.

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'LotnoxDevnetKeys'
New-Item -ItemType Directory -Force $keys | Out-Null
foreach ($role in 'trader','resolver','lp') {
  $path = Join-Path $keys "$role.json"
  if (!(Test-Path -LiteralPath $path)) { solana-keygen new --outfile $path }
  solana-keygen pubkey $path
}
```

Set TRADER_ADDRESS, RESOLVER_ADDRESS and LP_ADDRESS to the matching public keys. For the restricted CLI, set TRADER_KEYPAIR_PATH, RESOLVER_KEYPAIR_PATH and LP_KEYPAIR_PATH to the respective absolute file paths. Keep these path settings out of the API service environment. Set positive integer SOL budgets in TRADER_MIN_LAMPORTS, RESOLVER_MIN_LAMPORTS and LP_MIN_LAMPORTS. Set TRADER_MIN_MUSDC_ATOMS and LP_MIN_MUSDC_ATOMS for the planned debit. The example below uses 10,000,000 and 50,000,000 atoms respectively. Transaction fees and rent require SOL in addition to those mUSDC amounts.

```powershell
pnpm prediction preflight
pnpm check:wallets --addresses
pnpm check:wallets
```

The wallet check reports the amount in the initialized associated token account as `availableMusdcAtoms`. Use `pnpm check:wallets --all-token-accounts` to query total holdings separately if the provider supports a wallet-wide inventory. The funding gate uses the associated account because the SDK's buy and LP instructions debit it. For the example run, put at least 10 mUSDC in the trader's associated account and 50 mUSDC in the LP's. The resolver needs SOL for creation and resolution, with zero required mUSDC.

For an initial Devnet budget, use 100,000,000 lamports (0.10 SOL) for the resolver and 20,000,000 lamports (0.02 SOL) each for the trader and LP. These are planning targets. The preparation simulation checks the actual instructions and account rent, and the preview separately reports the network fee. PREDICT's builder kit estimates about 0.05 SOL per market creation. [PREDICT builder kit](https://predict-pm-amm.dev/hackathon.md)

If balances are insufficient, obtain approval for funding before using a faucet. Preflight checks do not request funds. The public Devnet check verifies the program independently of OrbitFlare. OrbitFlare is the sole submission provider.

## Run the lifecycle

1. Set PREDICTION_RUN_DIR to a fresh private directory and PREDICTION_DURATION_SECONDS to the chosen duration. Default is 600. Allow adequate time for reviews and finalization. Run `pnpm prediction freeze`. This writes spec.json exclusively with the resolver, UTC window, required samples, scale, threshold, provenance, expiry, sample hash and rules. The SHA-256 of the specification determines the market PDA ID and is committed in full in its on-chain name. The pinned initialize instruction requires expiry strictly more than 300 seconds after chain time. An uncreated run can expire during review.
2. Run `pnpm prediction prepare create`. Review the network, signer, program, derived market, changes, fee in lamports, and required collateral. The creation transaction initializes the market account, its vault and both outcome mints. The fee field covers the network fee. The payer also supplies account rent, checked by simulation.
3. For **each** prepare step, obtain explicit approval for that exact preview. Then the local operator runs `pnpm prediction broadcast <intent-id> <approval-digest>`. The CLI signs only with the corresponding local test wallet. It saves the signature before sending, checks finalized status, verifies the exact message and reads affected accounts. Run `pnpm prediction status <intent-id>` to reconcile and export evidence after any interruption.
4. Run `pnpm prediction prepare fund 50000000`. Review and approve the LP deposit. The first deposit bootstraps the pool. Inspect with `pnpm prediction inspect`.
5. Run `pnpm prediction quote YES 10000000 100` for a 10 mUSDC inclusive budget at 100 bps slippage. NO is also supported. Save the returned quote ID. Run `pnpm prediction prepare buy <quote-id> <client-request-id>`, review and approve the resulting intent. Quotes last up to 30 chain seconds. If an unsigned quote expires, request a new quote and review again.
6. After frozen expiry, run `pnpm prediction prepare resolve`. Review the dataset hash, sum, count, threshold comparison and resolver signer. Approve this intent separately. The resolver signs the actual outcome after expiry.
7. Run `pnpm prediction prepare claim` for the trader. Review and approve the claim. The venue burns both held outcomes, pays one collateral atom for each winning atom and charges the transaction fee in SOL. A repeated request after redemption requires an actual positive winning balance. Run `pnpm prediction inspect` and `pnpm prediction status <claim-intent-id>` for resulting balances.

The prepare syntax is `prepare <operation> [parameter] [client-request-id]`. For parameterless operations, use `-` as a placeholder when supplying a new request ID. The same ID returns its original preview. Only replace an expired **unsigned** preview after new review. For an uncertain submission, check its original intent. `pnpm prediction retry <intent-id> <approval-digest>` can retransmit the identical signed message during validity after OrbitFlare and public Devnet report no observed signature at fresh verified contexts. Unknown and mismatched outcomes remain unresolved. Preserve the SQLite journal and run directory across restarts.

## Adapter and HTTP

MarketLifecycle exposes inspect, pool, collateralAndOutcomes, position, quote, purchase and claim. Purchase takes the authoritative server-stored quote. PredictionDesk binds quotes and requests to the spec hash, wallet and action, and returns the PRD PreparedIntent with legacy unsigned bytes. Pass the returned bytes to the matching user wallet for review. The public B3 API prepares and submits user buy/claim transactions through its durable intent validator. The restricted CLI continues to own operator signing and recovery for earlier B2 records. See the [B3 signing and recovery handoff](../HANDOFF.md).

| Route                                                             | Input or result                                     |
| ----------------------------------------------------------------- | --------------------------------------------------- |
| GET /v1/prediction/markets and /v1/prediction/markets/h100-yes-no | Market identity, source, state, rules and outcome   |
| GET /v1/prediction/positions/:wallet                              | Associated outcome balances and claimable mUSDC     |
| POST /v1/prediction/quote                                         | PredictionQuoteRequest to PredictionQuote           |
| POST /v1/prediction/buy                                           | quoteId, wallet, clientRequestId to PreparedIntent  |
| POST /v1/prediction/claim                                         | marketId, wallet, clientRequestId to PreparedIntent |

The actual quote simulates a swap instruction from SDK 0.2.0 against finalized pool state. It checks the emitted SPL token instructions for the net vault transfer, DAO and creator fee transfers, and exact outcome mint to the trader. Slippage is applied once to the after-fee mint amount. Quote simulation needs a funded trader, accounts that can be created, and RPC support for inner instructions. Insufficient evidence blocks the quote. Only finalized transaction metadata establishes executed token deltas, actual network fees and a real signature.

The frontend can consume /openapi.json and docs/contract-v1/prediction-fixtures.json. Its fixtures are labeled mock. A Devnet market with synthetic H100 observations uses dataKind synthetic and source venue. A confirmed resolver intent in the shared journal provides the signature and resolution evidence. Local readiness for B3 integration is separate from live PM-1 acceptance.
