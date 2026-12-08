import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import anchor from '@coral-xyz/anchor';
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';
import bs58 from 'bs58';
import { createPerpAdapter, PerpError, registryAvailability } from '@compute-market/perp';
import publicIdl from '@compute-market/perp/idl/compute_market.json' with { type: 'json' };
import { devnetGenesis, readRegistrySnapshot, registryAddresses, registryIdl, registryProgram } from '../dist/registry.js';
import { oracleStatus, parseOraclePrice, reconcileOracleUpdate, updateOracle } from '../scripts/oracle-operator.mjs';

const { BN, BorshAccountsCoder } = anchor;
const coder = new BorshAccountsCoder(registryIdl);
const addresses = registryAddresses();
const admin = Keypair.fromSeed(Buffer.alloc(32, 1)).publicKey;
const publisherFixture = Keypair.fromSeed(Buffer.alloc(32, 2));
const publisher = publisherFixture.publicKey;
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
  const { now = time, pendingAdmin = null, linkedMarket = addresses.market, sequence = 1, paused = false,
    observedSlot = 10, clockSlot = 11, priceAtoms = 3_500_000, version = 1, priceScale = 6 } = options;
  const program = Buffer.alloc(36);
  program.writeUInt32LE(2);
  addresses.programData.toBuffer().copy(program, 4);
  const clock = Buffer.alloc(40);
  clock.writeBigUInt64LE(BigInt(clockSlot));
  clock.writeBigInt64LE(BigInt(now), 32);
  return [
    dataAccount(program, loader, true),
    await encode('Config', { version, admin, pending_admin: pendingAdmin, bump: addresses.configBump }),
    await encode('Market', { config: addresses.config, market_id: [...Buffer.from('h100-perp')],
      venue: null, status: variant('MarketStatus', paused ? 0 : 1), bump: addresses.marketBump }),
    await encode('Oracle', { market: linkedMarket, publisher, pending_publisher: null,
      price_atoms: new BN(sequence === 0 ? 0 : priceAtoms), scale: priceScale, unit: variant('PriceUnit', 0),
      source: variant('PriceSource', 0), sequence: new BN(sequence), slot: new BN(sequence === 0 ? 0 : observedSlot),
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
  assert.deepEqual(publicIdl, registryIdl);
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

test('attested registry rejects a disappeared account and stale RPC context', async () => {
  for (const index of [0, 1, 2, 3]) {
    const value = await accounts();
    value[index] = null;
    const connection = { ...rpc(value), async getMultipleAccountsInfoAndContext() {
      return { context: { slot: 530769260 }, value };
    } };
    await assert.rejects(readRegistrySnapshot(connection), { code: 'INTEGRATION_BLOCKED' });
  }
  const value = await accounts();
  const connection = { ...rpc(value), async getMultipleAccountsInfoAndContext(_keys, config) {
    assert.deepEqual(config, { commitment: 'finalized', minContextSlot: 12 });
    return { context: { slot: 11 }, value };
  } };
  await assert.rejects(readRegistrySnapshot(connection, 12), { code: 'INTEGRATION_BLOCKED' });
});

test('validates version, scale, finalized clock provenance, and the exact freshness boundary', async () => {
  for (const options of [{ version: 2 }, { priceScale: 5 }, { now: time - 1 }, { observedSlot: 12 }, { clockSlot: 12 }]) {
    await assert.rejects(readRegistrySnapshot(rpc(await accounts(options))), { code: 'INTEGRATION_BLOCKED' });
  }
  const snapshot = async opts => (await readRegistrySnapshot(rpc(await accounts(opts)))).registry;
  const pausedFresh = await snapshot({ now: time + 60, paused: true });
  assert.equal(pausedFresh.referencePrice.stale, false);
  assert.equal(registryAvailability(pausedFresh), 'degraded');
  assert.equal(registryAvailability(await snapshot({ now: time + 60 })), 'ready');
  assert.equal(registryAvailability(await snapshot({ now: time + 61 })), 'degraded');
});

test('adapter reports a sanitized RPC outage and keeps the trading capability blocked', async t => {
  // A transport fixture throws deliberately. The URL and underlying error must stay out of PerpError.
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('synthetic internal connection diagnostic'); });
  const adapter = createPerpAdapter({ mode: 'devnet', registryRpcUrl: 'https://rpc.example' });
  await assert.rejects(adapter.getRegistry('h100-perp'), error => error instanceof PerpError
    && error.code === 'RPC_UNAVAILABLE' && !error.message.includes('synthetic') && !error.message.includes('rpc.example'));
  assert.equal((await adapter.getMarket('h100-perp')).availability, 'blocked');
});

test('operator converts decimal prices exactly and rejects invalid units or precision', () => {
  assert.deepEqual(parseOraclePrice('3.50'), { atoms: '3500000', scale: 6, unit: 'USD/GPU_HOUR' });
  assert.equal(parseOraclePrice('0.000001').atoms, '1');
  assert.equal(parseOraclePrice('1000000').atoms, '1000000000000');
  for (const value of ['0', '0.0000001', '1000000.000001', '+3.5', '03.50', '3.50\n', '3.5 USD', '3.5e0', 3.5]) {
    assert.throws(() => parseOraclePrice(value));
  }
});

async function operatorRpc({ balance = 20_000, simulateError = null, ambiguous = false, superseded = false } = {}) {
  const before = await accounts({ paused: true });
  const after = await accounts({ paused: true, sequence: superseded ? 3 : 2, observedSlot: superseded ? 13 : 12,
    clockSlot: 13, priceAtoms: superseded ? 3_900_000 : 3_800_000 });
  const blockhash = PublicKey.default.toBase58();
  const calls = [];
  let transaction;
  let signature;
  const eventId = registryIdl.events.find(event => event.name === 'PriceUpdated').discriminator;
  const event = Buffer.concat([Buffer.from(eventId), new anchor.BorshCoder(registryIdl).types.encode('PriceUpdated', {
    market: addresses.market, oracle: addresses.oracle, authority: publisher, price_atoms: new BN(3_800_000),
    scale: 6, unit: variant('PriceUnit', 0), source: variant('PriceSource', 0), sequence: new BN(2),
    slot: new BN(12), unix_timestamp: new BN(time),
  })]);
  const connection = {
    async getGenesisHash() { return devnetGenesis; },
    async getMultipleAccountsInfoAndContext(_keys, config) {
      if (signature) assert.deepEqual(config, { commitment: 'finalized', minContextSlot: 12 });
      return signature ? { context: { slot: 13 }, value: after } : { context: { slot: 11 }, value: before };
    },
    async getLatestBlockhash(config) { assert.equal(config.minContextSlot, 11); return { blockhash, lastValidBlockHeight: 20 }; },
    async getFeeForMessage(message) {
      assert.equal(message.header.numRequiredSignatures, 1);
      assert(message.staticAccountKeys[0].equals(publisher));
      return { value: 5_000 };
    },
    async getBalanceAndContext(key, config) {
      assert(key.equals(publisher));
      assert.equal(config.commitment, 'finalized');
      return { value: balance, context: { slot: 11 } };
    },
    async simulateTransaction(unsigned, config) {
      calls.push('simulate');
      assert(unsigned.signatures[0].every(byte => byte === 0));
      assert.deepEqual(config, { commitment: 'finalized', minContextSlot: 11, sigVerify: false });
      return { context: { slot: 11 }, value: { err: simulateError } };
    },
    async sendRawTransaction(bytes, options) {
      calls.push('send');
      assert.equal(options.maxRetries, 0);
      transaction = VersionedTransaction.deserialize(bytes);
      signature = bs58.encode(transaction.signatures[0]);
      if (ambiguous) throw new Error('in-memory transport timeout');
      return signature;
    },
    async confirmTransaction(strategy, commitment) {
      calls.push('confirm');
      assert.deepEqual(strategy, { blockhash, lastValidBlockHeight: 20, signature });
      assert.equal(commitment, 'finalized');
      return { value: { err: null } };
    },
    async getSignatureStatuses(signatures, config) {
      assert.deepEqual(signatures, [signature]);
      assert.equal(config.searchTransactionHistory, true);
      return { value: [{ err: null, slot: 12, confirmationStatus: 'finalized' }] };
    },
    async getTransaction(candidate, config) {
      assert.equal(candidate, signature);
      assert.deepEqual(config, { commitment: 'finalized', maxSupportedTransactionVersion: 0 });
      const logs = [`Program ${registryProgram} invoke [1]`, `Program data: ${event.toString('base64')}`, `Program ${registryProgram} success`];
      return { slot: 12, meta: { err: null, logMessages: logs }, transaction: { signatures: [signature], message: transaction.message } };
    },
  };
  return { connection, calls };
}

test('operator reads status and simulates with no signer, broadcast, or status change', async () => {
  const { connection, calls } = await operatorRpc();
  const status = await oracleStatus(connection);
  assert.equal(status.sequence, '1');
  assert.equal(status.publisherBalanceLamports, '20000');
  assert.equal(status.registry.status, 'paused');
  const result = await updateOracle(connection, parseOraclePrice('3.80'), undefined,
    () => assert.fail('Simulation must not load a keypair'), () => {});
  assert.equal(result.state, 'simulated');
  assert.equal(result.sequence, '2');
  assert.deepEqual(calls, ['simulate']);
});

test('operator rejects mismatched approvals, unfunded payers, failed simulation, and a substituted signer', async () => {
  const price = parseOraclePrice('3.80');
  const noKey = () => assert.fail('Must not load a keypair');
  const noLog = () => {};
  for (const [options, sequence, pattern, steps] of [
    [{}, '3', /differs from the approved sequence/, []],
    [{ balance: 0 }, '2', /enough Devnet SOL/, []],
    [{ simulateError: 'test-only error' }, '2', /simulation failed/, ['simulate']],
  ]) {
    const { connection, calls } = await operatorRpc(options);
    await assert.rejects(updateOracle(connection, price, sequence, noKey, noLog), pattern);
    assert.deepEqual(calls, steps);
  }
  const { connection, calls } = await operatorRpc();
  await assert.rejects(updateOracle(connection, price, '2', () => ({ publicKey: admin }), noLog), /does not match/);
  assert.deepEqual(calls, ['simulate']);
});

test('operator sends once, attributes the finalized event, and rejects a mismatched reconciliation', async () => {
  const price = parseOraclePrice('3.80');
  const { connection, calls } = await operatorRpc();
  const output = [];
  const result = await updateOracle(connection, price, '2', () => publisherFixture, line => output.push(JSON.parse(line)));
  assert.deepEqual(calls, ['simulate', 'send', 'confirm']);
  assert.equal(result.state, 'finalized_reconciled');
  assert.equal(result.current.registry.status, 'paused');
  assert.equal(result.current.registry.referencePrice.stale, false);
  assert.equal(output.find(line => line.state === 'signed').signature, result.signature);
  await assert.rejects(reconcileOracleUpdate(connection, result.signature, parseOraclePrice('3.90'), '2'), /instruction differs/);
});

test('operator preserves the original signature on ambiguous submission and can detect a superseding observation', async () => {
  const price = parseOraclePrice('3.80');
  const { connection, calls } = await operatorRpc({ ambiguous: true, superseded: true });
  const output = [];
  await assert.rejects(updateOracle(connection, price, '2', () => publisherFixture, line => output.push(JSON.parse(line))),
    /Reconcile the original signature/);
  assert.deepEqual(calls, ['simulate', 'send']);
  const signature = output.find(line => line.state === 'signed').signature;
  const result = await reconcileOracleUpdate(connection, signature, price, '2');
  assert.equal(result.state, 'finalized_superseded');
  assert.equal(result.publication.sequence, '2');
  assert.equal(result.current.sequence, '3');
  assert.deepEqual(calls, ['simulate', 'send']);
});
