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
- `set_market_status` requires a fresh observation to activate. Paused markets permit fresh publishes. Readers must evaluate `stale` at observation time, since an active status can outlast its price. Status applies to this registry alone. `venuePriceLinked` remains false pending on-chain proof. Record independent signatures and slots if a future workflow publishes to both programs.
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

## Backend integration

1. Build in `perp/` on Node.js 24.23.0 and pnpm 11.25.0 using `pnpm install --frozen-lockfile` and `pnpm build`. Install `file:../perp` or the tarball from `pnpm pack` in B's checkout. Both package formats expose ESM, declarations, and `@compute-market/perp/idl/compute_market.json`.
2. Inject `createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://api.devnet.solana.com' })` at backend startup. Wire any configured RPC URL from backend server settings. The SDK reads `registryRpcUrl` from factory config, requires no environment variables, and uses no signer. Select B's deterministic mock adapter separately when B is running in mock mode.
3. Map `registryAvailability(await adapter.getRegistry('h100-perp'))` to `customRegistry`. Map `getMarket('h100-perp')` to venue capabilities. Keep the oracle reference source `admin_test` visible as **Harga uji** and handle `stale` independently of market status.
4. Map `INVALID_INPUT`, `NOT_FOUND`, `UNSUPPORTED`, `RPC_UNAVAILABLE`, and `INTEGRATION_BLOCKED` to B's v1 error envelope. Preserve null values. Disable venue execution while blocked and leave prediction and calculator availability independent.

| Shared v1 method | Phase A3 behavior |
|---|---|
| `getMarket(marketId): Promise<MarketInfo>` | `blocked`, all venue capabilities false, unknown venue values null. |
| `getOraclePrice(marketId): Promise<OraclePrice>` | Venue price unavailable and stale. |
| `getRegistry(marketId): Promise<RegistryInfo \| null>` | Finalized Devnet custom registry. Missing configured RPC or incomplete pre-initialization returns null. RPC failures and inconsistent attested state return typed errors. |
| `registryAvailability(registry: RegistryInfo \| null): Availability` | Blocked for null, degraded for paused or stale data, ready for an active fresh registry. |
| `quote(input: QuoteRequest): Promise<Quote>` | `INTEGRATION_BLOCKED` for a valid request. |
| `open(input: OpenRequest)` / `close(input: CloseRequest): Promise<UnsignedTransaction>` | `INTEGRATION_BLOCKED` for a valid request. |
| `readPosition(input: PositionRequest): Promise<PositionSnapshot \| null>` | `INTEGRATION_BLOCKED` since position state cannot be verified. |
| `getCollateral(input: PositionRequest): Promise<CollateralInfo>` | All balance and observation fields null. |
| `deposit(input: CollateralRequest)` / `withdraw(input: CollateralRequest): Promise<UnsignedTransaction>` | `UNSUPPORTED` for a valid request. |
| `readSettlement(input: PositionRequest & { signature: string }): Promise<Settlement \| null>` | `INTEGRATION_BLOCKED` for a valid request. |

### Verified Devnet identity

| Account | Address |
|---|---|
| Compute Market program | `7BGtr5vxt6qfEpaiJB4fPcZ6B3ZHjfPFLqX1FUYJ3Q5J` |
| ProgramData | `AKdXHrfg5Ls18SRe48YoxsxoGPPM9uAmEAUeUsB6EoKr` |
| Config PDA | `3CLm7ZKtogpcqF9TTJAfM4ci6g2hd2PguLvYBEuFeJay` |
| H100 Market PDA | `CPiAd7Wb59316gihuhVY5HgyGQPVW6pTmCS2gxGimYyP` |
| Oracle PDA | `4FSuT5uNXd8TqNVMzkqyPkx3hUqFuZwpD4syTWs9rohR` |
| Registry admin and program upgrade authority | `8Amz9AzeDAT2DTp2oAy9Pys3amXpYzW5ZPGnUH57iXiu` |
| Oracle publisher | `HmNoRkVj5zPfA7NrcLfF7Ryo5jdCm6ABmih3FiA2RLFd` |

- Deployment finalized at slot `530768832`. [Devnet deployment signature](https://explorer.solana.com/tx/3BTLz6uQzAowcaRz6zMQwdxZa5KnMyJ8vPTxKBCQRGimFDL7Rd8ZAZb3Z8G84eogMNLnuXuSB1XdPXhcTjaHSS3E?cluster=devnet)
- Registry initialization and the sequence `1` publication finalized at slot `530769260`. The reference was `3500000` atoms at scale 6, `3.50 USD/GPU_HOUR`, and source `admin_test`. The observed time was `2026-12-08T08:55:33Z`. [Devnet setup and publication signature](https://explorer.solana.com/tx/2fJmuknToPMyo8hPteTtydER4kBYakyXyGiAuD9jWzuTv4sr9MRvwoQ6i4v3a3AFJTgsHUSyPxmzskoCqfE9ftNF?cluster=devnet)
- A3 rechecked the finalized ELF and those signatures. The registry remained paused with a stale reference, a 60-second freshness window, and independent Percolator status. [Manifest](manifests/h100-devnet.json) · [Live A3 evidence](evidence/registry-a3-devnet.json)

## Demo oracle runbook

1. From `perp/`, run `pnpm build` and `node scripts/registry-devnet.mjs oracle-status`. Check finalized registry status, publisher, price, sequence, chain time and publisher balance. The A3 check found a publisher balance of 0 lamports against a quoted fee of 5,000 lamports. Arrange separately approved Devnet funding and recheck the actual fee and balance.
2. Run `node scripts/registry-devnet.mjs oracle-update 3.80`. The argument is canonical decimal `USD/GPU_HOUR` with up to six fractional digits. The script derives atoms with integer arithmetic and reads the next sequence from finalized state. It checks the fee and simulates using the public publisher identity. This mode loads no wallet and broadcasts nothing.
3. Obtain explicit approval for the price and simulated sequence before publishing. From the operator checkout only, run `node scripts/registry-devnet.mjs oracle-update 3.80 --execute-approved 2` if the approved next sequence is `2`. Set `COMPUTE_MARKET_PRIVATE_DIR` to the protected directory containing `oracle_publisher-keypair.json` if using a different location. The publisher signs and pays. The script rechecks the sequence, fee, simulation and on-chain publisher before it signs. Keep this key out of backend settings, frontend code, packages and logs.
4. Save the reported public signature, price, sequence and last valid block height. The script sends once, verifies finalized status, checks the exact instruction and `PriceUpdated` event, and rereads the PDA at or after the finalized slot. If submission or confirmation is ambiguous, run `node scripts/registry-devnet.mjs oracle-reconcile "$SIGNATURE" 3.80 "$SEQUENCE"` with the recorded values. Resolve the original signature against finalized history and account state before approving a new one. A superseding observation is reported separately from the original publication.
5. Run `oracle-status` again immediately before showing the demo. Display the finalized slot, sequence, time, and **Harga uji** label. During the 60-second freshness window the new observation can be fresh while the registry remains `degraded` because the market is paused. Keep the demo limited to the custom registry while Percolator is blocked. [Solana confirmation guide](https://solana.com/developers/cookbook/transactions/confirmation)

## Acceptance and remaining venue work

| Gate | Result | Evidence or requirement |
|---|---|---|
| SC-1 | PASS | Finalized deployment, initialization and price update, exact ELF match, and live package reads. |
| PERP-1 | BLOCKED | Authorized H100 market access, verified market and collateral mint/decimals, quote direction, price and quantity units, ticks/lots, contract multiplier, margin and settlement denomination, and compatible oracle. |
| PERP-2 | BLOCKED | Verified liquidity, matcher context and keeper cadence. Confirm a real H100 long and read actual fill, entry price and margin. |
| PERP-3 | BLOCKED | Prove execution-time no-flip guarantees under concurrent fills and enforce the user's price limit on-chain. Reconcile the confirmed fill, remainder, realized PnL, fees and funding in the venue denomination. |

The operator simulation, signing boundaries and reconciliation have local test coverage. The live Devnet read and balance check passed. A3 performed no Devnet publication. B's mock remains an independent fixture path. [Phase A3 progress and test results](PROGRESS.md#phase-a3)
