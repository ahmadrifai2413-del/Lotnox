import { describe, it, expect } from "vitest";
import { config } from "../src/config/env";
import {
  IntSchema,
  QuoteRequestSchema,
  PredictionQuoteSchema,
  OraclePriceSchema,
  PreparedIntentSchema,
} from "../src/api/contracts";
import { manifest, ManifestSchema } from "../src/prediction/manifest";
import { fixtureQuote } from "../src/prediction/fixtures";
import { oracle, mockPerp } from "../src/perp/mock";
describe("v1 contract", () => {
  it.each(["00", "-0", "+3", "1.0", "1e8", 2, null])(
    "rejects noncanonical atoms %j",
    (v) => {
      expect(IntSchema.safeParse(v).success).toBe(false);
    },
  );
  it("keeps unknown observations distinct from zero", () => {
    expect(
      OraclePriceSchema.parse({ ...oracle, price: null }).price,
    ).toBeNull();
    expect(
      OraclePriceSchema.safeParse({ ...oracle, observedSlot: 2 ** 53 }).success,
    ).toBe(false);
  });
  it("locks fee-inclusive deterministic quote", () => {
    const q = PredictionQuoteSchema.parse(fixtureQuote);
    expect(q.source).toBe("mock");
    expect(q.minOut.atoms).toBe("11880000");
    expect(q.totalDebit).toEqual(q.spend);
    expect(q.feeIncluded).toBe(true);
  });
  it("rejects mock bytes and unknown fields", () => {
    const intent = {
      intentId: "i",
      clientRequestId: "c",
      marketId: "h100-yes-no",
      wallet: fixtureQuote.wallet,
      action: "prediction_buy",
      expiresAt: fixtureQuote.expiresAt,
      summary: "mock",
      payload: { kind: "mock", scenarioId: "yes" },
    };
    expect(PreparedIntentSchema.safeParse(intent).success).toBe(true);
    expect(
      PreparedIntentSchema.safeParse({
        ...intent,
        payload: { ...intent.payload, transactionBase64: "Zm9v" },
      }).success,
    ).toBe(false);
    expect(
      QuoteRequestSchema.safeParse({ ...fixtureQuote, side: "long" }).success,
    ).toBe(false);
  });
  it("retains pending market fields", () => {
    expect(ManifestSchema.parse(manifest).marketAddress).toBeNull();
    expect(
      ManifestSchema.safeParse({ ...manifest, network: "mainnet" }).success,
    ).toBe(false);
    expect(
      ManifestSchema.safeParse({ ...manifest, marketAuthority: "abc" }).success,
    ).toBe(false);
  });
  it("isolates mock fixtures and rejects transaction building", async () => {
    const a = await mockPerp.getMarket("h100-perp");
    a.source = "venue";
    expect((await mockPerp.getMarket("h100-perp")).source).toBe("mock");
    await expect(
      mockPerp.close({
        marketId: a.marketId,
        wallet: fixtureQuote.wallet,
        size: oracle.price!,
        limitPrice: oracle.price!,
      }),
    ).rejects.toMatchObject({ code: "UNSUPPORTED" });
  });
});
describe("configuration", () => {
  it("defaults to mock Devnet on port 4000", () => {
    expect(config({})).toMatchObject({
      MODE: "mock",
      PORT: 4000,
      NETWORK: "devnet",
    });
  });
  it.each([
    { MODE: "real" },
    { NETWORK: "mainnet" },
    { PORT: "65536" },
    { ORBITFLARE_URL: "https://example.com/?secret=hidden" },
    { ORBITFLARE_URL: "http://devnet.rpc.orbitflare.com" },
  ])("rejects invalid config", (env) => {
    expect(() => config(env)).toThrow("Invalid environment fields");
  });
});
