import { z } from "zod";

export const modeSchema = z.enum(["mock", "devnet"]);
export type Mode = z.infer<typeof modeSchema>;

const availability = z.enum(["ready", "degraded", "blocked"]);
const source = z.enum(["mock", "admin_test", "inferra", "venue"]);
const integer = z.string().max(128).regex(/^(?:0|-?[1-9][0-9]*)$/);
const nonnegativeInteger = z.number().int().nonnegative();
const utc = z.iso.datetime();
const scaledObject = z.object({
  atoms: integer,
  scale: nonnegativeInteger.max(18),
  unit: z.string().min(1),
});

export type Scaled = z.infer<typeof scaledObject>;

function scaled(unit: string) {
  return scaledObject.extend({ unit: z.literal(unit) });
}

const hours = scaled("GPU_HOUR");
const price = scaled("USD/GPU_HOUR");
const usd = scaled("USD");
const nonnegative = (amount: Scaled) => BigInt(amount.atoms) >= 0n;
const positive = (amount: Scaled) => BigInt(amount.atoms) > 0n;

export const hedgeRequestSchema = z.strictObject({
  gpuHours: hours.refine(nonnegative),
  providerInitial: price.refine(positive),
  providerScenario: price.refine(positive),
  indexInitial: price.refine(positive),
  indexScenario: price.refine(positive),
  direction: z.enum(["long", "short"]),
  exposureHours: hours.refine(nonnegative).nullable(),
  feesUsd: usd.refine(nonnegative).nullable(),
  fundingUsd: usd.nullable(),
  prediction: z.strictObject({
    spendUsd: usd.refine(nonnegative),
    grossPayoutIfWinUsd: usd.refine(nonnegative),
    additionalFeeUsd: usd.refine(nonnegative).nullable(),
  }).nullable(),
});

export type HedgeRequest = z.infer<typeof hedgeRequestSchema>;

export const hedgeResultSchema = z.object({
  initialBill: usd,
  scenarioBill: usd,
  additionalBill: usd,
  grossEstimatedPnl: usd.nullable(),
  netEstimatedPnl: usd.nullable(),
  remainingBeforeCosts: usd.nullable(),
  remainingAfterCosts: usd.nullable(),
  predictionNetIfWin: usd.nullable(),
  predictionNetIfLose: usd.nullable(),
  label: z.literal("Simulasi tagihan"),
  warnings: z.array(z.string()),
});
export type HedgeResult = z.infer<typeof hedgeResultSchema>;

const perpFlags = z.object({
  long: z.boolean(), short: z.boolean(), safeClose: z.boolean(),
  deposit: z.boolean(), withdraw: z.boolean(),
});
export const capabilitiesSchema = z.object({
  perp: perpFlags.extend({ availability, reason: z.string().nullable() }),
  prediction: z.object({ availability, reason: z.string().nullable(), buy: z.boolean(), claim: z.boolean() }),
  calculator: z.object({ availability }),
  rpc: availability,
  customRegistry: availability,
});
export type Capabilities = z.infer<typeof capabilitiesSchema>;

export const oracleSchema = z.object({
  price: price.nullable(),
  source,
  observedAt: utc.nullable(),
  observedSlot: nonnegativeInteger.nullable(),
  stale: z.boolean(),
  feedAddress: z.string().nullable(),
  maxAgeSeconds: nonnegativeInteger.nullable(),
});

export const perpMarketSchema = z.object({
  marketId: z.string(),
  network: z.literal("devnet"),
  programId: z.string().nullable(),
  marketAddress: z.string().nullable(),
  collateralMint: z.string().nullable(),
  collateralDecimals: nonnegativeInteger.nullable(),
  priceUnit: z.string().nullable(),
  quantityUnit: z.string().nullable(),
  priceTick: scaledObject.nullable(),
  sizeStep: scaledObject.nullable(),
  contractMultiplier: scaledObject.nullable(),
  marginModel: z.string().nullable(),
  capabilities: perpFlags,
  availability,
  reason: z.string().nullable(),
  source,
});
export type PerpMarket = z.infer<typeof perpMarketSchema>;

export const predictionMarketSchema = z.object({
  marketId: z.string(),
  address: z.string().nullable(),
  programId: z.string().nullable(),
  question: z.string(),
  threshold: price,
  observationStart: utc,
  observationEnd: utc,
  endTs: utc,
  datasetId: z.string(),
  dataKind: z.enum(["synthetic", "historical_replay", "observed", "mock"]),
  testLiquidity: z.boolean(),
  state: z.enum(["open", "awaiting_resolution", "resolved", "unavailable"]),
  outcome: z.enum(["YES", "NO"]).nullable(),
  resolver: z.string().nullable(),
  collateralMint: z.string().nullable(),
  collateralDecimals: nonnegativeInteger.nullable(),
  resolution: z.object({ average: price, datasetHash: z.string(), signature: z.string() }).nullable(),
  rules: z.string(),
  source,
});
export type PredictionMarket = z.infer<typeof predictionMarketSchema>;
export const predictionsSchema = z.array(predictionMarketSchema);

export const metaSchema = z.object({
  mode: modeSchema,
  network: z.literal("devnet"),
  requestId: z.string().min(1),
});
export const errorSchema = z.object({
  code: z.string(), message: z.string(), retryable: z.boolean(),
  details: z.record(z.string(), z.unknown()).optional(),
});
