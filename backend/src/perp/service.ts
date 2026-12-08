import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import * as C from "../api/contracts";
import { ApiError, blocked, invalid } from "../api/errors";
import type { PredictionStore } from "../transaction/prediction-store";
import type { PublicIntents } from "../transaction/public";
import type { PerpVerification } from "./boundary";
import { BuyBody, CloseBody, CollateralBody } from "../api/requests";
const marketId = "h100-perp";
const disabled = {
  long: false,
  short: false,
  safeClose: false,
  deposit: false,
  withdraw: false,
};
export const unavailablePerp = {
  ...disabled,
  availability: "blocked" as const,
  reason: "Verified perpetual integration unavailable",
};
const snapshot = z.strictObject({
  request: C.QuoteRequestSchema,
  quote: C.QuoteSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
function same(a: unknown, b: unknown) {
  return isDeepStrictEqual(a, b);
}
function scaledCompare(a: C.Scaled, b: C.Scaled) {
  if (a.unit !== b.unit) throw invalid("Incompatible units");
  return (
    BigInt(a.atoms) * 10n ** BigInt(b.scale) -
    BigInt(b.atoms) * 10n ** BigInt(a.scale)
  );
}
export class PerpService {
  constructor(
    readonly adapter: C.PerpAdapter,
    private mode: C.Mode,
    private now: () => number,
    private quotes: PredictionStore,
    private intents: PublicIntents,
    private verified?: PerpVerification,
  ) {}
  source(value: C.Source) {
    if ((value === "mock") !== (this.mode === "mock"))
      throw blocked("Perpetual data provenance mismatch");
  }
  async market() {
    const m = C.MarketInfoSchema.parse(await this.adapter.getMarket(marketId));
    this.source(m.source);
    if (m.marketId !== marketId) throw blocked("Unexpected perpetual market");
    for (const k of Object.keys(disabled) as (keyof typeof disabled)[])
      m.capabilities[k] =
        m.availability !== "blocked" &&
        m.capabilities[k] &&
        (this.mode === "mock" || this.verified?.capabilities[k] === true);
    return m;
  }
  async oracle() {
    const o = C.OraclePriceSchema.parse(
      await this.adapter.getOraclePrice(marketId),
    );
    this.source(o.source);
    return o;
  }
  async registry() {
    const r = C.RegistryInfoSchema.nullable().parse(
      await this.adapter.getRegistry(marketId),
    );
    if (r) {
      this.source(r.referencePrice.source);
      if (r.venuePriceLinked)
        r.venuePriceLinked =
          r.evidenceSignatures.length > 0 &&
          (await this.verified?.registryLink?.(r)) === true;
    }
    return r;
  }
  async position(wallet: string) {
    await this.market();
    const p = C.PositionSnapshotSchema.nullable().parse(
      await this.adapter.readPosition({ wallet, marketId }),
    );
    if (p) {
      this.source(p.source);
      if (p.wallet !== wallet || p.marketId !== marketId)
        throw blocked("Unexpected position");
    }
    return p;
  }
  async collateral(wallet: string) {
    await this.market();
    return C.CollateralInfoSchema.parse(
      await this.adapter.getCollateral({ wallet, marketId }),
    );
  }
  async settlement(wallet: string, signature: string) {
    await this.market();
    const s = C.SettlementSchema.nullable().parse(
      await this.adapter.readSettlement({ wallet, marketId, signature }),
    );
    if (
      s &&
      (s.wallet !== wallet ||
        s.marketId !== marketId ||
        s.signature !== signature)
    )
      throw blocked("Settlement identity mismatch");
    return s;
  }
  async action(id: string, key: keyof typeof disabled) {
    if (id !== marketId)
      throw new ApiError("NOT_FOUND", "Unknown perpetual market", 404);
    const m = await this.market();
    if ((key === "deposit" || key === "withdraw") && !m.capabilities[key])
      throw new ApiError(
        "UNSUPPORTED",
        "Perpetual collateral action unavailable",
        409,
      );
    if (m.availability === "blocked")
      throw blocked(m.reason ?? "Perpetual market unavailable");
    if (!m.capabilities[key])
      throw new ApiError("UNSUPPORTED", "Perpetual action unavailable", 409);
    return m;
  }
  async fresh() {
    const o = await this.oracle();
    const age = o.observedAt ? this.now() - Date.parse(o.observedAt) : Infinity;
    if (
      o.stale ||
      !o.price ||
      BigInt(o.price.atoms) <= 0n ||
      o.maxAgeSeconds === null ||
      age < 0 ||
      age > 1000 * o.maxAgeSeconds
    )
      throw new ApiError(
        "STALE_ORACLE",
        "Fresh perpetual oracle required",
        409,
      );
  }
  async price(input: C.QuoteRequest) {
    const m = await this.action(input.marketId, input.side);
    await this.fresh();
    if (
      input.size.unit !== m.quantityUnit ||
      input.limitPrice.unit !== m.priceUnit
    )
      throw invalid("Unexpected market units");
    const q = C.QuoteSchema.parse(await this.adapter.quote(input));
    this.source(q.source);
    if (
      q.marketId !== marketId ||
      q.side !== input.side ||
      !same(q.limitPrice, input.limitPrice) ||
      !same(q.requestedSize, input.size)
    )
      throw blocked("Adapter returned different terms");
    if (Date.parse(q.expiresAt) <= this.now())
      throw new ApiError("QUOTE_EXPIRED", "Review a fresh quote", 409);
    if (
      q.estimatedPrice &&
      scaledCompare(q.estimatedPrice, input.limitPrice) *
        (input.side === "long" ? 1n : -1n) >
        0n
    )
      throw new ApiError(
        "SLIPPAGE_EXCEEDED",
        "Price exceeds approved limit",
        409,
      );
    return q;
  }
  async quote(raw: unknown) {
    const request = C.QuoteRequestSchema.parse(raw),
      quote = await this.price(request),
      quoteId = randomUUID();
    this.quotes.putQuote(this.mode + ":perp", quoteId, {
      request,
      quote,
      createdAt: new Date(this.now()).toISOString(),
      expiresAt: quote.expiresAt,
    });
    return { ...quote, quoteId, wallet: request.wallet };
  }
  private async build(
    action: string,
    expiresAt: string,
    create: () => Promise<C.UnsignedTransaction>,
    approved: unknown,
    summary: string,
  ) {
    return {
      approved,
      summary,
      expiresAt,
      payload:
        this.mode === "mock"
          ? { kind: "mock" as const, scenarioId: action }
          : { kind: "devnet" as const, transaction: await create() },
    };
  }
  async open(raw: unknown) {
    const b = BuyBody.parse(raw);
    return this.intents.prepare(
      "perp_open",
      b.wallet,
      marketId,
      b.clientRequestId,
      b,
      async () => {
        const saved = snapshot.parse(
          this.quotes.readQuote(this.mode + ":perp", b.quoteId),
        );
        if (saved.request.wallet !== b.wallet)
          throw new ApiError("INTENT_MISMATCH", "Quote wallet mismatch", 409);
        if (Date.parse(saved.expiresAt) <= this.now())
          throw new ApiError("QUOTE_EXPIRED", "Review a fresh quote", 409);
        const q = await this.price(saved.request);
        for (const k of [
          "estimatedFillSize",
          "estimatedPrice",
          "fee",
          "margin",
          "liquidationPrice",
          "source",
          "warnings",
        ] as const)
          if (!same(q[k], saved.quote[k]))
            this.quotes.invalidateQuote(this.mode + ":perp", b.quoteId);
        const approved = { ...saved.request, quote: saved.quote };
        return this.build(
          "perp_open",
          saved.expiresAt,
          () => this.adapter.open(approved),
          approved,
          "Open " +
            q.side +
            " " +
            q.requestedSize.atoms +
            " atoms at the reviewed limit",
        );
      },
      () => this.quotes.readQuote(this.mode + ":perp", b.quoteId),
    );
  }
  async close(raw: unknown) {
    const { clientRequestId, ...b } = CloseBody.parse(raw);
    return this.intents.prepare(
      "perp_close",
      b.wallet,
      b.marketId,
      clientRequestId,
      b,
      async () => {
        const m = await this.action(b.marketId, "safeClose");
        const p = await this.position(b.wallet);
        if (
          !p ||
          scaledCompare(b.size, p.size) > 0n ||
          b.limitPrice.unit !== m.priceUnit
        )
          throw invalid(
            "Close requires an existing position and compatible limit",
          );
        return this.build(
          "perp_close",
          new Date(this.now() + 30000).toISOString(),
          () => this.adapter.close(b),
          b,
          "Close the reviewed size using venue-enforced safe close",
        );
      },
    );
  }
  async transfer(action: "deposit" | "withdraw", raw: unknown) {
    const { clientRequestId, ...b } = CollateralBody.parse(raw);
    return this.intents.prepare(
      action === "deposit" ? "perp_deposit" : "perp_withdraw",
      b.wallet,
      b.marketId,
      clientRequestId,
      b,
      async () => {
        const m = await this.action(b.marketId, action);
        if (
          BigInt(b.amount.atoms) <= 0n ||
          b.amount.mint !== m.collateralMint ||
          b.amount.decimals !== m.collateralDecimals
        )
          throw invalid("Invalid collateral amount or mint");
        return this.build(
          action,
          new Date(this.now() + 30000).toISOString(),
          () => this.adapter[action](b),
          b,
          action + " " + b.amount.atoms + " collateral atoms",
        );
      },
    );
  }
}
