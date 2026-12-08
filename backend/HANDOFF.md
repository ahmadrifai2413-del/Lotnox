# Developer F and Developer A handoff

## Start the mock API

Use Node 24.16.0 and pnpm 11.25.0 in `D:\Lotnox\backend`. The repository pins both the supported Node range and the package manager. Mock mode works with an empty environment.

```powershell
pnpm install --frozen-lockfile
$env:MODE = 'mock'
pnpm dev
```

The API listens on `http://127.0.0.1:4000`. Set `FRONTEND_ORIGIN` to the frontend's exact origin (default `http://localhost:3000`). From a second terminal in `backend/`, run `pnpm smoke` for the loopback exercise. For the compiled service use `pnpm build` followed by `pnpm start`. Use the same `PORT` in both terminals. The browser can read the local [Swagger UI](http://127.0.0.1:4000/docs) and [OpenAPI document](http://127.0.0.1:4000/openapi.json).

## Requests the frontend can use today

[Complete HTTP exchanges](docs/contract-v1/api-examples.json) contain the exact method, path, request body, status and response for market and capability reads, the calculator, both quotes, both preparations, intent lookup and errors. Opaque IDs in the exported exchanges are normalized for reproducible diffs. Send the IDs from your own server. The schema bundle and prediction state fixtures are checked in alongside them. [Schemas](docs/contract-v1/schemas.json) · [Prediction fixtures](docs/contract-v1/prediction-fixtures.json)

This PowerShell example uses the exported request and the server-issued quote ID. Run it against the mock server.

```powershell
$base = 'http://127.0.0.1:4000'
$examples = Get-Content -Raw docs/contract-v1/api-examples.json | ConvertFrom-Json
Invoke-RestMethod "$base/v1/capabilities"
$request = $examples.predictionQuote.body
$quote = (Invoke-RestMethod "$base/v1/prediction/quote" -Method Post -ContentType application/json -Body ($request | ConvertTo-Json -Depth 8)).data
$review = @{wallet=$request.wallet; quoteId=$quote.quoteId; clientRequestId=[guid]::NewGuid().ToString()}
$intent = (Invoke-RestMethod "$base/v1/prediction/buy" -Method Post -ContentType application/json -Body ($review | ConvertTo-Json)).data
Invoke-RestMethod "$base/v1/transaction-intents/$($intent.intentId)"
```

Use the same sequence with the `perpQuote` body and the `/v1/perp/quote` and `/v1/perp/open` paths. Use `hedge.body` with `POST /v1/calculator/hedge`. The fixture wallet has a labeled illustrative 300 GPU-hour long position. Other mock wallets return a null perp position. Mock long and safe close are enabled. Short, deposit and withdraw are disabled. Prediction accepts YES or NO budgets in the fixture mUSDC mint. Its illustrative 10 mUSDC example debits 10 including the 0.2 fee and shows 11.88 minimum tokens at 100 bps. The default market is open at the fixed mock clock. Claim and the relay are unavailable. Use the resolved and losing-position fixtures to exercise those UI states. A mock intent has only `kind` and `scenarioId` in its payload.

## Quote review, signing and recovery

1. Fetch capabilities, market, oracle and wallet state. Review amounts as integer strings with their mint or unit and decimal scale. Treat null costs and unknown contract multipliers as unknown. Keep the calculator label **Simulasi tagihan**.
2. Display a server quote and expiry. On explicit confirmation, send the wallet, quote ID and one stable client request ID. The server binds a quote to one intent. Equal requests return the original intent after restart. A different request under the same ID returns HTTP 409. For close, send the current market, wallet, size and limit. Settlement lookup requires `GET /v1/perp/settlements/{signature}?wallet={wallet}`, even after the position closes.
3. For a Devnet intent, decode the base64 legacy transaction, verify the network, signer, payer and displayed operation, and request `signTransaction` on a user click. Show an unsupported-wallet state if that method is unavailable. On wallet rejection, return to review and keep the intent ID. An elapsed review deadline requires fresh review. Mock UI progression belongs in the frontend's mock transport.
4. Persist the intent ID and locally derived signature before HTTP submission. Keep the signed bytes only in memory. Send the exact signed bytes once. The public backend validates and derives the signature itself.

```ts
// prepared is the server response's data after user review.
if (prepared.payload.kind !== "devnet") throw Error("Use the mock UI");
const wire = prepared.payload.transaction;
const payer = wallet.publicKey.toBase58();
if (
  wire.network !== "devnet" ||
  wire.format !== "legacy" ||
  prepared.wallet !== payer ||
  wire.feePayer !== payer
)
  throw Error("Unexpected transaction");
const unsignedTx = Transaction.from(
  Buffer.from(wire.transactionBase64, "base64"),
);
if (
  unsignedTx.feePayer?.toBase58() !== payer ||
  unsignedTx.signatures.length !== 1 ||
  unsignedTx.recentBlockhash !== wire.blockhash
)
  throw Error("Unexpected message");
const signedTx = await wallet.signTransaction(unsignedTx);
const signedTransactionBase64 = Buffer.from(signedTx.serialize()).toString(
  "base64",
);
localStorage.setItem(
  "pendingLotnoxIntent",
  JSON.stringify({
    intentId: prepared.intentId,
    signature: bs58.encode(signedTx.signature!),
  }),
);
const body = JSON.stringify({
  intentId: prepared.intentId,
  signedTransactionBase64,
});
await fetch(base + "/v1/transactions/submit", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body,
});
```

5. Poll by intent ID or by the original signature. Start at one second, double to a ten-second maximum, and pause automatic polling after one minute. Offer a status refresh. On page reload restore the ID and poll first. An observed chain commitment can coexist with `status: "unknown"`. Display success only when status is `confirmed` and reconciliation is `verified`. Display actual filled and remaining quantities from the result. Display a returned Explorer URL only for Devnet.
6. While `retrySameBytesAllowed` is true, the client may resubmit the exact same signed bytes still held in memory. Use `canRequestNewSignature` after failure or proven expiry to start a new review. With unknown execution, preserve the pending intent and refresh its status. The public status response contains observation fields only.

| HTTP outcome                                   | Frontend behavior                                                     |
| ---------------------------------------------- | --------------------------------------------------------------------- |
| 400 INVALID_INPUT                              | Correct invalid fields, units, key or signature.                      |
| 409 QUOTE_EXPIRED or SLIPPAGE_EXCEEDED         | Fetch a fresh quote and obtain explicit review.                       |
| 409 STALE_ORACLE                               | Disable new orders until a fresh oracle read.                         |
| 409 UNSUPPORTED, MARKET_CLOSED or NOT_RESOLVED | Disable the specific action and refresh capabilities or market state. |
| 409 INTENT_MISMATCH or IDEMPOTENCY_CONFLICT    | Restore the original intent and approved request.                     |
| 503 INTEGRATION_BLOCKED or RPC_UNAVAILABLE     | Show the feature reason and keep independent features available.      |
| 429 RATE_LIMITED                               | Back off before polling again.                                        |

The RPC relay accepts a single JSON-RPC 2.0 request. Allowed methods are getGenesisHash, getHealth, getSlot, getBlockHeight, getLatestBlockhash, getBalance and getSignatureStatuses. Commitment, if specified, is finalized. Signature history requests take one signature. A valid read notification receives HTTP 204. Restricted methods return a JSON-RPC error. Provider URLs stay in the server environment.

## Connect Developer A's package

Build `@compute-market/perp` before installing the backend in the combined checkout. The integration lockfile installs it through the optional `file:../perp` dependency. Set `MODE=devnet` and run `pnpm start`. The server calls A's factory with the public Devnet registry RPC and exposes finalized data at `GET /v1/perp/registry`. A paused or stale registry reports `customRegistry: "degraded"`. The registry reference uses `admin_test` provenance and is independent of perpetual execution.

Set `PERP_ADAPTER_ENTRY` to an absolute path to a reviewed SDK build when an explicit override is needed. The SDK build includes the generated JSON IDL. Keep `manifests/h100-devnet.json` beside the `dist` directory.

For a team bootstrap with a verified venue, pass the adapter and verification policy explicitly.

```ts
const app = createApp({
  config: backendConfig,
  perp: createPerpAdapter(reviewedVenueConfig),
  perpVerification: reviewedVenueVerification,
});
```

The adapter implements all eleven methods in `src/api/contracts.ts`. The additional B-side verification interface is in `src/perp/boundary.ts`. Allow each action only after confirming its program and market owners, instruction layout and accounts, collateral mint, signer, limits, tick, size unit and settlement convention. Implement `validate` using the pinned venue decoder, and `effects` using the exact finalized signature, transaction metadata and post-state. For opens/closes, return requested, filled and remaining quantities with actual position/settlement as available. Supply verified absence evidence for expiry and linkage evidence for registry prices when available. Enabling safe close also requires venue-enforced non-reversal under concurrent executions. The backend supports reviewed legacy messages. v0 preparation requires implementing and testing lookup-table resolution first.

## Enable Devnet prediction

Set `MODE=devnet`, `NETWORK=devnet`, the fixed OrbitFlare Devnet URL and `PREDICTION_RUN_DIR`. Preserve this private directory, the frozen spec and SQLite journal across restarts. Use the operator handoff for public role addresses, funding budgets, freeze, preflight and separately approved create/fund/buy/resolve/claim steps. The public API loads the spec and reads the derived market, pool and collateral accounts. OrbitFlare is the sole submission provider. Timeout retries and non-execution recovery require independent public Solana Devnet evidence for the original signature and remain blocked when the evidence is unavailable. Keypair files belong to the separate operator CLI. The current frozen-run implementation supports the synthetic H100 dataset. The v1 schema also represents historical replay. [Prediction operator handoff](docs/PREDICTION_HANDOFF.md)
