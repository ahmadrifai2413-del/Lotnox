import { z } from 'zod';
import { dashboardFixtures } from '../../mocks/dashboard';
import { formatUsd, parseScenario, precision, simulate, type Scenario } from '../simulation';
import {
  capabilitiesSchema, healthSchema, hedgeRequestSchema, hedgeResultSchema, marketSchema,
  mockMetaSchema, oracleSchema, predictionSchema, type HedgeRequest, type HedgeResult, type Scaled,
} from './schemas';

function mockResponse<T>(schema: z.ZodType<T>, data: unknown, path: string): T {
  return z.object({ data: schema, meta: mockMetaSchema }).parse({
    data,
    meta: { mode: 'mock', network: 'devnet', requestId: `fixture:${path}` },
  }).data;
}

const readMock = <T>(path: keyof typeof dashboardFixtures, schema: z.ZodType<T>) =>
  mockResponse(schema, dashboardFixtures[path], path);

export function readMockDashboard() {
  return {
    health: healthSchema.parse(dashboardFixtures['/health']),
    capabilities: readMock('/v1/capabilities', capabilitiesSchema),
    market: readMock('/v1/perp/market', marketSchema),
    oracle: readMock('/v1/perp/oracle', oracleSchema),
    predictions: readMock('/v1/prediction/markets', z.array(predictionSchema)),
  };
}

export type DashboardSnapshot = ReturnType<typeof readMockDashboard>;

function microUnits<Unit extends 'GPU_HOUR' | 'USD/GPU_HOUR' | 'USD'>(
  amount: bigint | undefined, unit: Unit,
): Scaled & { unit: Unit } {
  const value = amount ?? 0n;
  if (unit === 'GPU_HOUR' && value % precision === 0n) return { atoms: String(value / precision), scale: 0, unit };
  return { atoms: String(value), scale: 6, unit };
}

function decimal({ atoms, scale }: Scaled): string {
  if (scale === 0) return atoms;
  const negative = atoms.startsWith('-');
  const digits = (negative ? atoms.slice(1) : atoms).padStart(scale + 1, '0');
  return `${negative ? '-' : ''}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

function usdAtoms(value: bigint): Scaled {
  const sign = value < 0n ? -1n : 1n;
  const absolute = sign * value;
  return microUnits(sign * ((absolute + precision / 2n) / precision), 'USD');
}

export function formatWireUsd(value: Scaled | null, signed = false) {
  return value === null ? 'Unavailable' : formatUsd(BigInt(value.atoms) * precision ** 2n / (10n ** BigInt(value.scale)), signed);
}

function calculateHedge(input: HedgeRequest): HedgeResult {
  const request = hedgeRequestSchema.parse(input);
  const { result } = simulate({
    hours: decimal(request.gpuHours),
    providerStart: decimal(request.providerInitial),
    providerEnd: decimal(request.providerScenario),
    indexStart: decimal(request.indexInitial),
    indexEnd: decimal(request.indexScenario),
    side: request.direction,
    exposure: request.exposureHours === null ? '0' : decimal(request.exposureHours),
    fee: request.feesUsd === null ? '' : decimal(request.feesUsd),
    funding: request.fundingUsd === null ? '' : decimal(request.fundingUsd),
  });
  if (!result) throw new Error('The hedge request contains amounts outside the supported range.');
  const exposureKnown = request.exposureHours !== null;
  const net = exposureKnown ? result.net : null;
  const prediction = request.prediction;
  const usdValue = (value: Scaled) => BigInt(value.atoms) * precision ** 2n / 10n ** BigInt(value.scale);
  const predictionCost = prediction?.additionalFeeUsd
    ? usdValue(prediction.spendUsd) + usdValue(prediction.additionalFeeUsd)
    : null;

  return hedgeResultSchema.parse({
    initialBill: usdAtoms(result.initialBill),
    scenarioBill: usdAtoms(result.scenarioBill),
    additionalBill: usdAtoms(result.billChange),
    grossEstimatedPnl: exposureKnown ? usdAtoms(result.gross) : null,
    netEstimatedPnl: net === null ? null : usdAtoms(net),
    remainingBeforeCosts: exposureKnown ? usdAtoms(result.gap) : null,
    remainingAfterCosts: net === null ? null : usdAtoms(result.billChange - net),
    predictionNetIfWin: prediction && predictionCost !== null ? usdAtoms(usdValue(prediction.grossPayoutIfWinUsd) - predictionCost) : null,
    predictionNetIfLose: predictionCost === null ? null : usdAtoms(-predictionCost),
    label: 'Simulasi tagihan',
    warnings: ['Provider rates and H100 reference prices can move by different amounts.'],
  });
}

export function mockHedge(input: HedgeRequest): HedgeResult {
  return mockResponse(hedgeResultSchema, calculateHedge(input), '/v1/calculator/hedge');
}

export function calculateScenario(scenario: Scenario) {
  const { errors, values } = parseScenario(scenario);
  if (!values) return { errors, result: null };
  return {
    errors,
    result: calculateHedge({
      gpuHours: microUnits(values.hours, 'GPU_HOUR'),
      providerInitial: microUnits(values.providerStart, 'USD/GPU_HOUR'),
      providerScenario: microUnits(values.providerEnd, 'USD/GPU_HOUR'),
      indexInitial: microUnits(values.indexStart, 'USD/GPU_HOUR'),
      indexScenario: microUnits(values.indexEnd, 'USD/GPU_HOUR'),
      direction: scenario.side,
      exposureHours: microUnits(values.exposure, 'GPU_HOUR'),
      feesUsd: values.fee === undefined ? null : microUnits(values.fee, 'USD'),
      fundingUsd: values.funding === undefined ? null : microUnits(values.funding, 'USD'),
      prediction: null,
    }),
  };
}
