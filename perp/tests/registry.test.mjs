import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey } from '@solana/web3.js';
import { createPerpAdapter, PerpError, registryAvailability } from '@compute-market/perp';
import { devnetGenesis, readRegistrySnapshot, registryAddresses, registryIdl, registryProgram } from '../dist/registry.js';

const { BN, BorshAccountsCoder } = anchor;
const coder = new BorshAccountsCoder(registryIdl);
const addresses = registryAddresses();
const admin = Keypair.fromSeed(Buffer.alloc(32, 1)).publicKey;
const publisher = Keypair.fromSeed(Buffer.alloc(32, 2)).publicKey;
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const sysvarOwner = new PublicKey('Sysvar1111111111111111111111111111111111111');
const time = 1_796_688_000;

function dataAccount(data, owner = registryProgram, executable = false) {
  return { data, owner, executable, lamports: 1, rentEpoch: 0 };
}

function variant(name, index) {
  const type = registryIdl.types.find(type => type.name === name);
  return { [type.type.variants[index].name]: {} };
}

async function encode(name, value) {
  const padded = Buffer.alloc(coder.size(name));
  (await coder.encode(name, value)).copy(padded);
  return dataAccount(padded);
}

async function accounts(options = {}) {
  const { now = time, pendingAdmin = null, linkedMarket = addresses.market, sequence = 1, paused = false } = options;
  const program = Buffer.alloc(36);
  program.writeUInt32LE(2);
  addresses.programData.toBuffer().copy(program, 4);
  const clock = Buffer.alloc(40);
  clock.writeBigUInt64LE(11n);
  clock.writeBigInt64LE(BigInt(now), 32);
  return [
    dataAccount(program, loader, true),
    await encode('Config', { version: 1, admin, pending_admin: pendingAdmin, bump: addresses.configBump }),
    await encode('Market', { config: addresses.config, market_id: [...Buffer.from('h100-perp')],
      venue: null, status: variant('MarketStatus', paused ? 0 : 1), bump: addresses.marketBump }),
    await encode('Oracle', { market: linkedMarket, publisher, pending_publisher: null,
      price_atoms: new BN(sequence === 0 ? 0 : 3_500_000), scale: 6, unit: variant('PriceUnit', 0),
      source: variant('PriceSource', 0), sequence: new BN(sequence), slot: new BN(sequence === 0 ? 0 : 10),
      unix_timestamp: new BN(sequence === 0 ? 0 : time), max_age_seconds: 60, bump: addresses.oracleBump }),
    dataAccount(clock, sysvarOwner),
  ];
}

function rpc(value, genesis = devnetGenesis) {
  return { async getGenesisHash() { return genesis; },
    async getMultipleAccountsInfoAndContext(_keys, commitment) {
      assert.equal(commitment, 'finalized');
      return { context: { slot: 11 }, value };
    } };
}

test('the Anchor config, generated IDL and planned Devnet accounts agree', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifests/h100-devnet.json', import.meta.url), 'utf8'));
  const anchorConfig = await readFile(new URL('../contracts/Anchor.toml', import.meta.url), 'utf8');
  const planned = manifest.registry.planned;
  assert.equal(anchorConfig.match(/^compute_market\s*=\s*"([1-9A-HJ-NP-Za-km-z]+)"\s*$/m)?.[1], registryIdl.address);
  assert.equal(planned.programId, registryIdl.address);
  assert.equal(planned.programData, addresses.programData.toBase58());
  assert.equal(planned.configPda, addresses.config.toBase58());
  assert.equal(planned.marketPda, addresses.market.toBase58());
  assert.equal(planned.oraclePda, addresses.oracle.toBase58());
});

test('decodes the generated account schema and applies chain Clock freshness', async () => {
  const fresh = (await readRegistrySnapshot(rpc(await accounts()))).registry;
  assert.equal(fresh.programId, registryIdl.address);
  assert.equal(fresh.oraclePda, addresses.oracle.toBase58());
  assert.equal(fresh.venuePriceLinked, false);
  assert.deepEqual(fresh.evidenceSignatures, []);
  assert.deepEqual(fresh.referencePrice.price, { atoms: '3500000', scale: 6, unit: 'USD/GPU_HOUR' });
  assert.equal(fresh.referencePrice.source, 'admin_test');
  assert.equal(fresh.referencePrice.observedSlot, 10);
  assert.equal(registryAvailability(fresh), 'ready');
  const stale = (await readRegistrySnapshot(rpc(await accounts({ now: time + 61 })))).registry;
  assert.equal(stale.referencePrice.stale, true);
  assert.equal(registryAvailability(stale), 'degraded');
  const unpublished = (await readRegistrySnapshot(rpc(await accounts({ paused: true, sequence: 0 })))).registry;
  assert.equal(unpublished.referencePrice.price, null);
  assert.equal(unpublished.referencePrice.observedAt, null);
  assert.equal(registryAvailability(unpublished), 'degraded');
});

test('blocks an absent deployment and verifies account owners, discriminators, links and authority separation', async () => {
  assert.equal(await readRegistrySnapshot(rpc([null, null, null, null, null])), null);
  assert.equal(registryAvailability(null), 'blocked');
  for (const value of [await accounts({ linkedMarket: PublicKey.default }), await accounts({ pendingAdmin: publisher })]) {
    await assert.rejects(readRegistrySnapshot(rpc(value)), { code: 'INTEGRATION_BLOCKED' });
  }
  const wrongOwner = await accounts();
  wrongOwner[3].owner = PublicKey.default;
  await assert.rejects(readRegistrySnapshot(rpc(wrongOwner)), { code: 'INTEGRATION_BLOCKED' });
  const wrongDiscriminator = await accounts();
  wrongDiscriminator[3].data.fill(0, 0, 8);
  await assert.rejects(readRegistrySnapshot(rpc(wrongDiscriminator)), { code: 'INTEGRATION_BLOCKED' });
  const wrongLoaderAddress = await accounts();
  wrongLoaderAddress[0].data.fill(0, 4);
  await assert.rejects(readRegistrySnapshot(rpc(wrongLoaderAddress)), { code: 'INTEGRATION_BLOCKED' });
});

test('factory remains independent of registry RPC and refuses another cluster before reading accounts', async () => {
  assert.throws(() => createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'http://rpc.example' }),
    error => error instanceof PerpError && error.code === 'INVALID_INPUT');
  const adapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://rpc.example' });
  assert.equal((await adapter.getMarket('h100-perp')).availability, 'blocked');
  await assert.rejects(readRegistrySnapshot({ async getGenesisHash() { return 'other-cluster'; },
    async getMultipleAccountsInfoAndContext() { assert.fail('Must check genesis first'); } }),
  { code: 'INTEGRATION_BLOCKED' });
});

test('adapter reads the complete registry through the Devnet RPC boundary while trading stays blocked', async t => {
  const value = (await accounts()).map(account => ({ ...account, owner: account.owner.toBase58(),
    data: [account.data.toString('base64'), 'base64'] }));
  const methods = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const request = JSON.parse(options.body);
    methods.push(request.method);
    const result = request.method === 'getGenesisHash' ? devnetGenesis : { context: { slot: 11 }, value };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }));
  });
  const adapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://rpc.example' });
  const registry = await adapter.getRegistry('h100-perp');
  assert.deepEqual(methods, ['getGenesisHash', 'getMultipleAccounts']);
  assert.equal(registryAvailability(registry), 'ready');
  assert.equal(registry.referencePrice.source, 'admin_test');
  assert.equal((await adapter.getMarket('h100-perp')).availability, 'blocked');
  assert.equal((await adapter.getOraclePrice('h100-perp')).price, null);
});
