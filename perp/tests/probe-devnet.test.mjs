import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair } from '@solana/web3.js';
import { probeDevnet } from '../scripts/probe-devnet.mjs';

const devnetGenesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
const reply = result => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));

test('probe refuses a different genesis before any account read', async () => {
  const methods = [];
  await assert.rejects(probeDevnet({}, async (_, request) => {
    methods.push(JSON.parse(request.body).method);
    return reply('incorrect-cluster');
  }), /genesis does not match/);
  assert.deepEqual(methods, ['getGenesisHash']);
});

test('probe refuses unrelated owners and preserves exact integer balance atoms', async () => {
  const wallet = Keypair.fromSeed(Buffer.alloc(32, 3)).publicKey.toBase58();
  const responses = [reply(devnetGenesis), reply({ context: { slot: 42 }, value: [
    { owner: wallet, executable: true }, null, { owner: wallet, executable: false },
  ] }), new Response('{"jsonrpc":"2.0","id":1,"result":{"context":{"slot":43},"value":9007199254740993}}')];
  const methods = [];
  const result = await probeDevnet({ PERP_DEVNET_TRADER: wallet }, async (_, request) => {
    methods.push(JSON.parse(request.body).method);
    return responses.shift();
  });
  assert.deepEqual(methods, ['getGenesisHash', 'getMultipleAccounts', 'getBalance']);
  assert.equal(result.programs.wrapper.verified, false);
  assert.equal(result.programs.matcher.verified, false);
  assert.equal(result.sampleMarket.verifiedOwner, false);
  assert.equal(result.sampleMarket.mint, null);
  assert.equal(result.signers.find(signer => signer.role === 'TRADER').balanceLamports, '9007199254740993');
});

test('probe redacts URLs from transport and RPC failures', async () => {
  const env = { PERP_DEVNET_RPC_URL: 'https://rpc.example/?key=secret-fixture' };
  await assert.rejects(probeDevnet(env, async url => {
    throw new Error(`Transport failed for ${url}`);
  }), { message: 'getGenesisHash failed (transport error).' });
  await assert.rejects(probeDevnet(env, async () => new Response(JSON.stringify({
    jsonrpc: '2.0', id: 1, error: { code: -32005, message: env.PERP_DEVNET_RPC_URL },
  }))), { message: 'getGenesisHash failed (RPC -32005).' });
});
