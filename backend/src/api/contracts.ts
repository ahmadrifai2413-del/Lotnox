import { z } from "zod";
import { PublicKey } from "@solana/web3.js";
export const address = z
  .string()
  .min(32)
  .max(44)
  .refine((value) => {
    try {
      return new PublicKey(value).toBase58() === value;
    } catch {
      return false;
    }
  }, "Invalid public key");
const utc = z.iso.datetime();
export const IntSchema = z
  .string()
  .max(128)
  .regex(/^(?:0|-?[1-9][0-9]*)$/);
export type Int = z.infer<typeof IntSchema>;
export const ModeSchema = z.union([z.literal("mock"), z.literal("devnet")]);
export type Mode = z.infer<typeof ModeSchema>;
export const SourceSchema = z.union([
  z.literal("mock"),
  z.literal("admin_test"),
  z.literal("inferra"),
  z.literal("venue"),
]);
export type Source = z.infer<typeof SourceSchema>;
export const SideSchema = z.union([z.literal("long"), z.literal("short")]);
export type Side = z.infer<typeof SideSchema>;
export const OutcomeSchema = z.union([z.literal("YES"), z.literal("NO")]);
export type Outcome = z.infer<typeof OutcomeSchema>;
export const AvailabilitySchema = z.union([
  z.literal("ready"),
  z.literal("degraded"),
  z.literal("blocked"),
]);
export type Availability = z.infer<typeof AvailabilitySchema>;
export const AmountSchema = z.strictObject({
  atoms: IntSchema,
  decimals: z.int().nonnegative().max(255),
  mint: address,
  symbol: z.string().min(1),
});
export type Amount = z.infer<typeof AmountSchema>;
export const ScaledSchema = z.strictObject({
  atoms: IntSchema,
  scale: z.int().nonnegative().max(255),
  unit: z.string().min(1),
});
export type Scaled = z.infer<typeof ScaledSchema>;
const PositiveAtoms = IntSchema.refine(
  (value) => BigInt(value) > 0n,
  "Expected positive atoms",
);
const PositiveScaled = ScaledSchema.extend({ atoms: PositiveAtoms });
export const QuoteRequestSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  side: SideSchema,
  size: PositiveScaled,
  limitPrice: PositiveScaled,
});
export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;
export const QuoteSchema = z.strictObject({
  marketId: z.string().min(1),
  side: SideSchema,
  requestedSize: ScaledSchema,
  estimatedFillSize: ScaledSchema.nullable(),
  estimatedPrice: ScaledSchema.nullable(),
  limitPrice: ScaledSchema,
  fee: AmountSchema.nullable(),
  margin: AmountSchema.nullable(),
  expiresAt: utc,
  source: SourceSchema,
  observedSlot: z.int().nonnegative().nullable(),
  liquidationPrice: ScaledSchema.nullable(),
  warnings: z.array(z.string().min(1)),
});
export type Quote = z.infer<typeof QuoteSchema>;
export const OpenRequestSchema = QuoteRequestSchema.extend(
  z.strictObject({ quote: QuoteSchema }).shape,
);
export type OpenRequest = z.infer<typeof OpenRequestSchema>;
export const CloseRequestSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  size: PositiveScaled,
  limitPrice: PositiveScaled,
});
export type CloseRequest = z.infer<typeof CloseRequestSchema>;
export const PositionRequestSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
});
export type PositionRequest = z.infer<typeof PositionRequestSchema>;
export const UnsignedTransactionSchema = z.strictObject({
  network: z.literal("devnet"),
  transactionBase64: z.base64().min(1),
  format: z.union([z.literal("legacy"), z.literal("v0")]),
  blockhash: address,
  lastValidBlockHeight: z.int().nonnegative(),
  requiredSigners: z.array(address),
  feePayer: address,
});
export type UnsignedTransaction = z.infer<typeof UnsignedTransactionSchema>;
export const PositionSnapshotSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  side: SideSchema,
  size: ScaledSchema,
  entryPrice: ScaledSchema.nullable(),
  margin: AmountSchema.nullable(),
  unrealizedPnl: AmountSchema.nullable(),
  realizedPnl: AmountSchema.nullable(),
  fee: AmountSchema.nullable(),
  funding: AmountSchema.nullable(),
  observedSlot: z.int().nonnegative(),
  source: SourceSchema,
});
export type PositionSnapshot = z.infer<typeof PositionSnapshotSchema>;
export const SettlementSchema = z.strictObject({
  signature: z.string().min(1),
  marketId: z.string().min(1),
  wallet: address,
  closedSize: ScaledSchema,
  entryPrice: ScaledSchema.nullable(),
  exitPrice: ScaledSchema.nullable(),
  remainingSize: ScaledSchema,
  realizedPnl: AmountSchema.nullable(),
  fee: AmountSchema.nullable(),
  funding: AmountSchema.nullable(),
  observedSlot: z.int().nonnegative(),
  reconciled: z.boolean(),
  warnings: z.array(z.string().min(1)),
});
export type Settlement = z.infer<typeof SettlementSchema>;
export const OraclePriceSchema = z.strictObject({
  price: ScaledSchema.nullable(),
  source: SourceSchema,
  observedAt: utc.nullable(),
  observedSlot: z.int().nonnegative().nullable(),
  stale: z.boolean(),
  feedAddress: address.nullable(),
  maxAgeSeconds: z.int().nonnegative().nullable(),
});
export type OraclePrice = z.infer<typeof OraclePriceSchema>;
export const MarketInfoSchema = z.strictObject({
  marketId: z.string().min(1),
  network: z.literal("devnet"),
  programId: address.nullable(),
  marketAddress: address.nullable(),
  collateralMint: address.nullable(),
  collateralDecimals: z.int().nonnegative().max(255).nullable(),
  priceUnit: z.string().min(1).nullable(),
  quantityUnit: z.string().min(1).nullable(),
  priceTick: ScaledSchema.nullable(),
  sizeStep: ScaledSchema.nullable(),
  contractMultiplier: ScaledSchema.nullable(),
  marginModel: z.string().min(1).nullable(),
  capabilities: z.strictObject({
    long: z.boolean(),
    short: z.boolean(),
    safeClose: z.boolean(),
    deposit: z.boolean(),
    withdraw: z.boolean(),
  }),
  availability: AvailabilitySchema,
  reason: z.string().min(1).nullable(),
  source: SourceSchema,
});
export type MarketInfo = z.infer<typeof MarketInfoSchema>;
export const RegistryInfoSchema = z.strictObject({
  programId: address,
  marketPda: address,
  oraclePda: address,
  status: z.string().min(1),
  referencePrice: OraclePriceSchema,
  venuePriceLinked: z.boolean(),
  evidenceSignatures: z.array(z.string().min(1)),
});
export type RegistryInfo = z.infer<typeof RegistryInfoSchema>;
export const CollateralRequestSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  amount: AmountSchema,
});
export type CollateralRequest = z.infer<typeof CollateralRequestSchema>;
export const CollateralInfoSchema = z.strictObject({
  walletBalance: AmountSchema.nullable(),
  deposited: AmountSchema.nullable(),
  available: AmountSchema.nullable(),
  observedSlot: z.int().nonnegative().nullable(),
});
export type CollateralInfo = z.infer<typeof CollateralInfoSchema>;
export const CapabilitiesSchema = z.strictObject({
  perp: z.strictObject({
    availability: AvailabilitySchema,
    reason: z.string().min(1).nullable(),
    long: z.boolean(),
    short: z.boolean(),
    safeClose: z.boolean(),
    deposit: z.boolean(),
    withdraw: z.boolean(),
  }),
  prediction: z.strictObject({
    availability: AvailabilitySchema,
    reason: z.string().min(1).nullable(),
    buy: z.boolean(),
    claim: z.boolean(),
  }),
  calculator: z.strictObject({ availability: AvailabilitySchema }),
  rpc: AvailabilitySchema,
  customRegistry: AvailabilitySchema,
});
export type Capabilities = z.infer<typeof CapabilitiesSchema>;
export const PerpQuoteResponseSchema = QuoteSchema.extend(
  z.strictObject({ quoteId: z.string().min(1), wallet: address }).shape,
);
export type PerpQuoteResponse = z.infer<typeof PerpQuoteResponseSchema>;
export const PredictionMarketSchema = z.strictObject({
  marketId: z.string().min(1),
  address: address.nullable(),
  programId: address.nullable(),
  question: z.string().min(1),
  threshold: ScaledSchema,
  observationStart: utc,
  observationEnd: utc,
  endTs: utc,
  datasetId: z.string().min(1),
  dataKind: z.union([
    z.literal("synthetic"),
    z.literal("historical_replay"),
    z.literal("observed"),
    z.literal("mock"),
  ]),
  testLiquidity: z.boolean(),
  state: z.union([
    z.literal("open"),
    z.literal("awaiting_resolution"),
    z.literal("resolved"),
    z.literal("unavailable"),
  ]),
  outcome: OutcomeSchema.nullable(),
  resolver: address.nullable(),
  collateralMint: address.nullable(),
  collateralDecimals: z.int().nonnegative().max(255).nullable(),
  resolution: z
    .strictObject({
      average: ScaledSchema,
      datasetHash: z.string().min(1),
      signature: z.string().min(1),
    })
    .nullable(),
  rules: z.string().min(1),
  source: SourceSchema,
});
export type PredictionMarket = z.infer<typeof PredictionMarketSchema>;
export const PredictionQuoteRequestSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  outcome: OutcomeSchema,
  spend: AmountSchema.extend({ atoms: PositiveAtoms }),
  slippageBps: z.int().nonnegative().max(10000),
});
export type PredictionQuoteRequest = z.infer<
  typeof PredictionQuoteRequestSchema
>;
export const PredictionQuoteSchema = PredictionQuoteRequestSchema.extend(
  z.strictObject({
    quoteId: z.string().min(1),
    totalDebit: AmountSchema,
    fee: AmountSchema.nullable(),
    feeIncluded: z.boolean().nullable(),
    estimatedOut: AmountSchema,
    minOut: AmountSchema,
    expiresAt: utc,
    source: SourceSchema,
    warnings: z.array(z.string().min(1)),
  }).shape,
);
export type PredictionQuote = z.infer<typeof PredictionQuoteSchema>;
export const PredictionPositionSchema = z.strictObject({
  marketId: z.string().min(1),
  wallet: address,
  yesBalance: AmountSchema.nullable(),
  noBalance: AmountSchema.nullable(),
  claimable: AmountSchema.nullable(),
  outcome: OutcomeSchema.nullable(),
  observedSlot: z.int().nonnegative(),
  source: SourceSchema,
});
export type PredictionPosition = z.infer<typeof PredictionPositionSchema>;
export const PreparedIntentSchema = z.strictObject({
  intentId: z.string().min(1),
  clientRequestId: z.string().min(1),
  action: z.union([
    z.literal("perp_open"),
    z.literal("perp_close"),
    z.literal("perp_deposit"),
    z.literal("perp_withdraw"),
    z.literal("prediction_buy"),
    z.literal("prediction_claim"),
  ]),
  marketId: z.string().min(1),
  wallet: address,
  expiresAt: utc,
  summary: z.string().min(1),
  payload: z.union([
    z.strictObject({
      kind: z.literal("devnet"),
      transaction: UnsignedTransactionSchema,
    }),
    z.strictObject({ kind: z.literal("mock"), scenarioId: z.string().min(1) }),
  ]),
});
export type PreparedIntent = z.infer<typeof PreparedIntentSchema>;
export const TxStatusSchema = z.union([
  z.literal("awaiting_signature"),
  z.literal("submitted"),
  z.literal("confirmed"),
  z.literal("failed"),
  z.literal("expired"),
  z.literal("unknown"),
]);
export type TxStatus = z.infer<typeof TxStatusSchema>;
export const TransactionObservationSchema = z
  .strictObject({
    intentId: z.string().min(1),
    signature: z.string().min(1).nullable(),
    status: TxStatusSchema,
    chainConfirmation: z.union([
      z.literal("processed"),
      z.literal("confirmed"),
      z.literal("finalized"),
      z.null(),
    ]),
    reconciliation: z.union([
      z.literal("pending"),
      z.literal("verified"),
      z.literal("mismatch"),
      z.literal("unavailable"),
    ]),
    errorCode: z.string().min(1).nullable(),
    retrySameBytesAllowed: z.boolean(),
    canRequestNewSignature: z.boolean(),
    observedAt: utc,
    explorerUrl: z.string().min(1).nullable(),
    result: z
      .strictObject({
        requestedSize: ScaledSchema.optional(),
        filledSize: ScaledSchema.optional(),
        remainingSize: ScaledSchema.optional(),
        position: PositionSnapshotSchema.nullable().optional(),
        settlement: SettlementSchema.nullable().optional(),
        predictionPosition: PredictionPositionSchema.nullable().optional(),
        balanceDelta: AmountSchema.nullable().optional(),
      })
      .nullable(),
  })
  .refine(
    (v) => v.status !== "confirmed" || v.reconciliation === "verified",
    "Confirmation requires verified reconciliation",
  )
  .refine(
    (v) =>
      !v.canRequestNewSignature ||
      v.status === "failed" ||
      v.status === "expired",
    "Prior intent must be failed or expired",
  )
  .refine(
    (v) =>
      v.explorerUrl === null ||
      (v.signature !== null && v.explorerUrl.endsWith("?cluster=devnet")),
    "Explorer link requires Devnet signature",
  );
export type TransactionObservation = z.infer<
  typeof TransactionObservationSchema
>;
export const HedgeRequestSchema = z.strictObject({
  gpuHours: ScaledSchema,
  providerInitial: ScaledSchema,
  providerScenario: ScaledSchema,
  indexInitial: ScaledSchema,
  indexScenario: ScaledSchema,
  direction: SideSchema,
  exposureHours: ScaledSchema.nullable(),
  feesUsd: ScaledSchema.nullable(),
  fundingUsd: ScaledSchema.nullable(),
  prediction: z
    .strictObject({
      spendUsd: ScaledSchema,
      grossPayoutIfWinUsd: ScaledSchema,
      additionalFeeUsd: ScaledSchema.nullable(),
    })
    .nullable(),
});
export type HedgeRequest = z.infer<typeof HedgeRequestSchema>;
export const HedgeResultSchema = z.strictObject({
  initialBill: ScaledSchema,
  scenarioBill: ScaledSchema,
  additionalBill: ScaledSchema,
  grossEstimatedPnl: ScaledSchema.nullable(),
  netEstimatedPnl: ScaledSchema.nullable(),
  remainingBeforeCosts: ScaledSchema.nullable(),
  remainingAfterCosts: ScaledSchema.nullable(),
  predictionNetIfWin: ScaledSchema.nullable(),
  predictionNetIfLose: ScaledSchema.nullable(),
  label: z.literal("Simulasi tagihan"),
  warnings: z.array(z.string().min(1)),
});
export type HedgeResult = z.infer<typeof HedgeResultSchema>;

export interface PerpAdapter {
  quote(input: QuoteRequest): Promise<Quote>;
  open(input: OpenRequest): Promise<UnsignedTransaction>;
  close(input: CloseRequest): Promise<UnsignedTransaction>;
  readPosition(input: PositionRequest): Promise<PositionSnapshot | null>;
  getMarket(marketId: string): Promise<MarketInfo>;
  getOraclePrice(marketId: string): Promise<OraclePrice>;
  getRegistry(marketId: string): Promise<RegistryInfo | null>;
  getCollateral(input: PositionRequest): Promise<CollateralInfo>;
  deposit(input: CollateralRequest): Promise<UnsignedTransaction>;
  withdraw(input: CollateralRequest): Promise<UnsignedTransaction>;
  readSettlement(
    input: PositionRequest & { signature: string },
  ): Promise<Settlement | null>;
}
export const successEnvelope = <T extends z.ZodType>(data: T) =>
  z.strictObject({ data, meta: MetaSchema });
export const MetaSchema = z.strictObject({
  mode: ModeSchema,
  network: z.literal("devnet"),
  requestId: z.string().min(1),
});
export const ErrorCodeSchema = z.enum([
  "INVALID_INPUT",
  "UNSUPPORTED",
  "STALE_ORACLE",
  "QUOTE_EXPIRED",
  "INSUFFICIENT_COLLATERAL",
  "SLIPPAGE_EXCEEDED",
  "MARKET_CLOSED",
  "NOT_RESOLVED",
  "INTENT_MISMATCH",
  "IDEMPOTENCY_CONFLICT",
  "NOT_FOUND",
  "UNAUTHORIZED",
  "RATE_LIMITED",
  "RPC_UNAVAILABLE",
  "INTEGRATION_BLOCKED",
  "INTERNAL_ERROR",
]);
export const ErrorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: ErrorCodeSchema,
    message: z.string(),
    retryable: z.boolean(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
  meta: MetaSchema,
});
