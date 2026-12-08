import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { createRegistryConnection, readRegistrySnapshot, RegistryReadError } from './registry.js';
import type { CloseRequest, CollateralRequest, PerpAdapter, PositionRequest, Side } from './types.js';

export type * from './types.js';
export { registryAvailability } from './registry.js';

export type PerpAdapterConfig = { mode: 'devnet'; registryRpcUrl?: string };
export type PerpErrorCode = 'INVALID_INPUT' | 'NOT_FOUND' | 'INTEGRATION_BLOCKED' | 'RPC_UNAVAILABLE' | 'UNSUPPORTED';

export class PerpError extends Error {
  constructor(readonly code: PerpErrorCode, message: string) {
    super(message);
    this.name = 'PerpError';
  }
}

const marketId = 'h100-perp';
const blockedReason = 'Percolator H100 market, collateral, and execution rules are unverified on Devnet.';
const maxAtoms = (1n << 128n) - 1n;

function requireMarket(input: string): void {
  if (input !== marketId) throw new PerpError('NOT_FOUND', 'Unknown perp market.');
}

function requirePublicKey(value: string, label: string): void {
  if (typeof value === 'string' && value.length >= 32 && value.length <= 44) {
    try {
      if (new PublicKey(value).toBase58() === value) return;
    } catch {
      // Use a stable error for invalid SDK input.
    }
  }
  throw new PerpError('INVALID_INPUT', `Invalid ${label} public key.`);
}

function requirePosition(input: PositionRequest): void {
  if (!input) throw new PerpError('INVALID_INPUT', 'Expected a market and wallet.');
  requireMarket(input.marketId);
  requirePublicKey(input.wallet, 'wallet');
}

function requirePositiveAtoms(atoms: string, scale: number): void {
  if (typeof atoms !== 'string' || atoms.length > 39 || !/^[1-9][0-9]*$/.test(atoms)
      || BigInt(atoms) > maxAtoms || !Number.isInteger(scale) || scale < 0 || scale > 38) {
    throw new PerpError('INVALID_INPUT', 'Expected positive canonical integer atoms and a valid scale.');
  }
}

function requireTrade(input: CloseRequest): void {
  requirePosition(input);
  for (const value of [input.size, input.limitPrice]) {
    if (!value || typeof value.unit !== 'string' || value.unit.trim() === '' || value.unit.length > 64) {
      throw new PerpError('INVALID_INPUT', 'Expected a unit for both price and size.');
    }
    requirePositiveAtoms(value.atoms, value.scale);
  }
}

function requireSide(side: Side): void {
  if (side !== 'long' && side !== 'short') throw new PerpError('INVALID_INPUT', 'Invalid order side.');
}

function requireSignature(signature: string): void {
  if (typeof signature === 'string' && signature.length <= 88) {
    if (bs58.decodeUnsafe(signature)?.length === 64) return;
  }
  throw new PerpError('INVALID_INPUT', 'Invalid base58 transaction signature.');
}

function unsupportedCollateral(input: CollateralRequest): never {
  requirePosition(input);
  if (!input.amount) throw new PerpError('INVALID_INPUT', 'Expected a collateral amount.');
  requirePositiveAtoms(input.amount.atoms, input.amount.decimals);
  requirePublicKey(input.amount.mint, 'mint');
  throw new PerpError('UNSUPPORTED', 'Standalone collateral transactions are unavailable.');
}

function blocked(): never {
  throw new PerpError('INTEGRATION_BLOCKED', blockedReason);
}

// Registry reads can be enabled independently from venue operations.
export function createPerpAdapter(config: PerpAdapterConfig): PerpAdapter {
  if (config?.mode !== 'devnet') {
    throw new PerpError('INVALID_INPUT', 'The Compute Market perp adapter requires Devnet mode.');
  }
  let registryConnection;
  try {
    registryConnection = config.registryRpcUrl === undefined ? null : createRegistryConnection(config.registryRpcUrl);
  } catch (error) {
    if (error instanceof RegistryReadError) throw new PerpError(error.code, error.message);
    throw error;
  }

  return {
    async getMarket(id) {
      requireMarket(id);
      return {
        marketId, network: 'devnet', programId: null, marketAddress: null,
        collateralMint: null, collateralDecimals: null, priceUnit: null, quantityUnit: null,
        priceTick: null, sizeStep: null, contractMultiplier: null, marginModel: null,
        capabilities: { long: false, short: false, safeClose: false, deposit: false, withdraw: false },
        availability: 'blocked', reason: blockedReason, source: 'venue',
      };
    },
    async getOraclePrice(id) {
      requireMarket(id);
      return { price: null, source: 'venue', observedAt: null, observedSlot: null,
        stale: true, feedAddress: null, maxAgeSeconds: null };
    },
    async getRegistry(id) {
      requireMarket(id);
      if (!registryConnection) return null;
      try {
        const snapshot = await readRegistrySnapshot(registryConnection);
        return snapshot?.registry ?? null;
      } catch (error) {
        if (error instanceof RegistryReadError) throw new PerpError(error.code, error.message);
        throw error;
      }
    },
    async getCollateral(input) {
      requirePosition(input);
      return { walletBalance: null, deposited: null, available: null, observedSlot: null };
    },
    async quote(input) {
      requireTrade(input);
      requireSide(input.side);
      return blocked();
    },
    async open(input) {
      requireTrade(input);
      requireSide(input.side);
      return blocked();
    },
    async close(input) {
      requireTrade(input);
      return blocked();
    },
    async readPosition(input) {
      requirePosition(input);
      return blocked();
    },
    async readSettlement(input) {
      requirePosition(input);
      requireSignature(input.signature);
      return blocked();
    },
    async deposit(input) { return unsupportedCollateral(input); },
    async withdraw(input) { return unsupportedCollateral(input); },
  };
}
