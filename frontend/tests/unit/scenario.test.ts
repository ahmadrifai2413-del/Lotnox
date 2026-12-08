import { describe, expect, it } from "vitest";
import { calculateHedge, exampleInputs, toHedgeRequest } from "@/lib/money/scenario";

describe("GPU bill simulation", () => {
  it("matches the shared 300-hour fixture exactly and keeps unknown costs null", () => {
    const result = calculateHedge(toHedgeRequest(exampleInputs));
    expect(result.initialBill.atoms).toBe("1050000000");
    expect(result.scenarioBill.atoms).toBe("1290000000");
    expect(result.additionalBill.atoms).toBe("240000000");
    expect(result.grossEstimatedPnl?.atoms).toBe("90000000");
    expect(result.remainingBeforeCosts?.atoms).toBe("150000000");
    expect(result.netEstimatedPnl).toBeNull();
    expect(result.remainingAfterCosts).toBeNull();
  });

  it("uses explicit zero costs and accepts funding received as a negative cost", () => {
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, fees: "0", funding: "0" })).netEstimatedPnl?.atoms).toBe("90000000");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, fees: "4", funding: "-5" })).netEstimatedPnl?.atoms).toBe("91000000");
  });

  it("handles falling prices, short direction, zero hours, and absent exposure", () => {
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, indexScenario: "3.20" })).grossEstimatedPnl?.atoms).toBe("-90000000");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, indexScenario: "3.20", direction: "short" })).grossEstimatedPnl?.atoms).toBe("90000000");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, hours: "0", exposure: "0" })).remainingBeforeCosts?.atoms).toBe("0");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, exposure: "" })).grossEstimatedPnl).toBeNull();
  });

  it("preserves a signed over-offset and integers larger than Number.MAX_SAFE_INTEGER", () => {
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, exposure: "1000" })).remainingBeforeCosts?.atoms).toBe("-60000000");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, hours: "9007199254740993" })).initialBill.atoms).toBe("31525197391593475500000");
  });

  it("rounds USD to six places with consistent half-away-from-zero behavior", () => {
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, hours: ".5", providerInitial: ".000001", providerScenario: ".000003" })).scenarioBill.atoms).toBe("2");
    expect(calculateHedge(toHedgeRequest({ ...exampleInputs, exposure: ".5", indexScenario: "3.499999" })).grossEstimatedPnl?.atoms).toBe("-1");
  });

  it.each(["-1", "3e3", "Infinity", "NaN", "1.2345678"])("rejects invalid GPU hours %s", (hours) => {
    expect(() => toHedgeRequest({ ...exampleInputs, hours })).toThrow("GPU hours");
  });

  it("rejects zero prices, negative fees and mismatched units on the mock route", () => {
    expect(() => toHedgeRequest({ ...exampleInputs, providerInitial: "0" })).toThrow("greater than zero");
    expect(() => toHedgeRequest({ ...exampleInputs, fees: "-.01" })).toThrow("Fees");
    expect(() => calculateHedge({ ...toHedgeRequest(exampleInputs), gpuHours: { atoms: "300", scale: 0, unit: "USD" } })).toThrow();
  });
});
