import assert from 'node:assert/strict';
import { createPerpAdapter, PerpError, registryAvailability } from '@compute-market/perp';
import type { Availability, CloseRequest, CollateralRequest, OpenRequest, PerpAdapter } from '@compute-market/perp';
import idl from '@compute-market/perp/idl/compute_market.json' with { type: 'json' };

const marketId = 'h100-perp';
const adapter: PerpAdapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://api.devnet.solana.com' });
const market = await adapter.getMarket(marketId);
assert.equal(market.availability, 'blocked');
assert.equal(market.marketAddress, null);
assert(Object.values(market.capabilities).every(flag => flag === false));
assert.equal((await adapter.getOraclePrice(marketId)).price, null);
assert.equal(await createPerpAdapter({ mode: 'devnet' }).getRegistry(marketId), null);
assert.throws(() => Reflect.apply(createPerpAdapter, undefined, [{ mode: 'mock' }]),
  (error: unknown) => error instanceof PerpError && error.code === 'INVALID_INPUT');

// Syntax-only local fixture. These requests must terminate before any venue interaction.
const wallet = '11111111111111111111111111111111';
const close: CloseRequest = { marketId, wallet, size: { atoms: '1', scale: 0, unit: 'CONTRACT' },
  limitPrice: { atoms: '3500000', scale: 6, unit: 'USD/GPU_HOUR' } };
const open: OpenRequest = { ...close, side: 'long', quote: {
  marketId, side: 'long', requestedSize: close.size, estimatedFillSize: null, estimatedPrice: null,
  limitPrice: close.limitPrice, fee: null, margin: null, expiresAt: '2026-12-08T00:00:00Z', source: 'mock',
  observedSlot: null, liquidationPrice: null, warnings: [],
} };
const collateral: CollateralRequest = { marketId, wallet, amount: { atoms: '1', decimals: 6, mint: wallet, symbol: 'TEST' } };
const blocked = (error: unknown): boolean => error instanceof PerpError && error.code === 'INTEGRATION_BLOCKED';
const unsupported = (error: unknown): boolean => error instanceof PerpError && error.code === 'UNSUPPORTED';
await assert.rejects(adapter.quote(open), blocked);
await assert.rejects(adapter.open(open), blocked);
await assert.rejects(adapter.close(close), blocked);
await assert.rejects(adapter.readPosition({ marketId, wallet }), blocked);
await assert.rejects(adapter.deposit(collateral), unsupported);
await assert.rejects(adapter.withdraw(collateral), unsupported);
assert.deepEqual(await adapter.getCollateral({ marketId, wallet }), { walletBalance: null, deposited: null, available: null, observedSlot: null });

const registry = await adapter.getRegistry(marketId);
assert(registry);
assert.equal(registry.programId, idl.address);
assert.equal(registry.venuePriceLinked, false);
assert.equal(registry.referencePrice.source, 'admin_test');
assert.equal(registry.referencePrice.price?.unit, 'USD/GPU_HOUR');
assert.equal(registry.referencePrice.price?.scale, 6);
assert(Number.isSafeInteger(registry.referencePrice.observedSlot));
assert(registry.referencePrice.observedAt);
assert(registry.evidenceSignatures.length >= 2);
const capability: Availability = registryAvailability(registry);
const expected = registry.status === 'active' && !registry.referencePrice.stale ? 'ready' : 'degraded';
assert.equal(capability, expected);
console.log(JSON.stringify({ programId: registry.programId, registryStatus: registry.status, customRegistry: capability,
  venue: market.availability, referencePrice: registry.referencePrice, evidenceSignatures: registry.evidenceSignatures }));
