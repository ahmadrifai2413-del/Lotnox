import { describe, expect, it, vi } from "vitest";
import { createClient, parseEnvelope } from "@/lib/api/client";
import { capabilitiesSchema, oracleSchema } from "@/lib/api/contract";
import { fixtureCapabilities, fixtureOracle } from "@/mocks/market";

const mockMeta = { mode: "mock", network: "devnet", requestId: "fixture" };

describe("v1 API boundary", () => {
  it("returns deterministic market and capability reads without fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const mock = createClient("mock", "example");
      expect((await mock.capabilities()).perp.short).toBe(false);
      expect(await mock.oracle()).toEqual(fixtureOracle);
      expect((await mock.predictions())[0].marketId).toBe("h100-yes-no");
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it("rejects a mock envelope and mock provenance even if relabeled as devnet", () => {
    expect(() => parseEnvelope("devnet", capabilitiesSchema, { data: fixtureCapabilities, meta: mockMeta })).toThrow("mode");
    expect(() => parseEnvelope("devnet", oracleSchema, { data: fixtureOracle, meta: { ...mockMeta, mode: "devnet" } })).toThrow("provenance");
    expect(() => parseEnvelope("devnet", oracleSchema, { data: { payload: { kind: "mock" } }, meta: { ...mockMeta, mode: "devnet" } })).toThrow("provenance");
  });

  it("rejects noncanonical integer strings and never falls back to a fixture", async () => {
    expect(() => parseEnvelope("mock", oracleSchema, { data: { ...fixtureOracle, price: { ...fixtureOracle.price, atoms: "003500000" } }, meta: mockMeta })).toThrow("schema");
    await expect(createClient("devnet").oracle()).rejects.toThrow("Devnet integration");
  });

  it("preserves unknown feed data and lets prediction remain available when perp is blocked", async () => {
    const missing = createClient("mock", "missing");
    expect((await missing.oracle()).price).toBeNull();
    expect((await missing.capabilities()).perp.long).toBe(false);
    expect((await missing.capabilities()).prediction.availability).toBe("ready");
  });
});
