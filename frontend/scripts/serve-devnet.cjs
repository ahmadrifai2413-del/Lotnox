const { generateKeyPairSync, sign } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve, join } = require('node:path');
const root = resolve(process.env.LOTNOX_BACKEND_DIR);
const backend = createRequire(join(root, 'package.json'));
const { config } = backend('./dist/src/config/env.js');
const { createApp } = backend('./dist/src/app.js');
const { loadPerpAdapter } = backend('./dist/src/perp/load.js');
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
async function main() {
  const c = config();
  if (c.MODE !== 'devnet' || !c.ORBITFLARE_URL) throw Error('Devnet configuration required');
  const app = createApp({ config: c, perp: await loadPerpAdapter(c), logging: false });

  const { runtimeRpc } = backend('./dist/src/rpc/client.js');
  const { inspectWalletFunding } = backend('./dist/src/prediction/adapter.js');
  const { predictionCollateral } = backend('./dist/src/prediction/manifest.js');
  const { readSpec } = backend('./dist/src/prediction/runtime.js');
  const { address } = backend('./dist/src/api/contracts.js');
  const rpc = runtimeRpc(c);
  const asset = predictionCollateral(readSpec(c.PREDICTION_RUN_DIR).demoCollateralMint);
  app.get('/dashboard/funding/:wallet', async (request) => {
    const wallet = address.parse(request.params.wallet);
    const balance = await inspectWalletFunding(rpc, wallet, null, null, false, asset);
    return { data: { wallet, mint: asset.mint, availableAtoms: balance.availableMusdcAtoms, lamports: balance.lamports },
      meta: { network:'devnet',mode:'devnet',requestId:request.id } };
  });
  // Bind API responses to this backend instance even if a temporary tunnel expires.
  app.addHook('onSend', async (request, reply, payload) => {
    const nonce = request.query?.challenge;
    if (typeof nonce === 'string' && /^[a-f0-9-]{36}$/.test(nonce) && typeof payload === 'string') {
      const signed = sign(null, Buffer.from(nonce + '\n' + payload), privateKey);
      reply.header('x-lotnox-signature', signed.toString('base64'));
      reply.header('access-control-expose-headers', 'x-lotnox-signature');
      reply.header('cache-control', 'no-store');
    }
    return payload;
  });
  await app.listen({ host: '127.0.0.1', port: c.PORT });
  console.log('Verification key ' + publicKey.export({format:'jwk'}).x);
}
main().catch(() => { console.error('Demo API startup failed'); process.exitCode = 1; });
