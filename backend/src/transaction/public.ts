import type {
  PreparedIntent,
  TransactionObservation,
  Mode,
  UnsignedTransaction,
} from "../api/contracts";
import {
  PreparedIntentSchema,
  TransactionObservationSchema,
} from "../api/contracts";
import { ApiError, blocked } from "../api/errors";
import { PredictionStore, type RecordRow } from "./prediction-store";
import { signed, unsigned, messageDigest } from "./message";
import type { Rpc } from "../rpc/client";
import type { MarketLifecycle, Preview } from "../prediction/lifecycle";
import { verifiedEffects, type PerpVerification } from "../perp/boundary";
import { receipt } from "./receipt";
import { reconcile } from "./reconcile";
import { hash } from "../prediction/specification";
type Intent = Omit<PreparedIntent, "intentId">;
type Build = {
  payload: PreparedIntent["payload"];
  expiresAt: string;
  summary: string;
  preview?: Preview;
  approved?: unknown;
};
type RecordData = {
  publicIntent: Intent;
  request: unknown;
  approved: unknown;
  digest?: string;
  firstSlot?: number;
  programs?: string[];
  accounts?: string[];
};
export class PublicIntents {
  constructor(
    readonly store: PredictionStore,
    readonly rpc: Rpc,
    readonly mode: Mode,
    readonly now: () => number,
    private market: () => MarketLifecycle,
    private verification?: PerpVerification,
  ) {}
  private data(row: RecordRow) {
    const data = JSON.parse(row.payload) as RecordData;
    if (data.publicIntent?.payload.kind !== this.mode)
      throw new ApiError("NOT_FOUND", "Unknown public intent", 404);
    return data;
  }
  async prepare(
    action: Intent["action"],
    wallet: string,
    marketId: string,
    clientRequestId: string,
    request: unknown,
    build: () => Promise<Build>,
    checkQuote?: () => void,
  ) {
    const row = await this.store.prepare(
      hash(["http", this.mode, wallet, action]),
      clientRequestId,
      request,
      async () => {
        const { payload, summary, expiresAt, preview, approved } =
          await build();
        if (payload.kind !== this.mode)
          throw blocked("Intent provenance mismatch");
        const intent = {
          wallet,
          action,
          marketId,
          clientRequestId,
          summary,
          expiresAt,
          payload,
        };
        PreparedIntentSchema.parse({ ...intent, intentId: "pending" });
        const data: RecordData = {
          publicIntent: intent,
          request,
          approved: approved ?? request,
        };
        if (payload.kind === "devnet") {
          await this.rpc.primaryReady();
          const w = payload.transaction,
            tx = unsigned(w, wallet);
          if (action.startsWith("perp_"))
            await this.verifyPerp(action, data, w, wallet);
          data.digest = messageDigest(tx);
          data.programs = tx.instructions.map((ix) => ix.programId.toBase58());
          data.accounts = tx
            .compileMessage()
            .accountKeys.map((k) => k.toBase58());
          // Capture a conservative lower bound before the wallet sees the message.
          data.firstSlot = await this.rpc.slot();
          await this.valid(w, expiresAt);
        }
        if (Date.parse(expiresAt) <= this.now())
          throw new ApiError("QUOTE_EXPIRED", "Review a fresh quote", 409);
        return { ...preview, ...data };
      },
      checkQuote,
    );
    return PreparedIntentSchema.parse({
      ...this.data(row).publicIntent,
      intentId: row.id,
    });
  }
  private async verifyPerp(
    action: Intent["action"],
    data: RecordData,
    wire: UnsignedTransaction,
    wallet: string,
  ) {
    if (!this.verification)
      throw blocked("Perpetual instruction verification unavailable");
    try {
      await this.verification.validate(
        action,
        data.approved,
        wire,
        unsigned(wire, wallet),
      );
    } catch {
      throw blocked(
        "Perpetual instructions do not match verified venue policy",
      );
    }
  }
  private async valid(w: UnsignedTransaction, expiresAt: string) {
    if (
      Date.parse(expiresAt) <= this.now() ||
      (await this.rpc.height()) > w.lastValidBlockHeight
    )
      throw new ApiError("QUOTE_EXPIRED", "Intent validity ended", 409);
    // getFeeForMessage returns null for an unrecognized or expired blockhash.
    await this.rpc.feeForMessage(
      unsigned(w, w.feePayer).serializeMessage().toString("base64"),
    );
    if (Date.parse(expiresAt) <= this.now())
      throw new ApiError("QUOTE_EXPIRED", "Intent validity ended", 409);
  }
  private view(row: RecordRow): TransactionObservation {
    const e = JSON.parse(row.evidence ?? "{}");
    const chain = e.chainConfirmation ?? null;
    const reconciliation =
      e.reconciliation ??
      (row.status === "unknown" ? "unavailable" : "pending");
    return TransactionObservationSchema.parse({
      intentId: row.id,
      signature: row.signature,
      status: row.status,
      chainConfirmation: chain,
      reconciliation,
      errorCode: row.status === "failed" ? "ON_CHAIN_ERROR" : null,
      retrySameBytesAllowed:
        e.retry === true &&
        row.lease <= this.now() &&
        Date.parse(this.data(row).publicIntent.expiresAt) > this.now(),
      canRequestNewSignature:
        row.status === "failed" || row.status === "expired",
      observedAt: new Date(row.updated || this.now()).toISOString(),
      explorerUrl:
        chain && row.signature
          ? "https://explorer.solana.com/tx/" +
            row.signature +
            "?cluster=devnet"
          : null,
      result: row.status === "confirmed" ? (e.result ?? null) : null,
    });
  }
  private async nonExecution(
    data: RecordData,
    sig: string | null,
    height: number,
  ) {
    const p = data.publicIntent;
    if (p.payload.kind !== "devnet" || data.firstSlot === undefined)
      return null;
    const providers = await this.rpc.absentSince(
      sig,
      p.wallet,
      data.firstSlot,
      p.payload.transaction.lastValidBlockHeight,
      p.payload.transaction.blockhash,
    );
    if (!providers) return null;
    if (p.action.startsWith("prediction_")) {
      const market = this.market();
      if (
        market.identity.market.toBase58() !==
        (data as RecordData & Preview).market
      )
        return false;
      const state = await market.position(p.wallet);
      return state.source === "venue" &&
        state.marketId === p.marketId &&
        state.wallet === p.wallet &&
        state.observedSlot >=
          Math.max(data.firstSlot, ...providers.map((v) => (v ? v.slot : 0)))
        ? { providers, state }
        : null;
    }
    return (await this.verification?.nonExecution?.(
      data.approved,
      sig,
      height,
    )) === true
      ? { providers, height, venueVerified: true }
      : null;
  }
  private readonly polling = new Map<string, Promise<TransactionObservation>>();
  observe(row: RecordRow) {
    const current = this.polling.get(row.id);
    if (current) return current;
    const pending = this.poll(row).finally(() => this.polling.delete(row.id));
    this.polling.set(row.id, pending);
    return pending;
  }
  private async poll(row: RecordRow) {
    const data = this.data(row),
      p = data.publicIntent,
      sig = row.signature;
    if (!sig) {
      if (row.status !== "expired" && Date.parse(p.expiresAt) <= this.now()) {
        let proof: unknown = p.payload.kind === "mock" ? { mock: true } : null;
        if (p.payload.kind === "devnet") {
          try {
            const height = await this.rpc.height();
            proof =
              height > p.payload.transaction.lastValidBlockHeight &&
              (await this.nonExecution(data, null, height));
          } catch {
            proof = null;
          }
        }
        this.store.expireUnsigned(row.id, proof);
      }
      return this.view(this.store.get(row.id));
    }
    if (
      !["unknown", "submitted"].includes(row.status) ||
      p.payload.kind !== "devnet"
    )
      return this.view(row);
    const wire = p.payload.transaction;
    try {
      if (p.action.startsWith("prediction_")) {
        await reconcile(row.id, this.store, this.rpc, this.market());
      } else {
        const checked = await receipt(row, this.store, this.rpc, wire);
        if (checked) {
          const result = await this.verification?.effects(
            p.action,
            data.approved,
            sig,
            checked.meta.slot,
          );
          if (
            result &&
            verifiedEffects(p, data.approved, sig, checked.meta.slot, result)
          ) {
            const observation = TransactionObservationSchema.parse({
              ...this.view(this.store.get(row.id)),
              status: "confirmed",
              chainConfirmation: "finalized",
              reconciliation: "verified",
              result,
            });
            this.store.observed(row.id, "confirmed", {
              chainConfirmation: observation.chainConfirmation,
              reconciliation: observation.reconciliation,
              result: observation.result,
            });
          } else
            this.store.observed(row.id, "unknown", {
              chainConfirmation: "finalized",
              reconciliation: "unavailable",
            });
        }
      }
      const current = this.store.get(row.id),
        e = JSON.parse(current.evidence ?? "{}");
      if (
        current.status === "unknown" &&
        !e.chainConfirmation &&
        e.reconciliation !== "mismatch"
      ) {
        const observed = await this.rpc.observeAfterTimeout(sig);
        if (
          observed.length === 2 &&
          observed.every((v) => v.available && v.observation?.value[0] === null)
        ) {
          const height = await this.rpc.height();
          if (height <= wire.lastValidBlockHeight)
            this.store.observed(row.id, "unknown", {
              ...e,
              retry: Date.parse(p.expiresAt) > this.now(),
            });
          else {
            const proof = await this.nonExecution(data, sig, height);
            if (proof)
              this.store.observed(row.id, "expired", {
                chainConfirmation: null,
                reconciliation: "verified",
                height,
                proof,
              });
          }
        }
      }
    } catch {
      // Keep the last chain evidence when account reads or metadata are unavailable.
      const current = this.store.get(row.id);
      if (current.status === "submitted" || current.status === "unknown") {
        const e = JSON.parse(current.evidence ?? "{}");
        this.store.observed(row.id, "unknown", {
          ...e,
          retry: false,
          reconciliation:
            e.reconciliation === "mismatch" ? "mismatch" : "unavailable",
        });
      }
    }
    return this.view(this.store.get(row.id));
  }
  async submit(id: string, bytes: string) {
    const row = this.store.get(id),
      data = this.data(row),
      p = data.publicIntent;
    if (p.payload.kind === "mock")
      throw new ApiError(
        "UNSUPPORTED",
        "Mock intents cannot be submitted",
        409,
      );
    const wire = p.payload.transaction,
      sig = signed(bytes, wire, p.wallet, data.digest!);
    if (p.action.startsWith("perp_"))
      await this.verifyPerp(p.action, data, wire, p.wallet);
    if (row.signature && row.signature !== sig)
      throw new ApiError(
        "INTENT_MISMATCH",
        "Different signature for this intent",
        409,
      );
    if (row.signature) {
      const observation = await this.observe(row);
      if (!observation.retrySameBytesAllowed) return observation;
    } else if (row.status !== "awaiting_signature")
      throw new ApiError("QUOTE_EXPIRED", "Intent closed", 409);
    await this.valid(wire, p.expiresAt);
    if (row.signature) {
      if (!this.store.retryLease(id, sig)) return this.view(this.store.get(id));
    } else {
      const latest = this.store.get(id);
      if (latest.signature === sig) return this.view(latest);
      this.store.reserve(id, sig);
    }
    try {
      if (
        (await this.rpc.sendApprovedBytes(bytes, () => {
          if (Date.parse(p.expiresAt) <= this.now())
            throw new ApiError(
              "QUOTE_EXPIRED",
              "Intent expired during submission checks",
              409,
            );
        })) === sig
      )
        this.store.observed(id, "submitted", {});
    } catch {
      /* The original signature is already durable. */
    }
    this.store.finishAttempt(id);
    let observation = await this.observe(this.store.get(id));
    for (const delay of [100, 250]) {
      if (
        !["unknown", "submitted"].includes(observation.status) ||
        observation.reconciliation === "mismatch"
      )
        break;
      await new Promise((r) => setTimeout(r, delay));
      observation = await this.observe(this.store.get(id));
    }
    return observation;
  }
}
