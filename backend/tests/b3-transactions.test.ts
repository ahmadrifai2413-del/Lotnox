import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { it, expect, vi, afterEach } from "vitest";
import { Keypair, Transaction, ComputeBudgetProgram } from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { bn } from "@pm-amm/sdk";
import { createApp } from "../src/app";
import { config } from "../src/config/env";
import { Rpc, GENESIS, type Transport } from "../src/rpc/client";
import { MarketLifecycle, collateral } from "../src/prediction/lifecycle";
import { freeze } from "../src/prediction/specification";
import { PredictionStore } from "../src/transaction/prediction-store";
import { manifest } from "../src/prediction/manifest";
import { fixtureMarket, fixtureQuote } from "../src/prediction/fixtures";
import { market as mockMarket, oracle } from "../src/perp/mock";
import { mockPerp } from "../src/perp/mock";
import type {
  PredictionPosition,
  UnsignedTransaction,
} from "../src/api/contracts";
import { unsigned } from "../src/transaction/message";

it("releases retry eligibility only while the last durable observation permits a resend", async () => {
  let time = 0;
  const store = new PredictionStore(":memory:", () => time);
  try {
    const intent = await store.prepare(
      "wallet-market",
      "id",
      {},
      async () => ({}),
    );
    store.reserve(intent.id, "test-signature");
    store.finishAttempt(intent.id);
    time = 1000;
    store.observed(intent.id, "unknown", { retry: true });
    store.observed(intent.id, "submitted", { chainConfirmation: "processed" });
    expect(store.retryLease(intent.id, "test-signature")).toBe(false);
    expect(store.get(intent.id).lease).toBe(1000);
  } finally {
    store.close();
  }
});
it("discards retry proof from an older journal snapshot", async () => {
  const store = new PredictionStore(":memory:", () => 1000);
  try {
    const row = await store.prepare(
      "wallet-market",
      "retry",
      {},
      async () => ({}),
    );
    store.reserve(row.id, "test-signature");
    const original = store.get(row.id);
    store.observed(row.id, "unknown", { reconciliation: "mismatch" });
    store.allowRetry(original);
    expect(store.get(row.id).evidence).toBe('{"reconciliation":"mismatch"}');
    expect(store.retryLease(row.id, "test-signature")).toBe(false);
  } finally {
    store.close();
  }
});

const trader = Keypair.generate(),
  resolver = Keypair.generate(),
  wallet = trader.publicKey.toBase58(),
  blockhash = Keypair.generate().publicKey.toBase58();
const primary = "https://devnet.rpc.orbitflare.com",
  secondary = "https://devnet.helius-rpc.com";
const clean: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (clean.length) await clean.pop()!();
});
function setup(path = ":memory:", time = Date.now()) {
  const now = () => time;
  const state = {
    height: 10,
    historyComplete: true,
    visible: false,
    primaryReceiptMissing: false,
    unavailable: false,
    disagree: false,
    failed: false,
    timeout: false,
    resolved: false,
    liquid: true,
    overspend: false,
    corrupt: "",
    effects: true,
    raw: "",
    calls: [] as string[],
  };
  const store = new PredictionStore(path, now);
  const sig = () =>
    utils.bytes.bs58.encode(
      Transaction.from(Buffer.from(state.raw, "base64")).signature!,
    );
  const bal = (mint: string, amount: string, index: number) => ({
    owner: wallet,
    mint,
    accountIndex: state.raw
      ? Transaction.from(Buffer.from(state.raw, "base64"))
          .compileMessage()
          .accountKeys.findIndex((k) =>
            k.equals(
              getAssociatedTokenAddressSync(
                new PublicKey(mint),
                trader.publicKey,
              ),
            ),
          )
      : index,
    uiTokenAmount: { amount, decimals: 6 },
  });
  const transport: Transport = async (url, method, params) => {
    switch (method) {
      case "getGenesisHash":
        return GENESIS;
      case "getHealth":
        return "ok";
      case "getSlot":
        return 10;
      case "getBlockTime":
        return Math.floor(Date.now() / 1000);
      case "getBlockHeight":
        return state.height;
      case "isBlockhashValid":
        return { context: { slot: 10 }, value: state.height <= 50 };
      case "getFirstAvailableBlock":
        return state.historyComplete ? 0 : 11;
      case "getSignaturesForAddress":
        return [];
      case "getLatestBlockhash":
        return {
          context: { slot: 10 },
          value: { blockhash, lastValidBlockHeight: 50 },
        };
      case "getFeeForMessage":
        return { context: { slot: 10 }, value: 5000 };
      case "getBalance":
        return { context: { slot: 10 }, value: 1000000 };
      case "simulateTransaction":
        return {
          context: { slot: 10 },
          value: { err: null, innerInstructions: [] },
        };
      case "sendTransaction": {
        state.raw = String(params[0]);
        state.calls.push(state.raw);
        expect(store.bySignature(sig()).status).toBe("unknown");
        if (state.timeout) throw Error("unavailable");
        return sig();
      }
      case "getSignatureStatuses":
        return {
          context: { slot: 10 },
          value: [
            state.visible
              ? {
                  slot: 10,
                  confirmationStatus: "finalized",
                  err:
                    state.failed || (state.disagree && url === secondary)
                      ? { InstructionError: [0, "failed"] }
                      : null,
                }
              : null,
          ],
        };
      case "getTransaction": {
        if (state.primaryReceiptMissing && url === primary) return null;
        const backwards = state.resolved;
        const before = [
          bal(manifest.collateralMint, "10000000", 1),
          bal(engine.yes.toBase58(), "0", 2),
        ];
        const after = [
          bal(manifest.collateralMint, "0", 1),
          bal(engine.yes.toBase58(), "12000000", 2),
        ];
        if (backwards) {
          before[0]!.uiTokenAmount.amount = "12000000";
        }
        return {
          slot: 10,
          transaction: [state.raw, "base64"],
          meta: {
            err: state.failed ? { InstructionError: [0, "failed"] } : null,
            fee: 5000,
            preTokenBalances: state.failed
              ? undefined
              : (backwards ? after : before).filter((b) => b.accountIndex >= 0),
            postTokenBalances: state.failed
              ? undefined
              : (backwards ? before : after).filter((b) => b.accountIndex >= 0),
          },
        };
      }
      default:
        throw Error("Unexpected RPC method");
    }
  };
  const rpc = new Rpc(
    [
      { name: "OrbitFlare", url: primary },
      { name: "Helius", url: secondary },
    ],
    transport,
  );
  const engine = new MarketLifecycle(
    rpc,
    freeze(Math.floor(time / 1000), resolver.publicKey.toBase58()),
  );
  vi.spyOn(engine, "verifyDeployment").mockResolvedValue(
    {} as Awaited<ReturnType<typeof engine.verifyDeployment>>,
  );
  vi.spyOn(engine, "collateralAndOutcomes").mockResolvedValue({
    yesMint: engine.yes.toBase58(),
    noMint: engine.no.toBase58(),
    vaultAtoms: "50000000",
    decimals: 6,
  });
  vi.spyOn(engine, "pool").mockImplementation(
    async () =>
      ({
        slot: 10,
        state: {
          totalLpShares: bn(state.liquid ? 50 : 0),
          resolved: state.resolved,
          winningSide: state.resolved ? 1 : 0,
        },
      }) as Awaited<ReturnType<typeof engine.pool>>,
  );
  vi.spyOn(engine, "inspect").mockImplementation(async () => ({
    ...fixtureMarket,
    source: "venue",
    dataKind: "synthetic",
    address: engine.identity.market.toBase58(),
    collateralMint: manifest.collateralMint,
    state: state.resolved ? "resolved" : "open",
    outcome: state.resolved ? "YES" : null,
  }));
  vi.spyOn(engine, "token").mockResolvedValue({ atoms: 20000000n, slot: 10 });
  vi.spyOn(engine, "position").mockImplementation(async () => {
    if (state.unavailable) throw Error("Post-state unavailable");
    return {
      marketId: manifest.marketId,
      wallet,
      yesBalance: {
        ...collateral(state.resolved && state.visible ? 0n : 12000000n),
        mint: engine.yes.toBase58(),
        symbol: "YES",
      },
      noBalance: {
        ...collateral(0n),
        mint: engine.no.toBase58(),
        symbol: "NO",
      },
      outcome: state.resolved ? "YES" : null,
      claimable: state.resolved
        ? collateral(state.visible ? 0n : 12000000n)
        : null,
      observedSlot: 10,
      source: "venue",
    } satisfies PredictionPosition;
  });
  vi.spyOn(engine, "quote").mockImplementation(async (q) => ({
    ...fixtureQuote,
    ...q,
    totalDebit: state.overspend ? collateral(11000000n) : q.spend,
    fee: collateral(200000n),
    estimatedOut: { ...fixtureQuote.estimatedOut, mint: engine.yes.toBase58() },
    minOut: { ...fixtureQuote.minOut, mint: engine.yes.toBase58() },
    source: "venue",
    expiresAt: new Date(time + 30000).toISOString(),
  }));
  function wire(): UnsignedTransaction {
    const payer =
      state.corrupt === "payer" ? resolver.publicKey : trader.publicKey;
    const tx = new Transaction({
      feePayer: payer,
      recentBlockhash: blockhash,
    }).add(ComputeBudgetProgram.setComputeUnitLimit({ units: 100000 }));
    if (state.corrupt === "account" || state.corrupt === "signer")
      tx.instructions[0]!.keys.push({
        pubkey: resolver.publicKey,
        isSigner: state.corrupt === "signer",
        isWritable: false,
      });
    if (state.corrupt === "program")
      tx.instructions[0]!.programId = resolver.publicKey;
    return {
      format: state.corrupt === "v0" ? "v0" : "legacy",
      network: "devnet",
      transactionBase64: tx
        .serialize({ requireAllSignatures: false })
        .toString("base64"),
      blockhash,
      lastValidBlockHeight: 50,
      feePayer: wallet,
      requiredSigners: [wallet],
    };
  }
  const size = { atoms: "10", scale: 0, unit: "GPU_HOUR" },
    partial = {
      requestedSize: size,
      filledSize: { ...size, atoms: "4" },
      remainingSize: { ...size, atoms: "6" },
    };
  const app = createApp({
    config: config({
      MODE: "devnet",
      ORBITFLARE_URL: primary,
      HELIUS_URL: secondary,
    }),
    clock: now,
    intentStore: store,
    transport,
    prediction: engine,
    perp: {
      ...mockPerp,
      getMarket: async () => ({
        ...mockMarket,
        source: "venue",
        programId: ComputeBudgetProgram.programId.toBase58(),
      }),
      getOraclePrice: async () => ({
        ...oracle,
        source: "admin_test",
        observedAt: new Date(time).toISOString(),
      }),
      quote: async (q) => ({
        ...(await mockPerp.quote(q)),
        source: "venue",
        expiresAt: new Date(time + 30000).toISOString(),
      }),
      open: async () => wire(),
      close: async () => wire(),
      readPosition: async () => ({
        wallet,
        marketId: "h100-perp",
        side: "long",
        size,
        entryPrice: oracle.price,
        margin: null,
        funding: null,
        fee: null,
        unrealizedPnl: null,
        realizedPnl: null,
        source: "venue",
        observedSlot: 10,
      }),
    },
    perpVerification: {
      capabilities: { long: true, safeClose: true },
      validate: async (_action, _terms, _wire, tx) => {
        const ix = tx.instructions[0];
        if (
          tx.instructions.length !== 1 ||
          !ix?.programId.equals(ComputeBudgetProgram.programId) ||
          ix.keys.length ||
          !ix.data.equals(
            ComputeBudgetProgram.setComputeUnitLimit({ units: 100000 }).data,
          )
        )
          throw Error("Unexpected instruction");
      },
      effects: async (_action, _approved, signature, slot) =>
        state.effects
          ? {
              ...partial,
              settlement: {
                wallet,
                marketId: "h100-perp",
                signature,
                observedSlot: slot,
                reconciled: true,
                closedSize: partial.filledSize,
                remainingSize: partial.remainingSize,
                entryPrice: oracle.price,
                exitPrice: oracle.price,
                fee: null,
                funding: null,
                realizedPnl: null,
                warnings: [],
              },
            }
          : null,
      nonExecution: async () => state.effects,
    },
  });
  clean.push(
    () => store.close(),
    () => app.close(),
  );
  const post = (url: string, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url, payload });
  async function prepare(kind: "perp" | "prediction" = "prediction") {
    const q =
      kind === "perp"
        ? {
            wallet,
            marketId: "h100-perp",
            side: "long",
            size,
            limitPrice: oracle.price,
          }
        : {
            wallet,
            marketId: manifest.marketId,
            outcome: "YES",
            spend: collateral(10000000n),
            slippageBps: 100,
          };
    const priced = await post("/v1/" + kind + "/quote", q);
    expect(priced.statusCode, priced.body).toBe(200);
    return post("/v1/" + kind + (kind === "perp" ? "/open" : "/buy"), {
      wallet,
      clientRequestId: "test",
      quoteId: priced.json().data.quoteId,
    });
  }
  function sign(w: UnsignedTransaction) {
    const tx = unsigned(w, wallet);
    tx.sign(trader);
    return tx.serialize().toString("base64");
  }
  const submit = (intentId: string, signedTransactionBase64: string) =>
    post("/v1/transactions/submit", { intentId, signedTransactionBase64 });
  return {
    state,
    app,
    engine,
    prepare,
    sign,
    submit,
    post,
    store,
    sig,
    advance: (ms: number) => {
      time += ms;
    },
  };
}
it("submits a wallet-signed buy once and confirms only transaction-attributed effects", async () => {
  const h = setup(),
    prepared = await h.prepare();
  expect(prepared.statusCode, prepared.body).toBe(200);
  const p = prepared.json().data,
    bytes = h.sign(p.payload.transaction);
  h.state.visible = true;
  const pair = await Promise.all([
    h.submit(p.intentId, bytes),
    h.submit(p.intentId, bytes),
  ]);
  expect(h.state.calls).toEqual([bytes]);
  expect(pair.every((r) => r.statusCode === 200)).toBe(true);
  const status = (await h.app.inject("/v1/transactions/" + h.sig())).json()
    .data;
  expect(status).toMatchObject({
    status: "confirmed",
    chainConfirmation: "finalized",
    reconciliation: "verified",
    result: {
      balanceDelta: { atoms: "-10000000" },
      predictionPosition: { wallet },
    },
  });
  expect(h.store.get(p.intentId).payload).not.toContain(bytes);
});
it("reconciles from the secondary if the healthy primary has no receipt", async () => {
  const h = setup();
  const p = (await h.prepare()).json().data;
  h.state.visible = true;
  h.state.primaryReceiptMissing = true;
  const response = await h.submit(p.intentId, h.sign(p.payload.transaction));
  expect(response.json().data).toMatchObject({
    status: "confirmed",
    reconciliation: "verified",
  });
});

it("fails closed on a SQLite reservation write failure and safely accepts the same bytes after recovery", async () => {
  const h = setup();
  const p = (await h.prepare()).json().data;
  const bytes = h.sign(p.payload.transaction);
  h.store.db.exec(
    "CREATE TRIGGER test_write_failure BEFORE UPDATE OF signature ON intents BEGIN SELECT RAISE(ABORT, 'private storage failure'); END",
  );
  const failed = await h.submit(p.intentId, bytes);
  expect(failed.statusCode).toBe(500);
  expect(failed.json().error.message).toBe("Request failed");
  expect(h.state.calls).toHaveLength(0);
  expect(h.store.get(p.intentId).signature).toBeNull();
  h.store.db.exec("DROP TRIGGER test_write_failure");
  h.state.visible = true;
  expect((await h.submit(p.intentId, bytes)).json().data.status).toBe(
    "confirmed",
  );
  expect(h.state.calls).toEqual([bytes]);
});

it("retains contradictory confirmations and unavailable post-state until reconciliation succeeds", async () => {
  const h = setup(),
    p = (await h.prepare()).json().data,
    bytes = h.sign(p.payload.transaction);
  h.state.visible = true;
  h.state.disagree = true;
  expect((await h.submit(p.intentId, bytes)).json().data).toMatchObject({
    status: "unknown",
    reconciliation: "mismatch",
    canRequestNewSignature: false,
  });
  h.state.disagree = false;
  h.state.unavailable = true;
  expect(
    (await h.app.inject("/v1/transaction-intents/" + p.intentId)).json().data,
  ).toMatchObject({
    status: "unknown",
    chainConfirmation: "finalized",
    reconciliation: "unavailable",
  });
  h.state.unavailable = false;
  expect(
    (await h.app.inject("/v1/transaction-intents/" + p.intentId)).json().data
      .status,
  ).toBe("confirmed");
});
it("checks the original signature after timeout, retries identical bytes, and requires positive expiry evidence", async () => {
  const h = setup(),
    p = (await h.prepare()).json().data,
    bytes = h.sign(p.payload.transaction);
  h.state.timeout = true;
  expect((await h.submit(p.intentId, bytes)).json().data).toMatchObject({
    status: "unknown",
    canRequestNewSignature: false,
  });
  h.advance(1100);
  expect((await h.submit(p.intentId, bytes)).statusCode).toBe(200);
  expect(h.state.calls).toEqual([bytes, bytes]);
  h.state.height = 51;
  h.state.historyComplete = false;
  const path = "/v1/transaction-intents/" + p.intentId;
  expect((await h.app.inject(path)).json().data).toMatchObject({
    status: "unknown",
    retrySameBytesAllowed: false,
    canRequestNewSignature: false,
  });
  h.state.historyComplete = true;
  h.state.unavailable = true;
  expect((await h.app.inject(path)).json().data.status).toBe("unknown");
  h.state.unavailable = false;
  expect((await h.app.inject(path)).json().data).toMatchObject({
    status: "expired",
    canRequestNewSignature: true,
  });
});
it("checks signed bytes, signature, payer and validity before reserving or contacting the sender", async () => {
  const h = setup(),
    p = (await h.prepare()).json().data,
    w = p.payload.transaction as UnsignedTransaction;
  for (const mutate of [
    (tx: Transaction) => {
      tx.instructions[0] = ComputeBudgetProgram.setComputeUnitLimit({
        units: 1,
      });
    },
    (tx: Transaction) => {
      tx.feePayer = resolver.publicKey;
    },
  ]) {
    const tx = unsigned(w, wallet);
    mutate(tx);
    tx.sign(
      ...(tx.feePayer!.equals(trader.publicKey)
        ? [trader]
        : [resolver, trader]),
    );
    expect(
      (await h.submit(p.intentId, tx.serialize().toString("base64"))).json()
        .error.code,
    ).toBe("INTENT_MISMATCH");
  }
  const bytes = h.sign(w),
    bad = Buffer.from(bytes, "base64");
  bad[1] = bad[1]! ^ 1;
  for (const altered of [bad.toString("base64"), w.transactionBase64])
    expect((await h.submit(p.intentId, altered)).json().error.code).toBe(
      "INTENT_MISMATCH",
    );
  expect((await h.submit("missing", bytes)).statusCode).toBe(404);
  expect((await h.submit(p.intentId, "A".repeat(1648))).statusCode).toBe(400);
  h.state.height = 51;
  expect((await h.submit(p.intentId, bytes)).json().error.code).toBe(
    "QUOTE_EXPIRED",
  );
  expect(h.store.get(p.intentId).signature).toBeNull();
  expect(h.state.calls).toHaveLength(0);
});
it("reconciles a local partial perpetual close from the verification boundary and exposes actual remaining size", async () => {
  const h = setup(),
    r = await h.post("/v1/perp/close", {
      wallet,
      marketId: "h100-perp",
      size: { atoms: "10", scale: 0, unit: "GPU_HOUR" },
      limitPrice: oracle.price,
      clientRequestId: "partial-close",
    });
  expect(r.statusCode, r.body).toBe(200);
  const p = r.json().data;
  h.state.visible = true;
  h.state.effects = false;
  expect(
    (await h.submit(p.intentId, h.sign(p.payload.transaction))).json().data
      .status,
  ).toBe("unknown");
  h.state.effects = true;
  expect(
    (await h.app.inject("/v1/transaction-intents/" + p.intentId)).json().data,
  ).toMatchObject({
    status: "confirmed",
    result: {
      requestedSize: { atoms: "10" },
      filledSize: { atoms: "4" },
      remainingSize: { atoms: "6" },
    },
  });
});
it.each(["payer", "signer", "program", "account", "v0"])(
  "rejects a venue builder with an unapproved %s",
  async (corrupt) => {
    const h = setup();
    h.state.corrupt = corrupt;
    const r = await h.prepare("perp");
    expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(
      h.store.db.prepare("SELECT count(*) AS n FROM intents").get()?.n,
    ).toBe(0);
  },
);
it("keeps an empty pool unavailable and blocks a refreshed debit above the approved budget", async () => {
  const h = setup(),
    payload = {
      wallet,
      marketId: manifest.marketId,
      outcome: "YES",
      spend: collateral(10000000n),
      slippageBps: 100,
    };
  h.state.liquid = false;
  expect((await h.app.inject("/ready")).json().data.prediction.buy).toBe(false);
  expect(
    (await h.post("/v1/prediction/quote", payload)).json().error.code,
  ).toBe("INTEGRATION_BLOCKED");
  h.state.liquid = true;
  const q = (await h.post("/v1/prediction/quote", payload)).json().data;
  h.state.overspend = true;
  expect(
    (
      await h.post("/v1/prediction/buy", {
        wallet,
        quoteId: q.quoteId,
        clientRequestId: "budget",
      })
    ).statusCode,
  ).toBe(503);
});
it("requires a resolved position to prepare claim and reconciles a positive winning debit and payout", async () => {
  const h = setup();
  h.state.resolved = true;
  const r = await h.post("/v1/prediction/claim", {
    wallet,
    marketId: manifest.marketId,
    clientRequestId: "claim",
  });
  expect(r.statusCode, r.body).toBe(200);
  const p = r.json().data;
  h.state.visible = true;
  expect(
    (await h.submit(p.intentId, h.sign(p.payload.transaction))).json().data,
  ).toMatchObject({
    status: "confirmed",
    result: { balanceDelta: { atoms: "12000000" } },
  });
});
it("blocks claims when the observed resolution disagrees with the frozen dataset and no operator receipt exists", async () => {
  const h = setup();
  h.state.resolved = true;
  const resolved = await h.engine.inspect();
  vi.mocked(h.engine.inspect).mockResolvedValue({ ...resolved, outcome: "NO" });
  const market = await h.app.inject("/v1/prediction/markets");
  expect(market.statusCode).toBe(503);
  expect(market.json().error.code).toBe("INTEGRATION_BLOCKED");
  const claim = await h.post("/v1/prediction/claim", {
    wallet,
    marketId: manifest.marketId,
    clientRequestId: "wrong-resolution",
  });
  expect(claim.statusCode).toBe(503);
  expect(h.state.calls).toHaveLength(0);
});

it("records finalized failure and enables a newly reviewed signature", async () => {
  const h = setup(),
    p = (await h.prepare()).json().data;
  h.state.visible = true;
  h.state.failed = true;
  expect(
    (await h.submit(p.intentId, h.sign(p.payload.transaction))).json().data,
  ).toMatchObject({
    status: "failed",
    chainConfirmation: "finalized",
    canRequestNewSignature: true,
  });
});

it("recovers an uncertain signed buy from disk and reconciles the original signature without sending again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lotnox-tx-"));
  clean.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite"),
    time = Date.now(),
    h = setup(path, time);
  const p = (await h.prepare()).json().data,
    bytes = h.sign(p.payload.transaction);
  h.state.timeout = true;
  expect((await h.submit(p.intentId, bytes)).json().data.status).toBe(
    "unknown",
  );
  const signature = h.sig();
  await clean.pop()!();
  await clean.pop()!();
  const resumed = setup(path, time);
  resumed.state.raw = bytes;
  resumed.state.visible = true;
  const observed = (
    await resumed.app.inject("/v1/transactions/" + signature)
  ).json().data;
  expect(observed).toMatchObject({
    intentId: p.intentId,
    signature,
    status: "confirmed",
  });
  expect(resumed.state.calls).toEqual([]);
});
