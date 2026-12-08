import { it, expect } from "vitest";
import { decimalAtoms, hedge } from "../src/calculator/hedge";
const hours = (atoms: string) => ({ atoms, scale: 0, unit: "GPU_HOUR" }),
  price = (atoms: string) => ({ atoms, scale: 6, unit: "USD/GPU_HOUR" }),
  usd = (atoms: string) => ({ atoms, scale: 6, unit: "USD" });
export const scenario = {
  gpuHours: hours("300"),
  providerInitial: price("3500000"),
  providerScenario: price("4300000"),
  indexInitial: price("3500000"),
  indexScenario: price("3800000"),
  direction: "long",
  exposureHours: hours("300"),
  feesUsd: null,
  fundingUsd: null,
  prediction: null,
};
it("floors sizes, buy limits and min-out, and rounds sell limits and conservative fees up", async () => {
  const { roundDownToStep, roundUpToStep, minAfterSlippage, conservativeFee } =
    await import("../src/calculator/rounding.js");
  expect(roundDownToStep(101n, 5n)).toBe(100n);
  expect(roundUpToStep(101n, 5n)).toBe(105n);
  expect(conservativeFee(1n, 200)).toBe(1n);
  expect(minAfterSlippage(12000001n, 100)).toBe(11880000n);
  expect(() => minAfterSlippage(1n, 10001)).toThrow();
});
it("reproduces RISK-1 and preserves unknown net", () => {
  expect(hedge(scenario)).toMatchObject({
    initialBill: usd("1050000000"),
    scenarioBill: usd("1290000000"),
    additionalBill: usd("240000000"),
    grossEstimatedPnl: usd("90000000"),
    remainingBeforeCosts: usd("150000000"),
    netEstimatedPnl: null,
    remainingAfterCosts: null,
  });
});
it("separates zero cost, unknown exposure and zero hours", () => {
  expect(
    hedge({ ...scenario, feesUsd: usd("0"), fundingUsd: usd("0") })
      .netEstimatedPnl,
  ).toEqual(usd("90000000"));
  expect(
    hedge({ ...scenario, exposureHours: null }).grossEstimatedPnl,
  ).toBeNull();
  expect(
    hedge({ ...scenario, gpuHours: hours("0") }).additionalBill.atoms,
  ).toBe("0");
  expect(
    hedge({ ...scenario, exposureHours: hours("0") }).grossEstimatedPnl?.atoms,
  ).toBe("0");
});
it("preserves signed downside and short direction", () => {
  expect(
    hedge({ ...scenario, indexScenario: price("3000000") }).grossEstimatedPnl
      ?.atoms,
  ).toBe("-150000000");
  expect(
    hedge({ ...scenario, direction: "short" }).grossEstimatedPnl?.atoms,
  ).toBe("-90000000");
});
it("computes above 2^53 and handles partial hours exactly", () => {
  const h = "9007199254740993";
  expect(hedge({ ...scenario, gpuHours: hours(h) }).additionalBill.atoms).toBe(
    (BigInt(h) * 800000n).toString(),
  );
  expect(
    hedge({ ...scenario, gpuHours: { ...hours("5"), scale: 1 } }).initialBill,
  ).toEqual({ unit: "USD", scale: 7, atoms: "17500000" });
  expect(decimalAtoms("-0.010", 6)).toBe(-10000n);
  expect(() => decimalAtoms("1.01", 1)).toThrow();
});
it("rejects wrong units and negative fees", () => {
  expect(() => hedge({ ...scenario, indexInitial: usd("5") })).toThrow();
  expect(() => hedge({ ...scenario, feesUsd: usd("-1") })).toThrow();
});
it("subtracts additional fees exactly once", () => {
  const prediction = {
    spendUsd: usd("10000000"),
    grossPayoutIfWinUsd: usd("12000000"),
    additionalFeeUsd: usd("0"),
  };
  expect(hedge({ ...scenario, prediction }).predictionNetIfWin).toEqual(
    usd("2000000"),
  );
  expect(
    hedge({
      ...scenario,
      prediction: { ...prediction, additionalFeeUsd: null },
    }).predictionNetIfLose,
  ).toBeNull();
});

it("treats funding received as a credit and counts an additional prediction fee once", () => {
  const result = hedge({
    ...scenario,
    feesUsd: usd("2000000"),
    fundingUsd: usd("-1000000"),
    prediction: {
      spendUsd: usd("10000000"),
      grossPayoutIfWinUsd: usd("12000000"),
      additionalFeeUsd: usd("100000"),
    },
  });
  expect(result.netEstimatedPnl).toEqual(usd("89000000"));
  expect(result.remainingAfterCosts).toEqual(usd("151000000"));
  expect(result.predictionNetIfWin).toEqual(usd("1900000"));
  expect(result.predictionNetIfLose).toEqual(usd("-10100000"));
});
