import { hedgeRequestSchema, type HedgeRequest, type HedgeResult, type Scaled } from "@/lib/api/contract";

export const exampleInputs = {
  hours: "300", providerInitial: "3.50", providerScenario: "4.30",
  indexInitial: "3.50", indexScenario: "3.80", direction: "long" as "long" | "short",
  exposure: "300", fees: "", funding: "",
};
export type ScenarioInputs = typeof exampleInputs;

function decimal(input: string, unit: string, label: string, signed = false): Scaled {
  const value = input.trim();
  const grammar = signed ? /^-?(?:\d+|\d*\.\d{1,6})$/ : /^(?:\d+|\d*\.\d{1,6})$/;
  if (value.length > 24 || !grammar.test(value)) {
    throw new Error(label + " must be " + (signed ? "a decimal number" : "a non-negative decimal number") + " with up to six decimal places.");
  }
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  const sign = value.startsWith("-") ? -1n : 1n;
  return { atoms: (sign * BigInt(whole + fraction)).toString(), scale: fraction.length, unit };
}

export function toHedgeRequest(input: ScenarioInputs): HedgeRequest {
  function price(value: string, label: string) {
    const amount = decimal(value, "USD/GPU_HOUR" as const, label);
    if (BigInt(amount.atoms) === 0n) throw new Error(label + " must be greater than zero.");
    return amount;
  }
  return hedgeRequestSchema.parse({
    gpuHours: decimal(input.hours, "GPU_HOUR", "GPU hours"),
    providerInitial: price(input.providerInitial, "Current provider price"),
    providerScenario: price(input.providerScenario, "Scenario provider price"),
    indexInitial: price(input.indexInitial, "Current market reference"),
    indexScenario: price(input.indexScenario, "Scenario market reference"),
    direction: input.direction,
    exposureHours: input.exposure.trim() ? decimal(input.exposure, "GPU_HOUR", "Exposure hours") : null,
    feesUsd: input.fees.trim() ? decimal(input.fees, "USD", "Fees") : null,
    fundingUsd: input.funding.trim() ? decimal(input.funding, "USD", "Funding", true) : null,
    prediction: null,
  });
}

function roundDiv(value: bigint, divisor: bigint) {
  const sign = value < 0n ? -1n : 1n;
  return sign * ((sign * value + divisor / 2n) / divisor);
}

function rescale(atoms: bigint, from: number, to: number) {
  return from <= to ? atoms * 10n ** BigInt(to - from) : roundDiv(atoms, 10n ** BigInt(from - to));
}

function subtract(a: Scaled, b: Scaled): Scaled {
  const scale = Math.max(a.scale, b.scale);
  return { atoms: (rescale(BigInt(a.atoms), a.scale, scale) - rescale(BigInt(b.atoms), b.scale, scale)).toString(), scale, unit: a.unit };
}

function multiplyUsd(hours: Scaled, price: Scaled) {
  return rescale(BigInt(hours.atoms) * BigInt(price.atoms), hours.scale + price.scale, 6);
}

function usd(atoms: bigint) {
  return { atoms: atoms.toString(), scale: 6, unit: "USD" as const };
}
const cost = (value: Scaled) => rescale(BigInt(value.atoms), value.scale, 6);

export function calculateHedge(request: HedgeRequest): HedgeResult {
  const data = hedgeRequestSchema.parse(request);
  const initialBill = multiplyUsd(data.gpuHours, data.providerInitial);
  const scenarioBill = multiplyUsd(data.gpuHours, data.providerScenario);
  const delta = scenarioBill - initialBill;
  const gross = data.exposureHours === null
    ? null
    : multiplyUsd(data.exposureHours, subtract(data.indexScenario, data.indexInitial)) * (data.direction === "long" ? 1n : -1n);
  const net = gross === null || data.feesUsd === null || data.fundingUsd === null
    ? null
    : gross - cost(data.feesUsd) - cost(data.fundingUsd);

  const prediction = data.prediction;
  const predictionCost = prediction?.additionalFeeUsd ? cost(prediction.spendUsd) + cost(prediction.additionalFeeUsd) : null;
  return {
    initialBill: usd(initialBill),
    scenarioBill: usd(scenarioBill),
    additionalBill: usd(delta),
    grossEstimatedPnl: gross === null ? null : usd(gross),
    netEstimatedPnl: net === null ? null : usd(net),
    remainingBeforeCosts: gross === null ? null : usd(delta - gross),
    remainingAfterCosts: net === null ? null : usd(delta - net),
    predictionNetIfWin: prediction && predictionCost !== null ? usd(cost(prediction.grossPayoutIfWinUsd) - predictionCost) : null,
    predictionNetIfLose: predictionCost === null ? null : usd(-predictionCost),
    label: "Simulasi tagihan",
    warnings: [
      "The provider and reference prices can move by different amounts.",
      ...(data.feesUsd === null || data.fundingUsd === null ? ["Fees or funding are unknown."] : []),
    ],
  };
}

const wholeUsd = new Intl.NumberFormat("en-US");

export function formatUsd(amount: Scaled | null, options: { fixed?: boolean; signed?: boolean } = {}): string {
  if (amount === null) return "Unavailable";
  const cents = rescale(BigInt(amount.atoms), amount.scale, 2);
  const abs = cents < 0n ? -cents : cents;
  const sign = cents < 0n ? "−" : options.signed && cents > 0n ? "+" : "";
  const fraction = abs % 100n;
  return sign + "$" + wholeUsd.format(abs / 100n) + (fraction || options.fixed ? "." + fraction.toString().padStart(2, "0") : "");
}

export function offsetPercent(result: HedgeResult) {
  const bill = BigInt(result.additionalBill.atoms);
  const offset = BigInt(result.grossEstimatedPnl?.atoms ?? 0);
  if (bill <= 0n || offset <= 0n || offset > bill) return null;
  return Number(1000n * offset / bill) / 10;
}
