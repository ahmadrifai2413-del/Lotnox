import { fixtureMarket, fixtureQuote } from "./fixtures";
import {
  PredictionPositionSchema,
  TransactionObservationSchema,
} from "../api/contracts";
const position = PredictionPositionSchema.parse({
  wallet: fixtureQuote.wallet,
  marketId: fixtureMarket.marketId,
  yesBalance: fixtureQuote.estimatedOut,
  noBalance: null,
  claimable: { ...fixtureQuote.spend, atoms: fixtureQuote.estimatedOut.atoms },
  outcome: "YES",
  observedSlot: 0,
  source: "mock",
});
const pending = TransactionObservationSchema.parse({
  intentId: "fixture-only",
  signature: null,
  status: "awaiting_signature",
  chainConfirmation: null,
  reconciliation: "pending",
  errorCode: null,
  retrySameBytesAllowed: false,
  canRequestNewSignature: false,
  observedAt: fixtureMarket.observationStart,
  explorerUrl: null,
  result: null,
});
export const lifecycleFixtures = {
  mode: "mock",
  active: fixtureMarket,
  expired: { ...fixtureMarket, state: "awaiting_resolution" },
  resolved: { ...fixtureMarket, state: "resolved", outcome: "YES" },
  quote: fixtureQuote,
  winning: position,
  losing: {
    ...position,
    outcome: "NO",
    claimable: { ...fixtureQuote.spend, atoms: "0" },
  },
  pending,
  unknown: { ...pending, status: "unknown", reconciliation: "unavailable" },
  claimable: position.claimable,
  unavailable: {
    error: {
      code: "INTEGRATION_BLOCKED",
      message: "Fixture unavailable",
      retryable: false,
    },
    meta: { mode: "mock", network: "devnet", requestId: "fixture" },
  },
};
