import type {
  MarketInfo,
  OraclePrice,
  PerpAdapter,
  QuoteRequest,
} from "../api/contracts";
import { ApiError, invalid } from "../api/errors";
import { QuoteRequestSchema } from "../api/contracts";
import { fixtureQuote } from "../prediction/fixtures";
export const fixtureClock = "2026-12-08T00:00:00Z";
export const oracle: OraclePrice = {
  price: { atoms: "3500000", scale: 6, unit: "USD/GPU_HOUR" },
  source: "mock",
  observedAt: fixtureClock,
  observedSlot: null,
  stale: false,
  feedAddress: null,
  maxAgeSeconds: 60,
};
export const market: MarketInfo = {
  marketId: "h100-perp",
  network: "devnet",
  programId: null,
  marketAddress: null,
  collateralMint: null,
  collateralDecimals: null,
  priceUnit: "USD/GPU_HOUR",
  quantityUnit: "GPU_HOUR",
  priceTick: null,
  sizeStep: null,
  contractMultiplier: null,
  marginModel: null,
  capabilities: {
    long: true,
    short: false,
    safeClose: true,
    deposit: false,
    withdraw: false,
  },
  availability: "ready",
  reason: null,
  source: "mock",
};
const unsupported = async (): Promise<never> => {
  throw new ApiError(
    "UNSUPPORTED",
    "Operation unavailable in mock adapter",
    409,
  );
};
export const mockPerp: PerpAdapter = {
  getMarket: async () => structuredClone(market),
  getOraclePrice: async () => structuredClone(oracle),
  async quote(raw: QuoteRequest) {
    const q = QuoteRequestSchema.parse(raw);
    if (q.marketId !== market.marketId || q.side !== "long")
      return unsupported();
    if (
      q.size.unit !== market.quantityUnit ||
      q.limitPrice.unit !== market.priceUnit ||
      BigInt(q.size.atoms) <= 0n ||
      BigInt(q.limitPrice.atoms) <= 0n
    )
      throw invalid("Invalid size or price");
    return {
      marketId: q.marketId,
      side: q.side,
      requestedSize: q.size,
      estimatedFillSize: null,
      estimatedPrice: structuredClone(oracle.price),
      limitPrice: q.limitPrice,
      fee: null,
      margin: null,
      expiresAt: "2026-12-08T00:01:00Z",
      source: "mock",
      observedSlot: null,
      liquidationPrice: null,
      warnings: ["Simulated quote"],
    };
  },
  open: unsupported,
  close: unsupported,
  deposit: unsupported,
  withdraw: unsupported,
  readPosition: async ({ wallet, marketId }) =>
    wallet === fixtureQuote.wallet && marketId === market.marketId
      ? {
          wallet,
          marketId,
          side: "long",
          size: { atoms: "300", scale: 0, unit: "GPU_HOUR" },
          entryPrice: structuredClone(oracle.price),
          source: "mock",
          observedSlot: 0,
          margin: null,
          unrealizedPnl: null,
          realizedPnl: null,
          fee: null,
          funding: null,
        }
      : null,
  getRegistry: async () => null,
  getCollateral: async () => ({
    walletBalance: null,
    deposited: null,
    available: null,
    observedSlot: null,
  }),
  readSettlement: async () => null,
};
