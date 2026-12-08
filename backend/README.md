# Lotnox backend

Developer B's Phase B4 backend targets Node 24 LTS. Run the following from `backend/` with pnpm 11.25.0.

```powershell
pnpm install --frozen-lockfile
Copy-Item .env.example .env
pnpm dev
```

The default listener is http://localhost:4000. `MODE=mock` serves fixed PRD fixtures. `MODE=devnet` checks configured upstreams and reports each feature's availability. The calculator works in both modes. The mock clock is 2026-12-08T00:00:00Z. Every API envelope includes a request ID, network and mode.

| Command                                                         | Purpose                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `pnpm dev`                                                      | Watch backend sources                                                         |
| `pnpm build`, then `pnpm start`                                 | Compile and serve                                                             |
| `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm format:check` | Local verification                                                            |
| `pnpm check:integration`                                        | Check each configured sponsor independently. Exit 2 indicates a blocked check |
| `pnpm check:integration --public`                               | Independently verify PREDICT through the public Devnet RPC                    |
| `pnpm check:wallets`                                            | Inspect public role addresses, SOL, mUSDC token accounts and minimum budgets  |

## HTTP API

All 26 v1 infrastructure and application routes are registered. The frontend can exercise the mock API and recover durable intents independently. Open `/docs` for Swagger UI, run `pnpm smoke` against the running mock server, or use `pnpm export:contract` to regenerate the v1 examples and schemas. Real perpetual actions require a reviewed Developer A adapter and verification policy. [Frontend and adapter handoff](HANDOFF.md) � [Phase B3 verification](docs/PHASE_B3_REPORT.md)

Set `PERP_ADAPTER_ENTRY` to the absolute path of Developer A's reviewed `dist/index.js` to enable the read-only registry in Devnet mode. The loader uses the public Devnet RPC for that registry. [Phase B4 results](docs/PHASE_B4_REPORT.md)

## Phase B2 prediction lifecycle

Use the [prediction handoff](docs/PREDICTION_HANDOFF.md) for the exact Devnet CLI sequence, HTTP contract and configuration. The adapter supports live market inspection, verified simulation quotes and unsigned buy and claim preparation. Separate role wallets authorize approved CLI transactions. Run `pnpm prediction preflight` in Devnet mode before a rehearsal. The [B2 report](docs/PHASE_B2_REPORT.md) records the current acceptance status.

## Configuration

| Variable                                                    | Value                                                         |
| ----------------------------------------------------------- | ------------------------------------------------------------- |
| MODE, NETWORK                                               | `mock` or `devnet`, network always `devnet`                   |
| PORT, FRONTEND_ORIGIN                                       | Defaults 4000 and `http://localhost:3000`                     |
| ORBITFLARE_URL                                              | `https://devnet.rpc.orbitflare.com/?api_key=<license-key>`    |
| HELIUS_URL                                                  | `https://devnet.helius-rpc.com/?api-key=<api-key>`            |
| TRADER_ADDRESS, RESOLVER_ADDRESS, LP_ADDRESS                | Three different Devnet wallet public keys                     |
| TRADER_MIN_LAMPORTS, RESOLVER_MIN_LAMPORTS, LP_MIN_LAMPORTS | Positive integer budgets for Devnet fees and any account rent |
| TRADER_MIN_MUSDC_ATOMS, LP_MIN_MUSDC_ATOMS                  | Positive trade and LP budgets in six-decimal mUSDC atoms      |

Get the OrbitFlare RPC license and Helius Devnet RPC key from their dashboards. Put complete endpoint URLs only in the ignored local `.env`. Create three separate wallets using your wallet's Devnet flow and copy their public addresses. The market creator must be the intended resolver. The LP can deposit separately. Set budgets based on the intended order, liquidity amount, rent and fee estimates. One SOL is 1,000,000,000 lamports and one mUSDC is 1,000,000 atoms. Run the read-only checks before requesting approval for funding. The official builder kit documents the mUSDC faucet. No faucet operation is part of these scripts. [PREDICT builder kit](https://predict-pm-amm.dev/hackathon.md)

See [the handoff](HANDOFF.md), [architecture](docs/ARCHITECTURE.md), [integration findings](docs/INTEGRATION_STATUS.md) and [Phase B1 results](docs/PHASE_B1_REPORT.md).
