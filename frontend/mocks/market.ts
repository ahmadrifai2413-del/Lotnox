import type { Capabilities, PerpMarket, PredictionMarket } from "@/lib/api/contract";

export const fixtureClock = "2026-12-08T00:00:00Z";
export type DemoVariant = "example" | "stale" | "missing" | "perp-blocked";

export const fixtureOracle = {
  price: { atoms: "3500000", scale: 6, unit: "USD/GPU_HOUR" as const },
  source: "mock" as const, observedAt: fixtureClock, observedSlot: null,
  stale: false, feedAddress: null, maxAgeSeconds: 60,
};

export const fixtureCapabilities: Capabilities = {
  perp: { availability: "ready", reason: null, long: true, short: false, safeClose: true, deposit: false, withdraw: false },
  prediction: { availability: "ready", reason: null, buy: true, claim: false },
  calculator: { availability: "ready" },
  rpc: "blocked",
  customRegistry: "blocked",
};

export const fixtureMarket: PerpMarket = {
  marketId: "h100-perp", network: "devnet", programId: null, marketAddress: null,
  collateralMint: null, collateralDecimals: null, priceUnit: "USD/GPU_HOUR", quantityUnit: null,
  priceTick: null, sizeStep: null, contractMultiplier: null, marginModel: null,
  capabilities: fixtureCapabilities.perp, availability: "ready", reason: null, source: "mock",
};

export const fixturePrediction: PredictionMarket = {
  marketId: "h100-yes-no", address: null, programId: null,
  question: "Will the average H100 SXM reference price exceed $3.80 per hour?",
  threshold: { atoms: "3800000", scale: 6, unit: "USD/GPU_HOUR" },
  observationStart: fixtureClock, observationEnd: "2026-12-08T00:05:00Z", endTs: "2026-12-08T00:05:00Z",
  datasetId: "mock-h100-sxm-300s", dataKind: "mock", testLiquidity: true,
  state: "open", outcome: null, resolver: null, collateralMint: null,
  collateralDecimals: 6, resolution: null,
  rules: "YES if the observed average is strictly above the threshold. An exact tie resolves NO.",
  source: "mock",
};

export function mockReads(variant: DemoVariant) {
  if (variant === "example") return { capabilities: fixtureCapabilities, market: fixtureMarket, oracle: fixtureOracle };
  const reason = variant === "stale" ? "The mock reference feed is stale."
    : variant === "missing" ? "The mock reference price is unavailable."
    : "Perp execution is blocked in this demo.";
  const perp: Capabilities["perp"] = {
    availability: variant === "perp-blocked" ? "blocked" : "degraded",
    reason, long: false, short: false, safeClose: false, deposit: false, withdraw: false,
  };
  return {
    capabilities: { ...fixtureCapabilities, perp },
    market: { ...fixtureMarket, availability: perp.availability, reason, capabilities: perp },
    oracle: { ...fixtureOracle, stale: true, ...(variant === "stale" ? {} : { price: null, observedAt: null }) },
  };
}
