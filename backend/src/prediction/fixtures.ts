import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import {
  PredictionMarketSchema,
  PredictionQuoteSchema,
} from "../api/contracts";
export function fixtureKey(label: string) {
  return new PublicKey(
    createHash("sha256")
      .update("lotnox-b1-test-" + label)
      .digest(),
  ).toBase58();
}
const mint = fixtureKey("collateral");
export const fixtureMarket = PredictionMarketSchema.parse({
  marketId: "h100-yes-no",
  address: null,
  programId: null,
  question: "Is the mean mock H100 SXM index above $3.80 per GPU hour?",
  threshold: { atoms: "3800000", scale: 6, unit: "USD/GPU_HOUR" },
  observationStart: "2026-12-08T00:00:00Z",
  observationEnd: "2026-12-08T00:05:00Z",
  endTs: "2026-12-08T00:05:00Z",
  datasetId: "lotnox-b1-mock",
  dataKind: "mock",
  testLiquidity: true,
  state: "open",
  outcome: null,
  resolver: null,
  collateralMint: mint,
  collateralDecimals: 6,
  resolution: null,
  rules:
    "Strictly greater wins YES. Equality wins NO. Missing samples leave the result pending.",
  source: "mock",
});
const usdc = (atoms: string) => ({ atoms, decimals: 6, mint, symbol: "mUSDC" });
const yes = (atoms: string) => ({
  atoms,
  decimals: 6,
  mint: fixtureKey("yes"),
  symbol: "YES",
});
export const fixtureQuote = PredictionQuoteSchema.parse({
  marketId: fixtureMarket.marketId,
  wallet: fixtureKey("trader"),
  outcome: "YES",
  spend: usdc("10000000"),
  slippageBps: 100,
  quoteId: "mock-yes-budget-10",
  totalDebit: usdc("10000000"),
  fee: usdc("200000"),
  feeIncluded: true,
  estimatedOut: yes("12000000"),
  minOut: yes("11880000"),
  expiresAt: "2026-12-08T00:01:00Z",
  source: "mock",
  warnings: ["Illustrative fixture only"],
});
