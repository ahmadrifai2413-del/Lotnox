# Compute Market perp

Phase A1 contains the independent Anchor registry/oracle, a read-only Percolator Devnet probe, and the v1 TypeScript adapter boundary. The H100 market is blocked pending verification of its venue accounts and execution rules. See [progress](PROGRESS.md), [the phase plan](IMPLEMENTATION_PLAN.md), and [the A2 handoff](HANDOFF.md).

## Local build and verification

Use Node.js 24.23.0 and pnpm 11.25.0. Developer B/F toolchains were unavailable in this workspace, so the cross-team Node version remains to be confirmed.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm probe:devnet
```

The probe defaults to the public Devnet endpoint. Copy `.env.example` to `.env` to configure a Devnet HTTPS endpoint or optional public signer addresses. It checks genesis before reading any accounts, then verifies the pinned SDK program IDs, program accounts, reference market owner and layout, and legacy SPL mint. Money observed by the probe is emitted as canonical integer strings. The optional signer check reads fee balances. Key ownership and signing authority require separate verification. [Market manifest](manifests/h100-devnet.json) · [Recorded RPC observation](evidence/devnet-probe.json)

Rust host checks run from `contracts/` with Rust 1.92.0. On Windows use WSL. The `host-tests` feature uses a deterministic test-only program identity and rejects SBF and IDL builds. Use the public key from the selected program keypair for an SBF build. Keep that keypair outside source control. [Anchor 0.32.1 toolchain notes](https://www.anchor-lang.com/docs/updates/release-notes/0-32-1)

```sh
cargo fmt --all -- --check
cargo test --locked --workspace --features host-tests
```

## Package boundary

Build the package with `pnpm build` before linking `file:../perp` from the backend. The package emits ESM and TypeScript declarations. Section III of Shared Integration Contract v1.0 defines its public methods and types.

```ts
import { createPerpAdapter } from '@compute-market/perp';

const adapter = createPerpAdapter({ mode: 'devnet' });
const market = await adapter.getMarket('h100-perp');
```

The A1 factory requires Devnet mode and needs no signer or RPC configuration. It exposes a blocked market, a stale oracle with unknown price, unknown collateral balances, and an absent registry deployment. Quote, open, close, position, and settlement methods report `INTEGRATION_BLOCKED` for valid input. Standalone deposit and withdraw report `UNSUPPORTED`. RPC configuration belongs to the read-only probe at this stage. See the handoff for prerequisites to enable real reads and trading.
