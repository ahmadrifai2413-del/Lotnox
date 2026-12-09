# Lotnox Devnet manual trading

Use the `integration/mvp` checkout at `C:\Users\ahmad\.codex\worktrees\integration-mvp\Lotnox`. Run commands in `backend` unless shown otherwise. Use Node.js 24.16+ within 24.x and pnpm 11.25.0.

## Configure RPC

```powershell
Set-Location -LiteralPath 'C:\Users\ahmad\.codex\worktrees\integration-mvp\Lotnox\backend'
if (!(Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

Edit the ignored `backend/.env` locally. Set `MODE=devnet` and `NETWORK=devnet`.

- Set `ORBITFLARE_URL=https://devnet.rpc.orbitflare.com/?api_key=<license>` using the active Solana RPC license from Dashboard → Services. If OrbitFlare returns `-32402`, check that the value is the active license and includes no angle brackets. If an active license returns `-32404`, check the service IP whitelist with OrbitFlare. [OrbitFlare license setup](https://orbitflare.com/help/getting-started/first-rpc-request) · [Authentication errors](https://api.orbitflare.com/help/keys-access/which-orbitflare-api-key)
- OrbitFlare handles runtime reads and all submissions. Public Solana Devnet is an independent read-only source for signature and finalized transaction evidence. Recovery requires both sources to establish absence before an identical retry. When either source is stale or unavailable, preserve the original intent and signature.

```powershell
pnpm check:integration
pnpm check:integration --public
pnpm check:wallets --addresses
pnpm check:wallets
pnpm prediction preflight
```

OrbitFlare authenticated and verified the PREDICT program, mUSDC mint and DAO recipient at finalized slot `530837679`, height `517879452`. The application checks Devnet genesis and finalized slot freshness. The separate public diagnostic helps identify independent RPC availability.

## Set up and fund wallets

The current workstation has three dedicated wallets under `%LOCALAPPDATA%\LotnoxDevnetKeys` with public addresses in the ignored backend environment. Reuse them when available. If needed, install the Solana CLI in WSL and create dedicated keypairs outside the checkout. Run the following in PowerShell and keep the output private. Use your installed `solana-keygen` directly in place of `wsl -- solana-keygen` if it is already on your Windows PATH. [Solana CLI on Windows](https://solana.com/developers/docs/intro/installation/dependencies)

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'LotnoxDevnetKeys'
New-Item -ItemType Directory -Force -Path $keys | Out-Null
foreach ($role in 'trader','resolver','lp') {
    $file = Join-Path $keys "$role.json"
    $linuxFile = (wsl -- wslpath -a "$file").Trim()
    if (!(Test-Path -LiteralPath $file)) { wsl -- solana-keygen new --outfile "$linuxFile" }
    wsl -- solana-keygen pubkey "$linuxFile"
}
```

Put the three public addresses in `TRADER_ADDRESS`, `RESOLVER_ADDRESS` and `LP_ADDRESS` in `.env`. Set the budgets below in the same file. These SOL balances are planning targets. The mUSDC budgets are exact for the example, and must be usable in each wallet's initialized associated token account.

| Role | SOL planning target | mUSDC requirement |
| --- | --- | --- |
| Trader | 20,000,000 lamports (`TRADER_MIN_LAMPORTS`) | 10,000,000 atoms, or 10 mUSDC (`TRADER_MIN_MUSDC_ATOMS`) |
| Liquidity provider | 20,000,000 lamports (`LP_MIN_LAMPORTS`) | 50,000,000 atoms, or 50 mUSDC (`LP_MIN_MUSDC_ATOMS`) |
| Resolver and market creator | 100,000,000 lamports (`RESOLVER_MIN_LAMPORTS`) | 0 |
| Perpetual oracle publisher and keeper | Pending the authorized H100 venue configuration | Pending the verified venue collateral |

The test mint is `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (six decimals). OrbitFlare quoted a 5,000-lamport network fee and zero mUSDC collateral for the unsigned market creation. Rent quotes were 1,434,275 lamports for the 429-byte market, 540,750 for each of two SPL mints, and 754,475 for the vault token account. These accounts plus the fee total 3,275,250 lamports before metadata or other allocations. PREDICT estimates about 0.05 SOL for market creation. The actual total needs a successful funded simulation. The unsigned simulation returned `AccountNotFound` with the resolver at 0 SOL. [PREDICT builder kit](https://predict-pm-amm.dev/hackathon.md)

For manual funding, use the official Devnet SOL faucet with the public addresses. OrbitFlare rejected the approved 0.10 SOL request with code -32600, and the two approved PREDICT token requests returned HTTP 429. All requests returned without a signature. Check finalized balances before a new attempt and obtain fresh approval for each automated faucet write. For mUSDC, switch your test wallet to Solana Devnet and use the PREDICT reference app's faucet with the trader and LP. Its builder kit also documents a public-address-only faucet. Rerun `pnpm check:wallets` and compare `availableMusdcAtoms` with the budgets. [Solana Devnet faucet](https://faucet.solana.com/) · [PREDICT Devnet app](https://pm-amm-devnet.vercel.app/)

Set private operator paths in the terminal used for approved CLI signing. Start the backend from a separate terminal.

```powershell
$keys = Join-Path $env:LOCALAPPDATA 'LotnoxDevnetKeys'
$env:TRADER_KEYPAIR_PATH = Join-Path $keys 'trader.json'
$env:RESOLVER_KEYPAIR_PATH = Join-Path $keys 'resolver.json'
$env:LP_KEYPAIR_PATH = Join-Path $keys 'lp.json'
```

The CLI and backend must use the same `PREDICTION_RUN_DIR`. Keep its journal and specification together.

## Build and start

```powershell
Set-Location -LiteralPath 'C:\Users\ahmad\.codex\worktrees\integration-mvp\Lotnox\perp'
pnpm install --frozen-lockfile
pnpm build
Set-Location ../backend
pnpm install --frozen-lockfile
pnpm build
$env:MODE = 'devnet'
pnpm start
```

Open [Swagger](http://127.0.0.1:4000/docs) or [OpenAPI](http://127.0.0.1:4000/openapi.json). In another terminal:

```powershell
$api = 'http://127.0.0.1:4000'
foreach ($route in 'health','ready','v1/capabilities','v1/perp/market','v1/perp/oracle','v1/perp/registry','v1/prediction/markets') {
    Invoke-WebRequest "$api/$route" -SkipHttpErrorCheck |
        Select-Object StatusCode, Content
}
$examples = Get-Content -Raw docs/contract-v1/api-examples.json | ConvertFrom-Json
Invoke-RestMethod "$api/v1/calculator/hedge" -Method Post -ContentType application/json -Body ($examples.hedge.body | ConvertTo-Json -Depth 10)
```

Use PowerShell 7 for `-SkipHttpErrorCheck`. The calculator should return USD 150 remaining before costs in the example. The registry is a separate observation feed and can report paused or stale. Check capabilities before trading. While providers, the PREDICT pool or the perpetual venue are missing, trading returns a structured blocked response.

To test mock independently, stop the Devnet instance and set `$env:MODE = 'mock'` before `pnpm start`. In a second backend terminal run `pnpm smoke`. Mock rejects signed submission.

## PREDICT rehearsal and approvals

1. Point both terminals to a fresh private run directory, for example `.lotnox/prediction/manual-01`. Set `PREDICTION_DURATION_SECONDS=3600` for the operator. Run `pnpm prediction freeze`. Review the SHA-256-bound observations, source, rules, window and resolver. Creation requires expiry more than 300 chain seconds away.
2. Run `pnpm prediction prepare create`. It builds and simulates market initialization. Review the concrete intent ID and approval digest, Devnet, signer, market PDA, program, fee, required collateral, expected changes and expiry.
3. For **each** operation, stop for separate approval of its exact preview. Only then run `pnpm prediction broadcast <intent-id> <approval-digest>`. Use `pnpm prediction status <intent-id>` to verify finalized status, the saved signature and actual effects. Keep the original journal entry if submission is uncertain. The CLI's `retry` retransmits identical signed bytes only under the configured recovery gates.
4. Run `pnpm prediction prepare fund 50000000` as the LP operation. After separate approval and finalized funding, run `pnpm prediction inspect` and verify positive LP shares, reserves and collateral.
5. Run `pnpm prediction quote YES 10000000 100` for a single purchase. To rehearse both sides with a 10 mUSDC budget, quote 5,000,000 atoms for each side. Finalize and reconcile the first approved buy before getting the second quote and separate approval. Run `pnpm prediction prepare buy <quote-id> <unique-client-request-id>` while the quote is valid. The budget includes the 2% collateral fee and the preview enforces minimum output. After separate approval and verified execution, check the trader's outcome token balance.
6. After expiry, run `pnpm prediction prepare resolve`. Verify the frozen dataset result and resolver signer before separate approval. Verify the finalized outcome. Use `pnpm prediction prepare claim` if the trader owns winning tokens, obtain separate approval and verify the payout and fee in the saved receipt. A losing-only wallet cannot claim.
7. Reuse the request ID when checking the same intent. If an **unsigned** preview expires, obtain a fresh quote or preview with a new client request ID and review it again. For parameterless operations the syntax is `prepare <operation> - <new-client-request-id>`. For uncertain signed transactions, reconcile the original intent before any further action.

## Manual prediction API

Use the configured trader's public key. Execute after the funded pool is verified.

```powershell
$wallet = Read-Host 'Trader public address'
function Post-Json($route, $body) {
    Invoke-RestMethod "$api$route" -Method Post -ContentType application/json -Body ($body | ConvertTo-Json -Depth 10)
}
$market = 'h100-yes-no'
$quote = Post-Json '/v1/prediction/quote' @{
    marketId=$market; wallet=$wallet; outcome='YES'; slippageBps=100
    spend=@{ atoms='10000000'; decimals=6; mint='3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ'; symbol='mUSDC' }
}
$buy = Post-Json '/v1/prediction/buy' @{
    wallet=$wallet; quoteId=$quote.data.quoteId; clientRequestId=[guid]::NewGuid().ToString()
}
Invoke-RestMethod "$api/v1/transaction-intents/$($buy.data.intentId)"
Invoke-RestMethod "$api/v1/prediction/positions/$wallet"
```

For a winning wallet after resolution, prepare a claim with `POST /v1/prediction/claim` using `marketId`, `wallet` and a new `clientRequestId`. Review the returned prepared intent. In the matching Devnet wallet sign its exact legacy `payload.transaction.transactionBase64` with `signTransaction`. After approval submit the original `intentId` and full serialized `signedTransactionBase64` to `POST /v1/transactions/submit`. Read `GET /v1/transaction-intents/{intentId}`, `GET /v1/transactions/{signature}` and the position again. Acceptance needs finalized status plus reconciled token deltas or payout. Use either the CLI or the API for a given purchase/claim. [Signing and recovery handoff](backend/HANDOFF.md)

## Percolator and current blockers

Request an invite or a verified H100 Devnet venue from Percolator via its official waitlist or the contact listed there. Ask for the H100 slab/address and account version, matching deployed wrapper and matcher IDs and account list, collateral mint and decimals, price/size units, ticks/lots, multiplier, oracle mode, authority and freshness, LP liquidity, keeper requirements, and long/short and close instruction details. Request execution evidence for on-chain price limits, a close that cannot reverse the position under concurrent fills, and settlement denomination, realized PnL, fees and funding. The pinned v8.0.0 reduce-only builder has no user price-limit input. The official Devnet v2 setup guide describes a market setup path. An authorized H100 configuration and compatible close semantics still need verification. [Percolator waitlist and contact](https://percolator.trade/waitlist) · [Percolator Devnet v2 guide](https://raw.githubusercontent.com/dcccrypto/percolator-launch/806c3bc3c4f188c964f1fe3441697adab673dbe1/DEVNET-V2.md) · [Lotnox perp handoff](perp/HANDOFF.md)

Once that evidence is available, verify market ownership and layout, connect the instruction decoder and finalized execution-effects verifier, then rehearse the quote, open, position, close, and settlement routes listed in Swagger. Current capabilities keep writes blocked. The hosted playground was locked and its market API returned 401. The custom H100 registry remains available as its own read-only observation source. Prior public verification established the wrapper and matcher deployments. It established no H100 trading venue.

Live trading still requires approved wallet funding, a verified funded PREDICT pool and an authorized Percolator H100 venue. The approved faucet attempts were rejected. Resolver funding and both mUSDC allocations remain pending. The local synthetic specification derived `8hV6RqVdTEvnavDam9RtSwp8myyCrZWcAw3uVoYLmHeU`. This account was absent on Devnet. Its rehearsal window ends at 21:30:51 WIB on 8 December 2026. If it expires before creation and has no unresolved submitted intent, keep the old directory and freeze again in a fresh run directory. The wallet preflight reads the exact associated token account. Use `pnpm check:wallets --all-token-accounts` only for optional inventory, which requires the provider's wallet-wide token index.


OrbitFlare returned `-32011` for historical signature status, finalized transaction metadata and address history. Public Devnet returned matching successful finalized metadata for the known registry signature at slot 530768832. Recent status can establish a positive observation only. For timeout retry and expiry recovery, request Devnet transaction history coverage from OrbitFlare for `getSignatureStatuses` with `searchTransactionHistory: true`, `getTransaction` and `getSignaturesForAddress`. Preserve the original intent until the required evidence is available. [Solana signature status documentation](https://solana.com/developers/docs/rpc/http/getsignaturestatuses)

See the [backend final handoff](BACKEND_FINAL_HANDOFF.md) for the 26 routes, frontend integration and the exact OrbitFlare support request.

## Demo dengan SPL token sendiri

Jalur Devnet ini memberi label `LOTNOX-TEST` pada jaminan demo. Run mUSDC resmi tetap memakai pengaturan standarnya. Gunakan mint demo SPL Token enam desimal yang sudah finalized, dengan hak cetak dan hak pembekuan dicabut. Siapkan associated token account untuk Trader, LP, Resolver dan DAO. Simpan spesifikasi dan journal demo di satu folder khusus.

```powershell
Set-Location -LiteralPath 'C:\Users\ahmad\.codex\worktrees\integration-mvp\Lotnox\backend'
$env:MODE = 'devnet'
$env:PREDICTION_RUN_DIR = '.lotnox/prediction/token-demo-01'
$env:PREDICTION_DEMO_MINT = '<mint demo finalized>'
$env:PREDICTION_DURATION_SECONDS = '1800'
pnpm check:wallets
pnpm prediction freeze
pnpm prediction prepare create
```

Freeze mengikat mint ke spesifikasi dan identitas market. Bila `spec.json` sudah tersedia, gunakan spesifikasi yang tersimpan. Backend dan CLI membaca spesifikasi demo dari folder ini. Gunakan `LOTNOX-TEST` dan alamat mint demo di `spend` ketika meminta quote melalui API. Langkah deposit, pembelian, resolution dan claim memakai alur persetujuan yang sama. Pada run ini, target pendanaan adalah 10 token Trader dan 50 token LP.

### Bukti run demo Devnet, 8 Desember 2026

Market sintetis `2APrsAxq7yYFSRJcNBREz6wMFfvRNShd3fGDTEeyeNuy` memakai mint `9sq6N1qESRbFQNxtZQC6t8ivXFTtAXMMyTCQX57YnNaD` dengan suplai tetap 60 LOTNOX-TEST.

| Operasi | Hasil finalized | Bukti Devnet |
| --- | --- | --- |
| Buat mint | 10 token ke Trader, 50 ke LP | [Slot 530874433](https://explorer.solana.com/tx/Kds4F1jASFJCqt73VQv7ZFWXwgyAXUV8WcC4E6dd9QtiC5Y77y2rdfwTW5DapUY73FvUcRTWKoxzc9dL2xE8czo?cluster=devnet) |
| Buat market | Market dan vault terverifikasi | [Slot 530875678](https://explorer.solana.com/tx/2wBQdo75h7TJ8ZFwxNLP78hVj8YdQDQTSMcXaFsV35ZJLayHvcnj97hVf3YUxRwrzXsKhhFdbNcALudFWAkJnkQG?cluster=devnet) |
| Deposit LP | 50 LOTNOX-TEST masuk vault | [Slot 530876268](https://explorer.solana.com/tx/4U1W4h6F3htgC1bsqmbE4HeveGZmsMLMsJb2heZdQ8q2jpe17qHJCjq5NGwgKccmSr8UA6UeKN9u6BYZdxLL5ewb?cluster=devnet) |
| Beli YES | 5 LOTNOX-TEST menghasilkan 9,432009 YES | [Slot 530878749](https://explorer.solana.com/tx/5qB5MeK7qJeZdSp4VXr1X4ikvW39c17WPk6chrxi4YTPzb94QiDwjNYJHzQdUB84Z4mKrYfst5UaYxaN2mpyW4jo?cluster=devnet) |
| Beli NO | 5 LOTNOX-TEST menghasilkan 10,142648 NO | [Slot 530879118](https://explorer.solana.com/tx/58kXwhjth5i2jUGepVmmpu5uWprLG4vH56J3eYrszb8dL2Rv6iozB2nofPzgcTnweyMebjyUcUBmbUxLebqKBw4S?cluster=devnet) |
| Resolusi YES | Rata-rata sintetis 3,90 USD/GPU-jam melampaui ambang 3,80 | [Slot 530883350](https://explorer.solana.com/tx/58NJarcnLAzckWWyQGrTC9cZtFhxbANe1n1kN8MGD1UmWfPoVGd7wuxybQC8MrLpSKFrKuzjBGFT1XqXyxV8hnu2?cluster=devnet) |
| Klaim Trader | 9,432009 LOTNOX-TEST diterima. Saldo YES dan NO menjadi nol. Biaya 0,000005 SOL | [Slot 530883757](https://explorer.solana.com/tx/MT4yxVL1opmLCcvFQsQ54Vt9g2mSG9qWDXidHUUC19zuutu2fGLJ3Hiuvwg3pPULMMCJWnxrTp6n1dvr6SKGqQx?cluster=devnet) |

API loopback mengembalikan alamat market, mint demo, dan saldo posisi yang cocok. Sepanjang market terbuka, API menampilkan `prediction.buy: true`. Lint, format, typecheck, 94 tes backend, build, dan ekspor Shared Integration Contract v1.0 lulus. OrbitFlare mengembalikan `-32011` untuk histori alamat dan receipt. Devnet publik menyediakan receipt finalized, sementara retry setelah timeout tetap memerlukan bukti dari kedua provider.

## Dashboard Phantom di Solana Devnet

Dashboard publik menampilkan registry H100, posisi YES/NO, saldo wallet, quote, serta permintaan tanda tangan Phantom di [dashboard Lotnox](https://frontend-ochre-three-79.vercel.app/dashboard/?tab=prediction). Market uji sintetis `51K96JmBc93ia7nDG9taogRUxLW7Yi1YywXb7cXJ75Tj` memakai mint LOTNOX-TEST `9sq6N1qESRbFQNxtZQC6t8ivXFTtAXMMyTCQX57YnNaD`. Market dan deposit 5 token sudah finalized. [Market](https://explorer.solana.com/address/51K96JmBc93ia7nDG9taogRUxLW7Yi1YywXb7cXJ75Tj?cluster=devnet) · [Deposit](https://explorer.solana.com/tx/nspJuK39whqEDZssQhkEPPZzhacKX2sqdbEPHcWRTD3LgKMgg8314RDKhSjruSbQyz6Hz6Y9MRpgNcRsK2GERM1?cluster=devnet)

Untuk menjalankan API demo, build backend dan SDK perp, lalu jalankan `frontend/scripts/serve-devnet.cjs` dengan `LOTNOX_BACKEND_DIR` menunjuk ke direktori backend dan `PREDICTION_RUN_DIR` menunjuk ke direktori run berisi spesifikasi dan jurnal SQLite. Backend memakai `MODE=devnet`, `ORBITFLARE_URL`, dan `FRONTEND_ORIGIN` sesuai origin dashboard. Saat membangun frontend, tetapkan `NEXT_PUBLIC_APP_MODE=devnet`, `NEXT_PUBLIC_DEVNET_API` ke origin HTTPS API, dan `NEXT_PUBLIC_DEVNET_VERIFY_KEY` ke kunci verifikasi publik yang dicetak proses API. Untuk setup tunnel sementara ini, build ulang frontend bila origin tunnel atau kunci verifikasi berganti. Simpan jurnal dan wallet operator di luar Git.
