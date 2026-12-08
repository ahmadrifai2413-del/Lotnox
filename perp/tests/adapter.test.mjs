import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair } from '@solana/web3.js';
import { createPerpAdapter, PerpError } from '@compute-market/perp';

const adapter = createPerpAdapter({ mode: 'devnet' });
const marketId = 'h100-perp';
const wallet = Keypair.fromSeed(Buffer.alloc(32, 1)).publicKey.toBase58();
const mint = Keypair.fromSeed(Buffer.alloc(32, 2)).publicKey.toBase58();
const order = {
  marketId, wallet, side: 'long',
  size: { atoms: '300', scale: 0, unit: 'CONTRACT' },
  limitPrice: { atoms: '3500000', scale: 6, unit: 'USD/GPU_HOUR' },
};
const matchesCode = code => error => error instanceof PerpError && error.code === code;

test('v1 exposes blocked venue and unknown values over the public package export', async () => {
  const market = await adapter.getMarket(marketId);
  assert.equal(market.network, 'devnet');
  assert.equal(market.availability, 'blocked');
  assert.equal(market.marketAddress, null);
  assert.equal(market.contractMultiplier, null);
  assert.equal(market.collateralMint, null);
  assert.ok(market.reason);
  assert.deepEqual(market.capabilities, { long: false, short: false, safeClose: false, deposit: false, withdraw: false });
  assert.deepEqual(await adapter.getOraclePrice(marketId), {
    price: null, source: 'venue', observedAt: null, observedSlot: null,
    stale: true, feedAddress: null, maxAgeSeconds: null,
  });
  assert.equal(await adapter.getRegistry(marketId), null);
  assert.deepEqual(await adapter.getCollateral({ marketId, wallet }), {
    walletBalance: null, deposited: null, available: null, observedSlot: null,
  });
});

test('venue outage cannot yield a trade, close, or a position observation', async () => {
  for (const operation of [adapter.quote(order), adapter.open(order), adapter.close(order), adapter.readPosition(order)]) {
    await assert.rejects(operation, matchesCode('INTEGRATION_BLOCKED'));
  }
});

test('standalone collateral operations return UNSUPPORTED and validate mint syntax', async () => {
  const request = { marketId, wallet, amount: { mint, decimals: 6, atoms: '1000000', symbol: 'TEST' } };
  await assert.rejects(adapter.deposit(request), matchesCode('UNSUPPORTED'));
  await assert.rejects(adapter.withdraw(request), matchesCode('UNSUPPORTED'));
  await assert.rejects(adapter.deposit({ ...request, amount: { ...request.amount, mint: '?' } }), matchesCode('INVALID_INPUT'));
});

test('rejects unsigned noncanonical, overflow, and malformed integer inputs', async () => {
  for (const atoms of ['0', '-1', '01', '+1', '1e3', '1.5', '1\n', 5, (1n << 128n).toString()]) {
    await assert.rejects(adapter.quote({ ...order, size: { ...order.size, atoms } }), matchesCode('INVALID_INPUT'));
  }
  await assert.rejects(adapter.close({ ...order, size: { ...order.size, scale: -1 } }), matchesCode('INVALID_INPUT'));
  await assert.rejects(adapter.close({ ...order, size: { ...order.size, unit: ' ' } }), matchesCode('INVALID_INPUT'));
});

test('rejects fixture mode, unknown markets, invalid wallets and signatures', async () => {
  assert.throws(() => createPerpAdapter({ mode: 'mock' }), matchesCode('INVALID_INPUT'));
  await assert.rejects(adapter.getMarket('other'), matchesCode('NOT_FOUND'));
  await assert.rejects(adapter.readPosition({ marketId, wallet: 'invalid-wallet' }), matchesCode('INVALID_INPUT'));
  await assert.rejects(adapter.readSettlement({ marketId, wallet, signature: '1' }), matchesCode('INVALID_INPUT'));
});
