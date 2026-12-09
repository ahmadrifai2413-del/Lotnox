import type { Capabilities, MarketInfo, OraclePrice, PredictionMarket } from '../lib/api/schemas';

export const fixtureTime = '2026-12-08T00:00:00Z';
export const demoWallet = 'Aauf28SaiDae86p8ueBe1UcxoBAFXy5MRmZLAFyuYeUN';

const perpActions = { long: true, short: false, safeClose: true, deposit: false, withdraw: false };

const capabilities: Capabilities = {
  perp: { ...perpActions, availability: 'ready', reason: null },
  prediction: { availability: 'ready', reason: null, buy: false, claim: false },
  calculator: { availability: 'ready' },
  rpc: 'blocked',
  customRegistry: 'blocked',
};

const market: MarketInfo = {
  marketId: 'h100-perp',
  network: 'devnet',
  programId: null,
  marketAddress: null,
  collateralMint: null,
  collateralDecimals: null,
  priceUnit: 'USD/GPU_HOUR',
  quantityUnit: null,
  priceTick: null,
  sizeStep: null,
  contractMultiplier: null,
  marginModel: null,
  capabilities: perpActions,
  availability: 'ready',
  reason: null,
  source: 'mock',
};

const oracle: OraclePrice = {
  price: { atoms: '3500000', scale: 6, unit: 'USD/GPU_HOUR' },
  source: 'mock',
  observedAt: fixtureTime,
  observedSlot: null,
  stale: false,
  feedAddress: null,
  maxAgeSeconds: 60,
};

const prediction: PredictionMarket = {
  marketId: 'h100-yes-no',
  address: null,
  programId: null,
  question: 'Will the H100 reference price average above $3.80?',
  threshold: { atoms: '3800000', scale: 6, unit: 'USD/GPU_HOUR' },
  observationStart: fixtureTime,
  observationEnd: '2026-12-08T00:05:00Z',
  endTs: '2026-12-08T00:05:00Z',
  datasetId: 'h100-mock-300s',
  dataKind: 'mock',
  testLiquidity: true,
  state: 'open',
  outcome: null,
  resolver: null,
  collateralMint: null,
  collateralDecimals: null,
  resolution: null,
  rules: 'YES if the average is strictly above $3.80 per GPU-hour. At $3.80 or below, the outcome is NO.',
  source: 'mock',
};

export const dashboardFixtures = {
  '/health': { status: 'ready', mode: 'mock' },
  '/v1/capabilities': capabilities,
  '/v1/perp/market': market,
  '/v1/perp/oracle': oracle,
  '/v1/prediction/markets': [prediction],
};
