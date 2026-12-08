# Lotnox integration

The `integration/mvp` checkout contains two independently testable packages. `perp/` builds the `@compute-market/perp` SDK. `backend/` serves Shared Integration Contract v1.0. The contract defines the frontend HTTP boundary. [Shared contract](PRD-Developer-B.md)

## Install and build

Use Node.js 24.16.0 or later in the 24.x line and pnpm 11.25.0. From the integration checkout root:

```powershell
Set-Location perp
pnpm install --frozen-lockfile
pnpm build
Set-Location ../backend
pnpm install --frozen-lockfile
pnpm build
```

The SDK build includes the IDL, declarations and ESM entry point. The package includes the registry manifest. The integration backend installs it as the optional `file:../perp` dependency. Run the backend install again after rebuilding the sibling SDK to refresh the local package. The standalone backend can install its frozen lockfile without the sibling and serve the mock API.

## Start and test

From `backend/`, run one mode at a time on port 4000.

```powershell
$env:MODE = 'mock'
pnpm start
```

Run `pnpm smoke` in a second terminal in `backend/`. For the read-only Devnet registry, stop the mock instance and use:

```powershell
$env:MODE = 'devnet'
pnpm start
```

Devnet mode loads the installed SDK and reads the verified registry over public Solana Devnet RPC. `PERP_ADAPTER_ENTRY` can override the SDK with an absolute path to a reviewed build. `PORT` defaults to 4000 and `FRONTEND_ORIGIN` defaults to `http://localhost:3000`. The backend binds to loopback. Use `http://127.0.0.1:4000` as the frontend API base URL. The schema and interactive docs are available at `/openapi.json` and `/docs`.

Set the OrbitFlare Devnet RPC URL and any prediction rehearsal configuration in the ignored `backend/.env` using the example and handoff. The public server uses no operator signing keys. The registry reports its own status and oracle freshness. Trading readiness depends on verified venue evidence. [Backend handoff](backend/HANDOFF.md)

From `perp/`, run `pnpm typecheck`, `pnpm build` and `pnpm test`. Use `pnpm pack` to produce the SDK archive. From `backend/`, run `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build` and `pnpm export:contract`.

## Integration gates

Developer F can use the v1 endpoints, mock flows and exported examples. Live perpetual trading needs the verified H100 market, collateral, price and quantity scales, oracle linkage, instruction and execution verification, and safe-close evidence. Funded PREDICT operations require OrbitFlare and an approved funded flow. Public Solana Devnet supplies independent read-only recovery evidence. Recovery preserves the original intent when evidence is unavailable. [Integration report](backend/docs/AB_INTEGRATION_REPORT.md)
