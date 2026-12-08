import { expect, it, vi, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp, type Dependencies } from "../src/app";
import { config } from "../src/config/env";
import { PredictionStore } from "../src/transaction/prediction-store";
import { fixtureClock, mockPerp, oracle } from "../src/perp/mock";
import { fixtureQuote, fixtureKey } from "../src/prediction/fixtures";
import { endpoints } from "../src/api/openapi";
import { successEnvelope, ErrorEnvelopeSchema } from "../src/api/contracts";
import { GENESIS, type Transport } from "../src/rpc/client";
import { loadPerpAdapter } from "../src/perp/load";
const wallet = fixtureQuote.wallet,
  marketId = "h100-perp",
  base = Date.parse(fixtureClock);
const request = {
  wallet,
  marketId,
  side: "long",
  size: { atoms: "300", scale: 0, unit: "GPU_HOUR" },
  limitPrice: { atoms: "3600000", scale: 6, unit: "USD/GPU_HOUR" },
};
const buy = {
  marketId: "h100-yes-no",
  wallet,
  outcome: "NO",
  slippageBps: 100,
  spend: fixtureQuote.spend,
};
const cleanup: (() => Promise<void> | void)[] = [];

it("isolates an invalid prediction specification from health and the calculator", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lotnox-audit-spec-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "spec.json"),
    '{"invalid":"private filesystem fixture"}',
  );
  const { app } = start({
    config: config({ MODE: "devnet", PREDICTION_RUN_DIR: dir }),
  });
  const market = await app.inject("/v1/prediction/markets");
  expect(market.statusCode).toBe(503);
  expect(market.json().error).toMatchObject({ code: "INTEGRATION_BLOCKED" });
  expect(market.body).not.toContain("private filesystem fixture");
  expect((await app.inject("/ready")).json().data).toMatchObject({
    prediction: { availability: "blocked" },
    calculator: { availability: "ready" },
  });
  expect((await app.inject("/health")).json().data.status).toBe("ok");
});

it("keeps the registry readable while venue is blocked, and maps adapter errors without leaking details", async () => {
  let unavailable = false;
  let status = "paused";
  let stale = false;
  const { app, post } = start({
    config: config({ MODE: "devnet" }),
    perp: {
      ...mockPerp,
      getMarket: async (id) => ({
        ...(await mockPerp.getMarket(id)),
        source: "venue",
        availability: "blocked",
        reason: "Venue unavailable",
      }),
      getRegistry: async () => {
        if (unavailable)
          throw Object.assign(Error("private upstream URL"), {
            code: "RPC_UNAVAILABLE",
          });
        return {
          programId: wallet,
          marketPda: wallet,
          oraclePda: wallet,
          status,
          referencePrice: { ...oracle, source: "admin_test", stale },
          venuePriceLinked: false,
          evidenceSignatures: [],
        };
      },
    },
  });
  expect((await app.inject("/ready")).json().data).toMatchObject({
    customRegistry: "degraded",
    perp: { availability: "blocked" },
  });
  status = "active";
  expect((await app.inject("/ready")).json().data.customRegistry).toBe("ready");
  stale = true;
  expect((await app.inject("/ready")).json().data.customRegistry).toBe(
    "degraded",
  );
  const deposit = await post("/v1/perp/deposit", {
    wallet,
    marketId,
    amount: buy.spend,
    clientRequestId: "a3-deposit",
  });
  expect(deposit.json().error.code).toBe("UNSUPPORTED");
  unavailable = true;
  const response = await app.inject("/v1/perp/registry");
  expect(response.statusCode).toBe(503);
  expect(response.json().error).toEqual({
    code: "RPC_UNAVAILABLE",
    message: "Perp Devnet RPC unavailable",
    retryable: true,
  });
  expect((await app.inject("/ready")).json().data.customRegistry).toBe(
    "blocked",
  );
});

it("skips loading the configured Devnet adapter module in mock mode", async () => {
  const path = join(tmpdir(), "missing-perp-module.mjs");
  expect(
    await loadPerpAdapter(config({ MODE: "mock", PERP_ADAPTER_ENTRY: path })),
  ).toBeUndefined();
  await expect(
    loadPerpAdapter(config({ MODE: "devnet", PERP_ADAPTER_ENTRY: path })),
  ).rejects.toThrow();
});
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
});
function start(deps: Dependencies = {}, path = ":memory:") {
  const store = new PredictionStore(path, deps.clock ?? (() => base)),
    app = createApp({ config: config({}), intentStore: store, ...deps });
  cleanup.push(
    () => store.close(),
    () => app.close(),
  );
  const post = (url: string, payload: Record<string, unknown>) =>
    app.inject({ method: "POST", url, payload });
  return { app, post, store };
}
it("serves the frozen endpoint inventory and validates the mock read models and settlement wallet", async () => {
  const { app, post } = start();
  const spec = (await app.inject("/openapi.json")).json();
  const expected = {
    get: [
      "/health",
      "/ready",
      "/openapi.json",
      "/v1/capabilities",
      "/v1/perp/market",
      "/v1/perp/oracle",
      "/v1/perp/registry",
      "/v1/perp/collateral/{wallet}",
      "/v1/perp/positions/{wallet}",
      "/v1/perp/settlements/{signature}",
      "/v1/prediction/markets",
      "/v1/prediction/markets/{marketId}",
      "/v1/prediction/positions/{wallet}",
      "/v1/transactions/{signature}",
      "/v1/transaction-intents/{intentId}",
    ],
    post: [
      "/v1/rpc",
      "/v1/perp/quote",
      "/v1/perp/open",
      "/v1/perp/close",
      "/v1/perp/deposit",
      "/v1/perp/withdraw",
      "/v1/prediction/quote",
      "/v1/prediction/buy",
      "/v1/prediction/claim",
      "/v1/calculator/hedge",
      "/v1/transactions/submit",
    ],
  };
  for (const [method, paths] of Object.entries(expected))
    expect(
      Object.keys(spec.paths)
        .filter((path) => spec.paths[path][method])
        .sort(),
    ).toEqual(paths.sort());
  expect(
    spec.paths["/v1/perp/settlements/{signature}"].get.parameters,
  ).toContainEqual(
    expect.objectContaining({ in: "query", name: "wallet", required: true }),
  );
  for (const [route, endpoint] of Object.entries(endpoints)) {
    if (endpoint.body || endpoint.raw || route.startsWith("/v1/transaction"))
      continue;
    const url = route
      .replace(":marketId", "h100-yes-no")
      .replace(":wallet", wallet)
      .replace(":signature", "1".repeat(64) + "?wallet=" + wallet);
    const reply = await app.inject(url);
    expect(reply.statusCode, url).toBe(200);
    successEnvelope(endpoint.data).parse(reply.json());
  }
  expect(
    (await app.inject("/v1/perp/settlements/" + "1".repeat(64))).statusCode,
  ).toBe(400);
  expect((await app.inject("/v1/prediction/markets/other")).statusCode).toBe(
    404,
  );
  const close = await post("/v1/perp/close", {
    wallet,
    marketId,
    size: request.size,
    limitPrice: request.limitPrice,
    clientRequestId: "close",
  });
  expect(close.json().data.payload).toEqual({
    kind: "mock",
    scenarioId: "perp_close",
  });
  for (const verb of ["withdraw", "deposit"])
    expect(
      (
        await post("/v1/perp/" + verb, {
          wallet,
          marketId,
          amount: buy.spend,
          clientRequestId: verb,
        })
      ).json().error.code,
    ).toBe("UNSUPPORTED");
  expect(
    (
      await post("/v1/prediction/claim", {
        wallet,
        marketId: buy.marketId,
        clientRequestId: "claim",
      })
    ).json().error.code,
  ).toBe("NOT_RESOLVED");
  expect((await app.inject("/docs")).body).toContain("swagger-ui-bundle");
  expect((await app.inject("/docs/swagger-ui.css")).statusCode).toBe(200);
});
it("binds prediction quote terms, deduplicates concurrent requests and restores the intent after restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lotnox-b3-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "test.sqlite"),
    first = start({}, path);
  const q = (await first.post("/v1/prediction/quote", buy)).json().data;
  expect(q).toMatchObject({
    outcome: "NO",
    estimatedOut: { atoms: "12000000", symbol: "NO" },
    minOut: { atoms: "11880000" },
    feeIncluded: true,
    totalDebit: buy.spend,
  });
  const b = { wallet, quoteId: q.quoteId, clientRequestId: "retry" };
  const mismatch = await first.post("/v1/prediction/buy", {
    ...b,
    wallet: fixtureKey("other"),
  });
  expect(mismatch.json().error.code).toBe("INTENT_MISMATCH");
  const responses = await Promise.all([
    first.post("/v1/prediction/buy", b),
    first.post("/v1/prediction/buy", b),
  ]);
  const intent = responses[0].json().data;
  expect(intent).toEqual(responses[1].json().data);
  expect(intent.payload).toEqual({
    kind: "mock",
    scenarioId: "prediction_buy_NO",
  });
  await cleanup.pop()!();
  await cleanup.pop()!();
  const second = start({}, path);
  expect((await second.post("/v1/prediction/buy", b)).json().data).toEqual(
    intent,
  );
  expect(
    (
      await second.post("/v1/prediction/buy", {
        ...b,
        clientRequestId: "second",
      })
    ).json().error.code,
  ).toBe("IDEMPOTENCY_CONFLICT");
  expect(
    (
      await second.post("/v1/prediction/buy", { ...b, quoteId: "different" })
    ).json().error.code,
  ).toBe("IDEMPOTENCY_CONFLICT");
  const obs = (
    await second.app.inject("/v1/transaction-intents/" + intent.intentId)
  ).json().data;
  expect(obs).toMatchObject({
    signature: null,
    status: "awaiting_signature",
    canRequestNewSignature: false,
    explorerUrl: null,
  });
  expect(obs).not.toHaveProperty("request");
  expect(
    (
      await second.post("/v1/transactions/submit", {
        intentId: intent.intentId,
        signedTransactionBase64: "YQ==",
      })
    ).json().error.code,
  ).toBe("UNSUPPORTED");
  expect(
    (await second.app.inject("/v1/transactions/" + "1".repeat(64))).json().error
      .code,
  ).toBe("NOT_FOUND");
});
it("requires fresh terms, rechecks oracle age, and rejects client financial overrides", async () => {
  let time = base,
    feeChanged = false,
    stale = false;
  const { post } = start({
    clock: () => time,
    perp: {
      ...mockPerp,
      getOraclePrice: async () => ({ ...oracle, stale }),
      quote: async (r) => ({
        ...(await mockPerp.quote(r)),
        fee: feeChanged ? fixtureQuote.fee : null,
      }),
    },
  });
  const q = (await post("/v1/perp/quote", request)).json().data;
  const b = { wallet, quoteId: q.quoteId, clientRequestId: "open" };
  expect(
    (
      await post("/v1/perp/open", { ...b, limitPrice: request.limitPrice })
    ).json().error.code,
  ).toBe("INVALID_INPUT");
  feeChanged = true;
  expect((await post("/v1/perp/open", b)).json().error.code).toBe(
    "SLIPPAGE_EXCEEDED",
  );
  feeChanged = false;
  expect((await post("/v1/perp/open", b)).json().error.code).toBe(
    "QUOTE_EXPIRED",
  );
  b.quoteId = (await post("/v1/perp/quote", request)).json().data.quoteId;
  stale = true;
  expect((await post("/v1/perp/open", b)).json().error.code).toBe(
    "STALE_ORACLE",
  );
  stale = false;
  time += 60000;
  expect((await post("/v1/perp/open", b)).json().error.code).toBe(
    "QUOTE_EXPIRED",
  );
  time++;
  expect((await post("/v1/perp/quote", request)).json().error.code).toBe(
    "STALE_ORACLE",
  );
  expect(
    (await post("/v1/prediction/quote", { ...buy, marketId: "other" })).json()
      .error.code,
  ).toBe("NOT_FOUND");
  expect(
    (await post("/v1/perp/quote", { ...request, side: "short" })).json().error
      .code,
  ).toBe("UNSUPPORTED");
});
it("isolates Devnet public reads, administrative records, JSON-RPC parameters and errors", async () => {
  const transport = vi.fn<Transport>(
    async (_, m) =>
      ({
        getSlot: 123,
        getHealth: "ok",
        getGenesisHash: GENESIS,
        getBlockTime: Math.floor(Date.now() / 1000),
      })[m as "getSlot"],
  );
  const dir = mkdtempSync(join(tmpdir(), "lotnox-public-api-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const { app, post, store } = start({
    config: config({
      MODE: "devnet",
      ORBITFLARE_URL: "https://devnet.rpc.orbitflare.com",
      PREDICTION_RUN_DIR: dir,
    }),
    transport,
  });
  const row = await store.prepare("operator", "resolve", {}, async () => ({
    operation: "resolve",
    privateDetail: "hidden",
  }));
  expect(
    (await app.inject("/v1/transaction-intents/" + row.id)).statusCode,
  ).toBe(404);
  for (const url of [
    "/v1/perp/registry",
    "/v1/perp/collateral/" + wallet,
    "/v1/prediction/markets",
  ]) {
    const r = await app.inject(url);
    expect(ErrorEnvelopeSchema.parse(r.json()).error.code).toBe(
      "INTEGRATION_BLOCKED",
    );
  }
  expect((await app.inject("/ready")).json().data.rpc).toBe("ready");
  expect(
    transport.mock.calls.every(
      ([url]) => url === "https://devnet.rpc.orbitflare.com",
    ),
  ).toBe(true);
  const rpc = { jsonrpc: "2.0", id: 7, method: "getSlot", params: [] };
  expect((await post("/v1/rpc", rpc)).json()).toEqual({
    jsonrpc: "2.0",
    id: 7,
    result: 123,
  });
  const count = transport.mock.calls.length;
  for (const [payload, code] of [
    [{ ...rpc, upstream: "https://invalid.example" }, -32600],
    [{ ...rpc, method: "sendTransaction" }, -32601],
    [{ ...rpc, params: [{ commitment: "processed" }] }, -32602],
  ] as const) {
    expect((await post("/v1/rpc", payload)).json().error.code).toBe(code);
  }
  expect(transport.mock.calls.length).toBe(count);
  expect(
    (
      await app.inject({
        url: "/health",
        headers: { origin: "https://unrelated.example" },
      })
    ).statusCode,
  ).toBe(403);
  const huge = await post("/v1/transactions/submit", {
    intentId: "a",
    signedTransactionBase64: "A".repeat(33000),
  });
  expect(huge.statusCode).toBe(413);
  const replies = [];
  for (let i = 0; i < 16; i++) replies.push(await post("/v1/rpc", rpc));
  expect(replies.at(-1)!.statusCode).toBe(429);
  expect(replies.at(-1)!.json()).toMatchObject({
    jsonrpc: "2.0",
    error: { code: -32000 },
  });
});

it("migrates an existing B2 journal and prevents a public request from replacing its uncertain transaction", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "lotnox-migration-"));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "old.sqlite"),
    db = new DatabaseSync(path);
  db.exec(
    "CREATE TABLE intents(id TEXT PRIMARY KEY,binding TEXT NOT NULL,request TEXT NOT NULL UNIQUE,resource TEXT NOT NULL,payload TEXT NOT NULL,signature TEXT UNIQUE,status TEXT NOT NULL,evidence TEXT)",
  );
  db.prepare("INSERT INTO intents VALUES(?,?,?,?,?,?,?,?)").run(
    "prior",
    "binding",
    "old-request",
    "old-resource",
    JSON.stringify({ signer: wallet, market: marketId, operation: "buy" }),
    "old-test-signature",
    "unknown",
    null,
  );
  db.close();
  const { store } = start({}, path);
  expect(store.get("prior")).toMatchObject({
    status: "unknown",
    subject: wallet + "/" + marketId,
  });
  await expect(
    store.prepare("public-resource", "other", {}, async () => ({
      publicIntent: { wallet, marketId },
    })),
  ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  expect(
    store.db.prepare("PRAGMA integrity_check").get()?.integrity_check,
  ).toBe("ok");
});
