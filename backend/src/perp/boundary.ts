import type {
  PerpAdapter,
  PreparedIntent,
  RegistryInfo,
  TransactionObservation,
  UnsignedTransaction,
} from "../api/contracts";
import type { Transaction } from "@solana/web3.js";
import { isDeepStrictEqual } from "node:util";
import {
  OpenRequestSchema,
  CloseRequestSchema,
  CollateralRequestSchema,
} from "../api/contracts";
import { ApiError, blocked } from "../api/errors";

export function perpAdapterError(error: unknown): ApiError | undefined {
  if (!(error instanceof Error) || !("code" in error)) return;
  switch (error.code) {
    case "INVALID_INPUT":
      return new ApiError(error.code, "Invalid perp request", 400);
    case "NOT_FOUND":
      return new ApiError(error.code, "Perp resource unavailable", 404);
    case "UNSUPPORTED":
      return new ApiError(error.code, "Perp action unsupported", 409);
    case "RPC_UNAVAILABLE":
      return new ApiError(error.code, "Perp Devnet RPC unavailable", 503, true);
    case "INTEGRATION_BLOCKED":
      return blocked("Verified perpetual integration unavailable");
  }
}
const unavailable = async (): Promise<never> => {
  throw blocked("Verified perpetual adapter unavailable");
};
export const blockedPerp: PerpAdapter = {
  quote: unavailable,
  open: unavailable,
  close: unavailable,
  readPosition: unavailable,
  getMarket: unavailable,
  getOraclePrice: unavailable,
  getRegistry: unavailable,
  getCollateral: unavailable,
  deposit: unavailable,
  withdraw: unavailable,
  readSettlement: unavailable,
};
// Supplied only by a reviewed venue integration. Verification must decode the operation
// and enforce its signer, accounts, limits, instruction sequence and execution guarantees.
export interface PerpVerification {
  capabilities: Partial<
    Record<"long" | "short" | "safeClose" | "deposit" | "withdraw", boolean>
  >;
  validate(
    action: PreparedIntent["action"],
    request: unknown,
    wire: UnsignedTransaction,
    tx: Transaction,
  ): Promise<void>;
  effects(
    action: PreparedIntent["action"],
    request: unknown,
    signature: string,
    slot: number,
  ): Promise<NonNullable<TransactionObservation["result"]> | null>;
  nonExecution?(
    request: unknown,
    signature: string | null,
    finalizedHeight: number,
  ): Promise<boolean>;
  registryLink?(registry: RegistryInfo): Promise<boolean>;
}

export function verifiedEffects(
  intent: Pick<PreparedIntent, "action" | "wallet" | "marketId">,
  approved: unknown,
  signature: string,
  slot: number,
  result: NonNullable<TransactionObservation["result"]>,
) {
  const {
    position,
    settlement,
    requestedSize,
    filledSize,
    remainingSize,
    balanceDelta,
  } = result;
  if (intent.action === "perp_deposit" || intent.action === "perp_withdraw") {
    const { amount } = CollateralRequestSchema.parse(approved);
    return (
      !!balanceDelta &&
      balanceDelta.mint === amount.mint &&
      balanceDelta.decimals === amount.decimals &&
      BigInt(balanceDelta.atoms) ===
        (intent.action === "perp_deposit" ? -1n : 1n) * BigInt(amount.atoms)
    );
  }
  const { size } =
    intent.action === "perp_close"
      ? CloseRequestSchema.parse(approved)
      : OpenRequestSchema.parse(approved);
  if (
    !isDeepStrictEqual(requestedSize, size) ||
    !filledSize ||
    !remainingSize ||
    filledSize.unit !== size.unit ||
    remainingSize.unit !== size.unit ||
    BigInt(remainingSize.atoms) < 0n ||
    BigInt(filledSize.atoms) <= 0n ||
    BigInt(filledSize.atoms) * 10n ** BigInt(size.scale) >
      BigInt(size.atoms) * 10n ** BigInt(filledSize.scale)
  )
    return false;
  if (
    position &&
    (position.wallet !== intent.wallet ||
      position.marketId !== intent.marketId ||
      position.observedSlot < slot ||
      position.source === "mock")
  )
    return false;
  if (intent.action === "perp_open") return !!position;
  return (
    !!settlement &&
    settlement.reconciled &&
    settlement.signature === signature &&
    settlement.wallet === intent.wallet &&
    settlement.marketId === intent.marketId &&
    settlement.observedSlot >= slot &&
    isDeepStrictEqual(settlement.closedSize, filledSize) &&
    isDeepStrictEqual(settlement.remainingSize, remainingSize)
  );
}
