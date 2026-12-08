import {
  HedgeRequestSchema,
  type Scaled,
  type HedgeResult,
} from "../api/contracts";
import { invalid } from "../api/errors";
export function decimalAtoms(value: string, scale: number): bigint {
  if (
    !Number.isSafeInteger(scale) ||
    scale < 0 ||
    scale > 255 ||
    value.length > 128 ||
    !/^-?(0|[1-9]\d*)(\.\d+)?$/.test(value)
  )
    throw invalid("Invalid decimal");
  const [whole, fraction = ""] = value.replace("-", "").split(".");
  if (fraction.length > scale) throw invalid("Fraction exceeds scale");
  return (
    (value.startsWith("-") ? -1n : 1n) *
    BigInt(whole + fraction.padEnd(scale, "0"))
  );
}
export function hedge(input: unknown): HedgeResult {
  const h = HedgeRequestSchema.parse(input);
  const amounts = [
    h.feesUsd,
    h.fundingUsd,
    h.prediction?.spendUsd,
    h.prediction?.grossPayoutIfWinUsd,
    h.prediction?.additionalFeeUsd,
  ];
  for (const v of amounts)
    if (v && (v.unit !== "USD" || (v !== h.fundingUsd && BigInt(v.atoms) < 0n)))
      throw invalid("Invalid USD cost or payout");
  for (const v of [h.gpuHours, h.exposureHours])
    if (v && (v.unit !== "GPU_HOUR" || BigInt(v.atoms) < 0n))
      throw invalid("Invalid hours");
  for (const v of [
    h.indexInitial,
    h.indexScenario,
    h.providerInitial,
    h.providerScenario,
  ])
    if (v.unit !== "USD/GPU_HOUR" || BigInt(v.atoms) <= 0n)
      throw invalid("Invalid hourly price");
  // Keep full product precision until the final result.
  const scale = Math.max(
    6,
    ...amounts.map((v) => v?.scale ?? 0),
    h.gpuHours.scale +
      Math.max(h.providerInitial.scale, h.providerScenario.scale),
    (h.exposureHours?.scale ?? 0) +
      Math.max(h.indexInitial.scale, h.indexScenario.scale),
  );
  if (scale > 255) throw invalid("Result exceeds supported scale");
  const at = (v: Scaled, s: number) =>
    BigInt(v.atoms) * 10n ** BigInt(s - v.scale);
  const bill = (hours: Scaled, rate: Scaled) =>
    BigInt(hours.atoms) * at(rate, scale - hours.scale);
  const usd = (n: bigint | null) => {
    if (n === null) return null;
    const atoms = n.toString();
    if (atoms.length > 128) throw invalid("Result exceeds supported precision");
    return { atoms, scale, unit: "USD" };
  };
  const initial = bill(h.gpuHours, h.providerInitial),
    scenario = bill(h.gpuHours, h.providerScenario),
    extra = scenario - initial;
  const gross = h.exposureHours
    ? (bill(h.exposureHours, h.indexScenario) -
        bill(h.exposureHours, h.indexInitial)) *
      (h.direction === "long" ? 1n : -1n)
    : null;
  const net =
    gross !== null && h.feesUsd && h.fundingUsd
      ? gross - at(h.feesUsd, scale) - at(h.fundingUsd, scale)
      : null;
  const p = h.prediction,
    lose = p?.additionalFeeUsd
      ? -at(p.spendUsd, scale) - at(p.additionalFeeUsd, scale)
      : null;
  return {
    initialBill: usd(initial)!,
    scenarioBill: usd(scenario)!,
    additionalBill: usd(extra)!,
    grossEstimatedPnl: usd(gross),
    netEstimatedPnl: usd(net),
    remainingBeforeCosts: usd(gross === null ? null : extra - gross),
    remainingAfterCosts: usd(net === null ? null : extra - net),
    predictionNetIfWin: usd(
      p && lose !== null ? lose + at(p.grossPayoutIfWinUsd, scale) : null,
    ),
    predictionNetIfLose: usd(lose),
    label: "Simulasi tagihan",
    warnings:
      net === null
        ? ["Net estimate unavailable with missing exposure or costs"]
        : [],
  };
}
