import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { MarketLifecycle } from "./lifecycle";
import { specSchema, hash, evaluate, type Spec } from "./specification";
import { PredictionStore } from "../transaction/prediction-store";
import type { PreparedIntent } from "../api/contracts";
import type { Rpc } from "../rpc/client";
import { blocked, invalid } from "../api/errors";
import type { RecordRow } from "../transaction/prediction-store";
import type { Preview } from "./lifecycle";
export const runtimeDir = (
  dir = process.env.PREDICTION_RUN_DIR || ".lotnox/prediction",
) => resolve(dir);
export const specFile = (dir = runtimeDir()) => join(dir, "spec.json");
export function readSpec(dir = runtimeDir()): Spec {
  if (!existsSync(specFile(dir)))
    throw blocked("Freeze the H100 market specification first");
  return specSchema.parse(JSON.parse(readFileSync(specFile(dir), "utf8")));
}
export function openStore() {
  mkdirSync(runtimeDir(), { recursive: true });
  return new PredictionStore(join(runtimeDir(), "intents.sqlite"));
}
export class PredictionDesk {
  constructor(
    readonly market: MarketLifecycle,
    readonly store: PredictionStore,
  ) {}
  static open(rpc: Rpc) {
    return new PredictionDesk(
      new MarketLifecycle(rpc, readSpec()),
      openStore(),
    );
  }
  async inspect() {
    const info = await this.market.inspect();
    if (info.state !== "resolved") return info;
    const calc = evaluate(
      this.market.spec.required,
      this.market.spec.observations,
      this.market.spec.datasetHash,
    );
    if (calc.outcome !== info.outcome)
      throw blocked("Observed resolution differs from dataset");
    const row = this.store.verifiedResolution(info.address!);
    if (!row || !row.signature) return info;
    return {
      ...info,
      resolution: {
        average: calc.average,
        datasetHash: this.market.spec.datasetHash,
        signature: String(row.signature),
      },
    };
  }
  async quote(q: Parameters<MarketLifecycle["quote"]>[0]) {
    return this.store.saveQuote(
      this.market.identity.digest,
      await this.market.quote(q),
    );
  }
  async prepare(
    wallet: string,
    action: "buy" | "claim",
    requestId: string,
    quoteId?: string,
  ) {
    if (!requestId || requestId.length > 128)
      throw invalid("Invalid client request ID");
    const row = await this.store.prepare(
      hash([this.market.identity.digest, wallet, action]),
      requestId,
      { quoteId: quoteId ?? null },
      () =>
        action === "claim"
          ? this.market.claim(wallet)
          : this.market.purchase(
              this.store.quote(this.market.identity.digest, quoteId!, wallet),
              wallet,
            ),
    );
    return row;
  }
  wire(row: RecordRow, requestId: string): PreparedIntent {
    const p = JSON.parse(row.payload) as Preview;
    return {
      intentId: row.id,
      clientRequestId: requestId,
      action: p.operation === "claim" ? "prediction_claim" : "prediction_buy",
      marketId: "h100-yes-no",
      wallet: p.signer,
      expiresAt: p.expiresAt,
      summary: p.changes,
      payload: { kind: "devnet", transaction: p.transaction },
    };
  }
}
