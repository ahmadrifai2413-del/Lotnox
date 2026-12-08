import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { PublicKey } from '@solana/web3.js';
import { PROGRAM_IDS, isV17MarketAccount, parseWrapperConfigV17 } from '@percolatorct/sdk';

const manifest = JSON.parse(await readFile(new URL('../manifests/h100-devnet.json', import.meta.url), 'utf8'));
const loader = 'BPFLoaderUpgradeab1e11111111111111111111111';
const tokenProgram = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const signerRoles = ['DEPLOYER', 'ORACLE_PUBLISHER', 'LP', 'KEEPER', 'TRADER'];
const commitment = 'finalized';

function validateKey(value) {
  if (new PublicKey(value).toBase58() !== value) throw new Error('Non-canonical public key.');
  return value;
}

function summarizeProgram(address, account) {
  const owner = account?.owner ?? null;
  const executable = account?.executable ?? null;
  return { address, owner, executable, verified: owner === loader && executable === true };
}

export async function probeDevnet(env = process.env, fetchRpc = fetch) {
  let rpcUrl;
  try {
    rpcUrl = new URL(env.PERP_DEVNET_RPC_URL || manifest.rpc.publicUrl);
    if (rpcUrl.protocol !== 'https:' || rpcUrl.username || rpcUrl.password) throw new Error();
  } catch {
    throw new Error('Use a valid HTTPS Devnet RPC URL.');
  }

  async function rpc(method, params = []) {
    let response;
    try {
      response = await fetchRpc(rpcUrl, {
        method: 'POST',
        redirect: 'error',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      const code = error?.cause?.code;
      const reason = error?.name === 'TimeoutError' ? 'timeout' :
        (typeof code === 'string' && /^[A-Z0-9_]{1,32}$/.test(code) ? code : 'transport error');
      throw new Error(`${method} failed (${reason}).`);
    }
    if (!response.ok) throw new Error(`${method} failed (HTTP ${response.status}).`);
    let message;
    try {
      message = JSON.parse(await response.text(), (key, value, context) =>
        method === 'getBalance' && key === 'value' && typeof value === 'number' ? context.source : value);
    } catch {
      throw new Error(`${method} did not return valid JSON.`);
    }
    if (message?.jsonrpc !== '2.0' || message.id !== 1 || message.error || !Object.hasOwn(message, 'result')) {
      const code = Number.isSafeInteger(message?.error?.code) ? ` (RPC ${message.error.code})` : '';
      throw new Error(`${method} failed${code}.`);
    }
    return message.result;
  }

  const genesisHash = await rpc('getGenesisHash');
  if (genesisHash !== manifest.rpc.genesisHash) throw new Error('RPC genesis does not match Solana Devnet.');

  const { programId, matcherProgramId, referenceMarketForProbe } = manifest.venue;
  if (PROGRAM_IDS.devnet.percolator !== programId || PROGRAM_IDS.devnet.matcher !== matcherProgramId) {
    throw new Error('Pinned SDK and manifest Devnet program IDs disagree.');
  }

  const snapshot = await rpc('getMultipleAccounts', [
    [programId, matcherProgramId, referenceMarketForProbe], { encoding: 'base64', commitment },
  ]);
  const [wrapper, matcher, sample] = snapshot.value;
  const programs = { wrapper: summarizeProgram(programId, wrapper), matcher: summarizeProgram(matcherProgramId, matcher) };
  const sampleMarket = { address: referenceMarketForProbe, name: 'Percolator reference market',
    owner: sample?.owner ?? null, executable: sample?.executable ?? null,
    verifiedOwner: sample?.owner === programId && sample?.executable === false,
    layout: null, mint: null, decodeError: null };

  if (programs.wrapper.verified && sampleMarket.verifiedOwner) {
    let config;
    try {
      if (sample.data?.[1] !== 'base64') throw new Error();
      const data = Buffer.from(sample.data[0], 'base64');
      if (!isV17MarketAccount(data)) throw new Error();
      config = parseWrapperConfigV17(data);
      sampleMarket.layout = { dataLength: data.length, decoder: 'parseWrapperConfigV17',
        marketAdmin: config.marketauth.toBase58(), oracleMode: config.oracleMode,
        maxStalenessSeconds: config.maxStalenessSecs.toString() };
    } catch {
      sampleMarket.decodeError = 'Pinned SDK failed to decode the reference market';
    }
    if (config && sampleMarket.layout) {
      const mint = config.collateralMint.toBase58();
      const mintResponse = await rpc('getAccountInfo', [mint, { encoding: 'jsonParsed', commitment }]);
      const account = mintResponse.value;
      const decimals = account?.data?.parsed?.info?.decimals;
      const verified = account?.owner === tokenProgram && account.executable === false &&
        account.data?.parsed?.type === 'mint' && account.data.parsed.info.isInitialized === true &&
        Number.isInteger(decimals) && decimals >= 0 && decimals <= 255;
      sampleMarket.mint = { address: mint, slot: mintResponse.context.slot, owner: account?.owner ?? null,
        verified, decimals: verified ? decimals : null };
    }
  }

  const roles = signerRoles.map(role => {
    const address = env[`PERP_DEVNET_${role}`] || null;
    if (address) {
      try { validateKey(address); } catch { throw new Error(`Invalid public key for Devnet ${role}.`); }
    }
    return { role, address };
  });
  const addresses = roles.flatMap(role => role.address ? [role.address] : []);
  if (new Set(addresses).size !== addresses.length) throw new Error('Devnet signer roles must be distinct.');
  const signers = await Promise.all(roles.map(async ({ role, address }) => {
    if (!address) return { role, address, balanceLamports: null, slot: null, status: 'UNVERIFIED' };
    const { value, context } = await rpc('getBalance', [address, { commitment }]);
    if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) {
      throw new Error(`Invalid lamport balance for Devnet ${role}.`);
    }
    return { role, address, balanceLamports: value, slot: context.slot, status: 'BALANCE_OBSERVED' };
  }));

  return { observedAt: new Date().toISOString(), network: 'devnet', genesisHash, commitment,
    accountsSlot: snapshot.context.slot, sdkVersion: manifest.venue.sdkVersion, programs, sampleMarket,
    h100Market: { address: null, verification: 'UNVERIFIED' }, signers };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await probeDevnet(), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
