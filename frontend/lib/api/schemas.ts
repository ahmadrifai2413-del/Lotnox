import { z } from 'zod';

const availability = z.enum(['ready', 'degraded', 'blocked']);
const source = z.enum(['mock', 'admin_test', 'inferra', 'venue']);
const utc = z.iso.datetime();
const publicKey = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
const scaled = z.object({
  atoms: z.string().regex(/^(?:0|-?[1-9]\d{0,29})$/),
  scale: z.number().int().min(0).max(18),
  unit: z.string().min(1),
});

const perpActions = z.object({
  long: z.boolean(),
  short: z.boolean(),
  safeClose: z.boolean(),
  deposit: z.boolean(),
  withdraw: z.boolean(),
});

export const capabilitiesSchema = z.object({
  perp: perpActions.extend({ availability, reason: z.string().nullable() }),
  prediction: z.object({ availability, reason: z.string().nullable(), buy: z.boolean(), claim: z.boolean() }),
  calculator: z.object({ availability }),
  rpc: availability,
  customRegistry: availability,
});

export const marketSchema = z.object({
  marketId: z.string(),
  network: z.literal('devnet'),
  programId: publicKey.nullable(),
  marketAddress: publicKey.nullable(),
  collateralMint: publicKey.nullable(),
  collateralDecimals: z.number().int().min(0).max(18).nullable(),
  priceUnit: z.string().nullable(),
  quantityUnit: z.string().nullable(),
  priceTick: scaled.nullable(),
  sizeStep: scaled.nullable(),
  contractMultiplier: scaled.nullable(),
  marginModel: z.string().nullable(),
  capabilities: perpActions,
  availability,
  reason: z.string().nullable(),
  source,
});

export const oracleSchema = z.object({
  price: scaled.nullable(),
  source,
  observedAt: utc.nullable(),
  observedSlot: z.number().int().nonnegative().nullable(),
  stale: z.boolean(),
  feedAddress: publicKey.nullable(),
  maxAgeSeconds: z.number().int().positive().nullable(),
});

export const predictionSchema = z.object({
  marketId: z.string(),
  address: publicKey.nullable(),
  programId: publicKey.nullable(),
  question: z.string(),
  threshold: scaled,
  observationStart: utc,
  observationEnd: utc,
  endTs: utc,
  datasetId: z.string(),
  dataKind: z.enum(['synthetic', 'historical_replay', 'observed', 'mock']),
  testLiquidity: z.boolean(),
  state: z.enum(['open', 'awaiting_resolution', 'resolved', 'unavailable']),
  outcome: z.enum(['YES', 'NO']).nullable(),
  resolver: publicKey.nullable(),
  collateralMint: publicKey.nullable(),
  collateralDecimals: z.number().int().min(0).max(18).nullable(),
  resolution: z.object({ average: scaled, datasetHash: z.string(), signature: z.string() }).nullable(),
  rules: z.string(),
  source,
});

export const healthSchema = z.object({ status: availability, mode: z.literal('mock') });

const hours = scaled.extend({ unit: z.literal('GPU_HOUR'), scale: scaled.shape.scale.max(6) });
const rate = scaled.extend({ unit: z.literal('USD/GPU_HOUR'), scale: scaled.shape.scale.max(6) });
const usd = scaled.extend({ unit: z.literal('USD'), scale: scaled.shape.scale.max(6) });

export const hedgeRequestSchema = z.strictObject({
  gpuHours: hours,
  providerInitial: rate,
  providerScenario: rate,
  indexInitial: rate,
  indexScenario: rate,
  direction: z.enum(['long', 'short']),
  exposureHours: hours.nullable(),
  feesUsd: usd.nullable(),
  fundingUsd: usd.nullable(),
  prediction: z.strictObject({ spendUsd: usd, grossPayoutIfWinUsd: usd, additionalFeeUsd: usd.nullable() }).nullable(),
});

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
  label: z.literal('Simulasi tagihan'),
  warnings: z.array(z.string()),
});

export const mockMetaSchema = z.object({
  mode: z.literal('mock'),
  network: z.literal('devnet'),
  requestId: z.string().min(1),
});

export type Scaled = z.infer<typeof scaled>;
export type Capabilities = z.infer<typeof capabilitiesSchema>;
export type MarketInfo = z.infer<typeof marketSchema>;
export type OraclePrice = z.infer<typeof oracleSchema>;
export type PredictionMarket = z.infer<typeof predictionSchema>;
export type HedgeRequest = z.infer<typeof hedgeRequestSchema>;
export type HedgeResult = z.infer<typeof hedgeResultSchema>;
