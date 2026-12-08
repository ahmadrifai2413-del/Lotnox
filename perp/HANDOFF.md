# Developer A registry and Percolator handoff

## Registry and oracle

All PDAs are derived with the actual program ID. The contract starts with one stable `h100-perp` identifier.

| Account | Seeds | State and authority |
|---|---|---|
| Config | `b"config"` | Version, active admin, optional pending admin, canonical bump. The deployed program's upgrade authority signs initialization. |
| Market | `b"market"`, `b"h100-perp"` | Config pointer, fixed market ID, optional venue tuple, local status, bump. The active Config admin creates it paused and manages venue registration and status. |
| Oracle | `b"oracle"`, market PDA bytes | Market pointer, publisher and optional pending publisher, price atoms, scale, unit, source, sequence, slot, Unix timestamp, max age and bump. A separate publisher cosigns initialization and signs updates. |

- The initializer verifies the executable's actual Upgradeable BPF ProgramData address and upgrade authority. Anchor account initialization reserves each PDA once. Create the config while the deployment retains its upgrade authority.
- `register_venue` records a venue tuple once. It checks an executable venue, a nonempty data account owned by it, and an initialized legacy SPL mint, recording the mint decimals from the account. Verify the venue market layout and its configured collateral mint independently before registering. Venue registration records a mapping. The program has no venue CPI or custody.
- `initialize_oracle` sets a freshness limit between 1 and 3,600 seconds. Before the first publication, the stored sequence is zero. `update_price` uses the next sequence and a strictly later Clock slot with a nondecreasing Clock timestamp. `USD/GPU_HOUR` prices use scale 6 and accept 1 through 1,000,000,000,000 atoms. Publish events include authority, source, price, slot, and sequence. Every price is `admin_test` / **Harga uji**.
- `set_market_status` requires a fresh observation to activate. Paused markets permit fresh publishes. Readers must evaluate `stale` at observation time, since an active status can outlast its price. Status applies to this registry alone. `venuePriceLinked` remains false pending on-chain proof. A2 should record both signatures and independent slots if it publishes to both programs.
- `rotate_authority` and `rotate_oracle_publisher` require an authorized proposal and acceptance by the named successor. The active authority retains its permissions until acceptance. Admin rotation validates the canonical H100 oracle PDA, including before its initialization. Oracle initialization and both rotations enforce separation between active and pending admin and publisher roles.

## Percolator investigation

The playground app's pinned commit specifies SDK 8.0.0. The installed SDK matches the app's Devnet wrapper and matcher IDs and decoded the documented reference market via `isV17MarketAccount` and `parseWrapperConfigV17`. The observed mint belongs to that reference market. Use the manifest and evidence before applying any of its values to an H100 setup. The probe establishes executable ownership, sample ABI read compatibility, and mint decimals. An exact deployed-binary/source match, H100 account data, and H100 transaction ABI behavior are still unverified. [Pinned app package](https://github.com/dcccrypto/percolator-launch/blob/806c3bc3c4f188c964f1fe3441697adab673dbe1/app/package.json) · [Pinned program IDs](https://github.com/dcccrypto/percolator-launch/blob/806c3bc3c4f188c964f1fe3441697adab673dbe1/app/lib/program-ids.ts) · [Deployment notes](https://github.com/dcccrypto/percolator-launch/blob/806c3bc3c4f188c964f1fe3441697adab673dbe1/DEVNET-V2.md)

| Area | What A1 found | A2 verification |
|---|---|---|
| Access and signer | Public playground setup routes show a waitlist and its market API requires authentication. The workspace has no configured role keys or known role balances. | Obtain authorized playground access or a maintainer-provided Devnet market and configuration. Supply separate public role keys, check balances, and confirm actual signer authorities. |
| Oracle | SDK has `encodeConfigureAuthMark` and `encodePushAuthMark`. The latter expects the asset's oracle-authority signer and an observation sequence. Inferra's integration page responds. Its H100 feed account, publish rights and wrapper compatibility remain unverified. | Verify an H100 asset's oracle mode, authority, freshness, scale, inversion and observation sequence. Publish two authorized test observations and verify the executed reference. |
| LP and matcher | The SDK's signed `TradeCpi` binds portfolio IDs, position epochs, asset market ID, and matcher sequence, with signed quantity and E6 limit. The matcher is executable on Devnet. | Verify H100 LP portfolios, matcher program binding, context ownership, liquidity, spread, and fill limits. |
| Keeper | The pinned SDK exposes `encodePermissionlessCrank`. Its usable inputs and cadence depend on the actual market and oracle. | Verify H100 freshness, funding, permissions, and keeper cadence. Run the necessary stages with the approved keeper. |
| Safe close | `buildRebalanceReduceIx` and `planReduceOnlyExit` expose tag 44 `RebalanceReduce`. The SDK helper takes a reduction size and position epoch. Its arguments lack a user limit price. | Verify deployed execution-time reduction semantics with concurrent fills and enforce `CloseRequest.limitPrice` on-chain. Keep `safeClose` false pending both proofs. |
| Settlement | The v1 boundary retains settled fill and PnL fields independently from current positions. Actual H100 denominations and settlement artifacts remain unknown. | Compare confirmed transaction/state evidence to entry/exit prices, actual fill, remainder, collateral mint, and available funding/fees. Keep unknown costs null. |

## A2 integration and approval gates

The manifest records the finalized Devnet program and PDAs, the deployment and setup signatures, and the verified receipt. The SDK's `getRegistry` path reads the registry even while Percolator is blocked. B can map `registryAvailability()` into its existing `customRegistry` capability. The registry is currently `degraded` because its status is paused. `referencePrice.source` is `admin_test`, and `venuePriceLinked` remains false. Preserve the separation when pricing, quoting, or serving backend endpoints.

Use `node scripts/registry-devnet.mjs verify-deployment` to check the executable and finalized ELF bytes against the local artifact, and `node scripts/registry-devnet.mjs read` for the public registry. The oracle published 3.50 `USD/GPU_HOUR` at slot `530769260` with a 60-second freshness limit. The recorded live adapter read shows the retained observation as stale. The guarded deploy and setup commands are first-deployment tools and reject existing accounts. Any future state-changing operations require separate approval. [Build evidence](evidence/registry-a2-build.md) · [Funded preflight](evidence/registry-a2-funded-preflight.json) · [Finalized receipts](evidence/registry-a2-finalized.json) · [Public adapter read](evidence/registry-a2-adapter-read.json)

Venue discovery can resume when an authorized H100 market address/configuration or legitimate access is available. The documented Percolator oracle roles and tag-44 exit helper do not establish a direct custom-oracle integration or user limit enforcement. [Venue evidence](evidence/percolator-a2.md)
