# Developer A Phase A1 handoff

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
- `rotate_authority` and `rotate_oracle_publisher` require an authorized proposal and acceptance by the named successor. Config rotation uses the current admin as proposer. Publisher rotation uses the Config admin. The active authority retains its permissions until acceptance. Keep the admin and publisher roles separate when selecting successors.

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

## A2 entry points

The registry can advance independently of venue access. Install Anchor CLI 0.32.1 and verify the current Devnet SBF build requirements. The public Devnet RPC returned `solana-core` `4.5.0-rc.1` during A1. Set `COMPUTE_MARKET_PROGRAM_ID` from the selected keypair, then build SBF, generate the Anchor IDL and TypeScript client, and run isolated tests covering initializer takeover, duplicate initialization, wrong PDA/owner/mint/signer and status transitions. For deployment, use a distinct approved Devnet signer and verify the resulting executable, account owners and signatures. Populate registry and venue manifest values from their own evidence. [Anza SBF tooling and architecture requirements](https://github.com/anza-xyz/cargo-build-sbf)
