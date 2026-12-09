import { z } from "zod";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ComputeBudgetProgram, PublicKey, Transaction } from "@solana/web3.js";
import * as C from "../api/contracts";
import { ApiError, blocked, invalid } from "../api/errors";
import { BuyBody, ClaimBody } from "../api/requests";
import { fixtureKey, fixtureMarket, fixtureQuote } from "./fixtures";
import { minAfterSlippage } from "../calculator/rounding";
import {
  units,
  winningBalance,
  type MarketLifecycle,
  type Preview,
} from "./lifecycle";
import { manifest, officialCollateral } from "./manifest";
import { PredictionDesk } from "./runtime";
import { unsigned } from "../transaction/message";
import type { PredictionStore } from "../transaction/prediction-store";
import type { PublicIntents } from "../transaction/public";
const marketId = manifest.marketId;
const stored = z.strictObject({
  request: C.PredictionQuoteRequestSchema,
  quote: C.PredictionQuoteSchema,
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export class PredictionService {
  constructor(
    private mode: C.Mode,
    private now: () => number,
    private engine: () => MarketLifecycle,
    private quotes: PredictionStore,
    private intents: PublicIntents,
  ) {}
  private namespace() {
    return this.mode === "mock"
      ? "mock:prediction"
      : this.engine().identity.digest + ":http";
  }
  async inspect() {
    if (this.mode === "mock")
      return {
        ...fixtureMarket,
        state:
          this.now() >= Date.parse(fixtureMarket.endTs)
            ? ("awaiting_resolution" as const)
            : ("open" as const),
      };
    const m = this.engine();
    await m.verifyDeployment();
    await m.collateralAndOutcomes();
    const info = C.PredictionMarketSchema.parse(
      await new PredictionDesk(m, this.intents.store).inspect(),
    );
    if (
      info.source !== "venue" ||
      info.dataKind === "mock" ||
      info.marketId !== marketId ||
      info.address !== m.identity.market.toBase58()
    )
      throw blocked("Unexpected prediction market provenance");
    return info;
  }
  async positions(wallet: string) {
    if (this.mode === "mock") return [];
    await this.inspect();
    const p = C.PredictionPositionSchema.parse(
      await this.engine().position(wallet),
    );
    if (p.source !== "venue" || p.wallet !== wallet || p.marketId !== marketId)
      throw blocked("Unexpected prediction position");
    return [p];
  }
  async capabilities(): Promise<C.Capabilities["prediction"]> {
    try {
      const info = await this.inspect(),
        buy =
          info.state === "open" &&
          (this.mode === "mock" ||
            BigInt(
              (await this.engine().pool()).state.totalLpShares.toString(),
            ) > 0n);
      const claim = info.state === "resolved";
      return {
        availability: buy || claim ? "ready" : "degraded",
        reason:
          buy || claim ? null : "Market closed or funded liquidity unavailable",
        buy,
        claim,
      };
    } catch {
      return {
        availability: "blocked",
        reason: "Verified H100 market and Devnet reads required",
        buy: false,
        claim: false,
      };
    }
  }
  async pricing(q: C.PredictionQuoteRequest) {
    const info = await this.inspect();
    if (q.marketId !== marketId)
      throw new ApiError("NOT_FOUND", "Unknown prediction market", 404);
    if (info.state !== "open")
      throw new ApiError("MARKET_CLOSED", "Prediction market closed", 409);
    const asset =
      this.mode === "mock" ? officialCollateral : this.engine().collateralAsset;
    if (
      q.spend.mint !== info.collateralMint ||
      q.spend.decimals !== info.collateralDecimals ||
      q.spend.symbol !== asset.symbol ||
      q.slippageBps >= 10000
    )
      throw invalid("Invalid prediction budget or slippage");
    const n = units(q.spend.atoms);
    if (this.mode === "devnet") {
      const m = this.engine();
      if (BigInt((await m.pool()).state.totalLpShares.toString()) <= 0n)
        throw blocked("Funded H100 liquidity unavailable");
      const price = C.PredictionQuoteSchema.parse(await m.quote(q));
      const { wallet, marketId, outcome, spend, slippageBps } = price;
      if (
        price.source !== "venue" ||
        !isDeepStrictEqual(q, {
          wallet,
          marketId,
          outcome,
          spend,
          slippageBps,
        }) ||
        !isDeepStrictEqual(price.totalDebit, q.spend) ||
        price.minOut.mint !== (q.outcome === "YES" ? m.yes : m.no).toBase58() ||
        BigInt(price.minOut.atoms) <= 0n
      )
        throw blocked("Prediction quote differs from approved request");
      return price;
    }
    const out = {
      ...fixtureQuote.estimatedOut,
      symbol: q.outcome,
      mint: fixtureKey(q.outcome.toLowerCase()),
      atoms: ((n * 12n) / 10n).toString(),
    };
    const min = minAfterSlippage(BigInt(out.atoms), q.slippageBps);
    if (min === 0n) throw invalid("Slippage leaves zero output");
    return {
      ...fixtureQuote,
      ...q,
      quoteId: randomUUID(),
      totalDebit: q.spend,
      fee: { ...q.spend, atoms: ((n * 200n) / 10000n).toString() },
      estimatedOut: out,
      minOut: { ...out, atoms: min.toString() },
      expiresAt: new Date(
        Math.min(this.now() + 60000, Date.parse(info.endTs)),
      ).toISOString(),
    };
  }
  async quote(raw: unknown) {
    const request = C.PredictionQuoteRequestSchema.parse(raw),
      quote = await this.pricing(request);
    this.quotes.putQuote(this.namespace(), quote.quoteId, {
      quote,
      request,
      expiresAt: quote.expiresAt,
      createdAt: new Date(this.now()).toISOString(),
    });
    return quote;
  }
  private async verifyPreview(
    p: Preview,
    wallet: string,
    buy?: C.PredictionQuote,
  ) {
    const m = this.engine(),
      key = new PublicKey(wallet),
      wire = p.transaction;
    if (
      p.program !== manifest.programId ||
      p.market !== m.identity.market.toBase58() ||
      p.signer !== wallet ||
      p.operation !== (buy ? "buy" : "claim") ||
      p.network !== "devnet"
    )
      throw blocked("Unexpected prediction instruction identity");
    const expected = buy
      ? await m.swapIxs(
          key,
          buy.outcome,
          units(buy.totalDebit.atoms),
          units(buy.minOut.atoms),
        )
      : [
          ...[m.yes, m.no, m.collateralMint].map((mint) =>
            m.ensure(key, key, mint),
          ),
          await m.sdk.ix.claimWinnings({
            market: m.identity.market,
            signer: key,
          }),
        ];
    const reference = new Transaction({
      feePayer: key,
      recentBlockhash: wire.blockhash,
    }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1000000 }),
      ...expected,
    );
    if (
      !unsigned(wire, wallet)
        .serializeMessage()
        .equals(reference.serializeMessage())
    )
      throw blocked("Unexpected prediction instructions or accounts");
  }
  async buy(raw: unknown) {
    const b = BuyBody.parse(raw);
    return this.intents.prepare(
      "prediction_buy",
      b.wallet,
      marketId,
      b.clientRequestId,
      b,
      async () => {
        const { quote: q, request } = stored.parse(
          this.quotes.readQuote(this.namespace(), b.quoteId),
        );
        if (q.wallet !== b.wallet || q.marketId !== marketId)
          throw new ApiError(
            "INTENT_MISMATCH",
            "Prediction quote binding mismatch",
            409,
          );
        if (Date.parse(q.expiresAt) <= this.now())
          throw new ApiError(
            "QUOTE_EXPIRED",
            "Review a fresh prediction quote",
            409,
          );
        const fresh = await this.pricing(request);
        if (
          !isDeepStrictEqual(q.totalDebit, fresh.totalDebit) ||
          !isDeepStrictEqual(q.fee, fresh.fee) ||
          q.minOut.mint !== fresh.estimatedOut.mint ||
          BigInt(fresh.estimatedOut.atoms) < BigInt(q.minOut.atoms)
        )
          this.quotes.invalidateQuote(this.namespace(), b.quoteId);
        if (this.mode === "mock")
          return {
            summary:
              "Illustrative " +
              q.outcome +
              " buy for " +
              q.spend.atoms +
              " mUSDC atoms",
            expiresAt: q.expiresAt,
            payload: {
              kind: "mock",
              scenarioId: "prediction_buy_" + q.outcome,
            },
            approved: q,
          };
        const p = await this.engine().purchase(q, b.wallet);
        await this.verifyPreview(p, b.wallet, q);
        if (
          p.requiredMusdcAtoms !== q.totalDebit.atoms ||
          p.expected.minOut !== q.minOut.atoms ||
          p.expected.outcome !== q.outcome ||
          Date.parse(p.expiresAt) > Date.parse(q.expiresAt)
        )
          throw blocked("Prediction preview differs from quote");
        return {
          preview: p,
          summary: p.changes,
          expiresAt: p.expiresAt,
          payload: { kind: "devnet", transaction: p.transaction },
          approved: q,
        };
      },
      () => this.quotes.readQuote(this.namespace(), b.quoteId),
    );
  }
  async claim(raw: unknown) {
    const b = ClaimBody.parse(raw);
    return this.intents.prepare(
      "prediction_claim",
      b.wallet,
      marketId,
      b.clientRequestId,
      b,
      async () => {
        const m = await this.inspect();
        if (m.state !== "resolved" || this.mode === "mock")
          throw new ApiError(
            "NOT_RESOLVED",
            "Prediction market unresolved",
            409,
          );
        const [pos] = await this.positions(b.wallet);
        const n = winningBalance(
          pos!.outcome,
          BigInt(pos!.yesBalance!.atoms),
          BigInt(pos!.noBalance!.atoms),
        );
        const p = await this.engine().claim(b.wallet);
        if (
          p.expected.claimable !== n.toString() ||
          p.expected.outcome !== pos!.outcome
        )
          throw blocked("Claim position changed");
        await this.verifyPreview(p, b.wallet);
        return {
          preview: p,
          summary: p.changes,
          expiresAt: p.expiresAt,
          payload: { kind: "devnet", transaction: p.transaction },
        };
      },
    );
  }
}
