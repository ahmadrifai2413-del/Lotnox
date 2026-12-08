# Compute Market frontend

Compute Market compares the H100 rate a team pays its rental provider with the market’s reference rate. The F1 dashboard runs in local mock mode with H100 Perp and H100 YES/NO tabs, a bill calculator, and a demo wallet.

## Run locally

Use Node.js 22 LTS and pnpm 10.11.0. Run these commands from `frontend/`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [localhost:3000](http://localhost:3000). Mock mode is the default. You can copy `.env.example` to `.env.local` to make the demo configuration explicit. `NEXT_PUBLIC_DEFAULT_MARKET_TAB=prediction` opens YES/NO by default. The tabs also accept `?tab=perp` and `?tab=prediction`. Use `?scenario=stale`, `?scenario=missing`, or `?scenario=perp-blocked` for deterministic availability checks.

Choose **Try the 300-hour example**. The provider rises from $3.50 to $4.30 per hour, and the reference rises from $3.50 to $3.80. The extra bill is $240. A hypothetical 300-hour exposure offsets $90 before fees and funding. $150 of the increase remains before costs. Enter explicit zero costs to get a zero-cost net result. Empty costs remain unknown.

## Verify and build

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm e2e
```

Browser checks use Google Chrome. Set `PLAYWRIGHT_CHANNEL=msedge` to use Microsoft Edge. The tests save responsive screenshots in `evidence/`. See [the handoff](./handoff.md) for check results and integration instructions.

## Data boundaries

`lib/api/contract.ts` contains the v1 schemas used by F1 for capabilities, market and oracle reads, prediction reads, and bill simulations. The local mock provider validates the same envelope and fixtures in-process. No backend, wallet extension, signer, SOL, or RPC is required. The demo wallet only changes local UI state.

`NEXT_PUBLIC_APP_MODE=devnet` blocks the current F1 transport. The real HTTP adapter, verified market data, wallet adapter, quotes, and transaction lifecycle belong to subsequent phases. `NEXT_PUBLIC_API_BASE_URL` reserves the backend configuration from the shared contract.
