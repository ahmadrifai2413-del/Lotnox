import { readFileSync } from 'node:fs';
import { BorshAccountsCoder } from '@coral-xyz/anchor';
import type { BN, Idl } from '@coral-xyz/anchor';
import { Connection, PublicKey, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import type { AccountInfo } from '@solana/web3.js';
import bs58 from 'bs58';
import generatedIdl from './generated/compute_market.json' with { type: 'json' };
import type { Availability, RegistryInfo } from './types.js';

export const registryIdl = generatedIdl as Idl;
export const devnetGenesis = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const registryProgram = new PublicKey(registryIdl.address);
const loader = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const sysvarOwner = new PublicKey('Sysvar1111111111111111111111111111111111111');
const marketSeed = Buffer.from('h100-perp');
const coder = new BorshAccountsCoder(registryIdl);
const maxPriceAtoms = 1_000_000_000_000n;
const registryManifest = JSON.parse(readFileSync(new URL('../manifests/h100-devnet.json', import.meta.url), 'utf8')) as {
  network: string;
  registry: { verification: string; programId: string | null; configPda: string | null; marketPda: string | null;
    oraclePda: string | null; initializationSlot?: number; evidenceSignatures: string[] };
};

type ConfigData = { version: number; admin: PublicKey; pending_admin: PublicKey | null; bump: number };
type MarketData = { config: PublicKey; market_id: number[]; status: object; bump: number };
type OracleData = { market: PublicKey; publisher: PublicKey; pending_publisher: PublicKey | null;
  price_atoms: BN; scale: number; unit: object; source: object; sequence: BN; slot: BN;
  unix_timestamp: BN; max_age_seconds: number; bump: number };

export class RegistryReadError extends Error {
  constructor(readonly code: 'INVALID_INPUT' | 'RPC_UNAVAILABLE' | 'INTEGRATION_BLOCKED', message: string) {
    super(message);
  }
}

export function registryAddresses() {
  const [config, configBump] = PublicKey.findProgramAddressSync([Buffer.from('config')], registryProgram);
  const [market, marketBump] = PublicKey.findProgramAddressSync([Buffer.from('market'), marketSeed], registryProgram);
  const [oracle, oracleBump] = PublicKey.findProgramAddressSync([Buffer.from('oracle'), market.toBuffer()], registryProgram);
  const [programData] = PublicKey.findProgramAddressSync([registryProgram.toBuffer()], loader);
  return { config, configBump, market, marketBump, oracle, oracleBump, programData };
}

export function createRegistryConnection(url: string): Connection {
  let rpcUrl: URL;
  try {
    rpcUrl = new URL(url);
    if (rpcUrl.protocol !== 'https:' || rpcUrl.username || rpcUrl.password || rpcUrl.hash) throw new Error();
  } catch {
    throw new RegistryReadError('INVALID_INPUT', 'Use a valid HTTPS Devnet RPC URL.');
  }
  return new Connection(rpcUrl.toString(), {
    commitment: 'finalized',
    disableRetryOnRateLimit: true,
    fetch: (request, options) => fetch(request, { ...options, redirect: 'error', signal: AbortSignal.timeout(20_000) }),
  });
}

export async function requireDevnet(connection: Pick<Connection, 'getGenesisHash'>): Promise<void> {
  let genesis: string;
  try {
    genesis = await connection.getGenesisHash();
  } catch {
    throw new RegistryReadError('RPC_UNAVAILABLE', 'Could not verify the registry RPC cluster.');
  }
  if (genesis !== devnetGenesis) {
    throw new RegistryReadError('INTEGRATION_BLOCKED', 'The registry RPC is not Solana Devnet.');
  }
}

function invalidSnapshot(): never {
  throw new RegistryReadError('INTEGRATION_BLOCKED', 'Registry account state failed verification.');
}

function decode<T>(name: string, account: AccountInfo<Buffer>): T {
  if (!account.owner.equals(registryProgram) || account.executable || account.data.length !== coder.size(name)) {
    return invalidSnapshot();
  }
  return coder.decode<T>(name, account.data);
}

export function registryAccountSizes(): number[] {
  return ['Config', 'Market', 'Oracle'].map(name => coder.size(name));
}

export function verifyRegistryExecutable(account: AccountInfo<Buffer>, programData: PublicKey): boolean {
  return account.owner.equals(loader) && account.executable && account.data.length === 36
    && account.data.readUInt32LE(0) === 2 && account.data.subarray(4).equals(programData.toBuffer());
}

function attestedRegistry(addresses: ReturnType<typeof registryAddresses>, observedSlot: number): boolean {
  const { network, registry } = registryManifest;
  return network === 'devnet' && registry.verification === 'VERIFIED_FINALIZED'
    && registry.programId === registryProgram.toBase58() && registry.configPda === addresses.config.toBase58()
    && registry.marketPda === addresses.market.toBase58() && registry.oraclePda === addresses.oracle.toBase58()
    && registry.initializationSlot !== undefined && Number.isSafeInteger(registry.initializationSlot)
    && registry.initializationSlot > 0 && observedSlot >= registry.initializationSlot;
}

export async function readRegistrySnapshot(
  connection: Pick<Connection, 'getGenesisHash' | 'getMultipleAccountsInfoAndContext'>, minContextSlot?: number,
) {
  await requireDevnet(connection);
  const addresses = registryAddresses();
  let snapshot;
  try {
    snapshot = await connection.getMultipleAccountsInfoAndContext(
      [registryProgram, addresses.config, addresses.market, addresses.oracle, SYSVAR_CLOCK_PUBKEY],
      minContextSlot === undefined ? 'finalized' : { commitment: 'finalized', minContextSlot },
    );
  } catch {
    throw new RegistryReadError('RPC_UNAVAILABLE', 'Could not read the finalized registry accounts.');
  }
  const [program, config, market, oracle, clock] = snapshot.value;
  const observedSlot = snapshot.context.slot;
  if (snapshot.value.length !== 5 || !Number.isSafeInteger(observedSlot) || observedSlot < (minContextSlot ?? 0)) {
    return invalidSnapshot();
  }
  const attested = attestedRegistry(addresses, observedSlot);
  if (attested && (!program || !config || !market || !oracle)) return invalidSnapshot();
  if (!program && !config && !market && !oracle) return null;
  if (!program || !verifyRegistryExecutable(program, addresses.programData)) return invalidSnapshot();

  try {
    const configData = config ? decode<ConfigData>('Config', config) : null;
    const marketData = market ? decode<MarketData>('Market', market) : null;
    const oracleData = oracle ? decode<OracleData>('Oracle', oracle) : null;
    if (configData && (configData.version !== 1 || configData.bump !== addresses.configBump
        || configData.admin.equals(PublicKey.default) || configData.pending_admin?.equals(configData.admin)
        || configData.pending_admin?.equals(PublicKey.default))) {
      return invalidSnapshot();
    }
    if (marketData && (!configData || !marketData.config.equals(addresses.config)
        || marketData.bump !== addresses.marketBump || !Buffer.from(marketData.market_id).equals(marketSeed))) {
      return invalidSnapshot();
    }
    if (!oracleData) return null;
    if (!configData || !marketData || !oracleData.market.equals(addresses.market)
        || oracleData.bump !== addresses.oracleBump || oracleData.publisher.equals(PublicKey.default)
        || oracleData.publisher.equals(configData.admin) || configData.pending_admin?.equals(oracleData.publisher)
        || oracleData.pending_publisher?.equals(configData.admin)
        || oracleData.pending_publisher?.equals(oracleData.publisher)
        || oracleData.pending_publisher?.equals(PublicKey.default)
        || (oracleData.pending_publisher && configData.pending_admin?.equals(oracleData.pending_publisher))
        || oracleData.scale !== 6 || !('UsdPerGpuHour' in oracleData.unit) || !('AdminTest' in oracleData.source)
        || !Number.isSafeInteger(oracleData.max_age_seconds) || oracleData.max_age_seconds < 1
        || oracleData.max_age_seconds > 3_600) {
      return invalidSnapshot();
    }
    if (!clock || !clock.owner.equals(sysvarOwner) || clock.executable || clock.data.length !== 40) return invalidSnapshot();

    const status = 'Paused' in marketData.status ? 'paused' : 'Active' in marketData.status ? 'active' : null;
    if (!status) return invalidSnapshot();
    const price = BigInt(oracleData.price_atoms.toString());
    const updatedSlot = BigInt(oracleData.slot.toString());
    const timestamp = BigInt(oracleData.unix_timestamp.toString());
    const sequence = BigInt(oracleData.sequence.toString());
    const clockSlot = clock.data.readBigUInt64LE(0);
    const clockUnixTimestamp = clock.data.readBigInt64LE(32);
    const age = clockUnixTimestamp - timestamp;
    if (clockSlot > BigInt(observedSlot) || updatedSlot > clockSlot || age < 0n
        || price > maxPriceAtoms || timestamp < 0n || timestamp > 8_640_000_000_000n
        || ((status === 'active' || attested) && sequence === 0n)
        || (sequence === 0n ? price !== 0n || updatedSlot !== 0n || timestamp !== 0n : price === 0n || updatedSlot === 0n)) {
      return invalidSnapshot();
    }

    const registry: RegistryInfo = {
      programId: registryProgram.toBase58(), marketPda: addresses.market.toBase58(), oraclePda: addresses.oracle.toBase58(),
      status, venuePriceLinked: false, evidenceSignatures: attested
        ? registryManifest.registry.evidenceSignatures.filter(signature => bs58.decodeUnsafe(signature)?.length === 64) : [],
      referencePrice: {
        price: sequence === 0n ? null : { atoms: price.toString(), scale: 6, unit: 'USD/GPU_HOUR' },
        source: 'admin_test',
        observedAt: sequence === 0n ? null : new Date(Number(timestamp * 1_000n)).toISOString(),
        observedSlot: sequence === 0n ? null : Number(updatedSlot),
        stale: sequence === 0n || age > BigInt(oracleData.max_age_seconds),
        feedAddress: addresses.oracle.toBase58(), maxAgeSeconds: oracleData.max_age_seconds,
      },
    };
    return { registry, slot: observedSlot, clockSlot, clockUnixTimestamp, config: configData, market: marketData, oracle: oracleData };
  } catch {
    return invalidSnapshot();
  }
}

export function registryAvailability(registry: RegistryInfo | null): Availability {
  if (registry === null) return 'blocked';
  return registry.status === 'active' && !registry.referencePrice.stale ? 'ready' : 'degraded';
}
