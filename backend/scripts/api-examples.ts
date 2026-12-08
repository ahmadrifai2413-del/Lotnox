import assert from "node:assert/strict";
import { fixtureQuote } from "../src/prediction/fixtures";
import { endpoints } from "../src/api/openapi";
import { ErrorEnvelopeSchema, successEnvelope } from "../src/api/contracts";
import { randomUUID } from "node:crypto";
type Sender = (
  path: string,
  body?: Record<string, unknown>,
) => Promise<{ status: number; json: unknown }>;
export async function exerciseMock(
  send: Sender,
  runId = randomUUID() as string,
) {
  const examples: Record<string, unknown> = {};
  const call = async (
    name: string,
    path: string,
    body?: Record<string, unknown>,
    expected = 200,
    route = path,
  ) => {
    const response = await send(path, body);
    assert.equal(response.status, expected, name);
    const ep = endpoints[route]!;
    const data = response.json as {
      data: Record<string, unknown>;
      meta: { mode: string };
      error?: { code: string };
    };
    if (ep.raw) ep.data.parse(data);
    else {
      assert.equal(data.meta.mode, "mock");
      (expected === 200 ? successEnvelope(ep.data) : ErrorEnvelopeSchema).parse(
        data,
      );
    }
    examples[name] = {
      method: body ? "POST" : "GET",
      path,
      ...(body ? { body } : {}),
      response,
    };
    return data;
  };
  await call("liveness", "/health");
  await call("readiness", "/ready");
  await call("capabilities", "/v1/capabilities");
  await call("perpMarket", "/v1/perp/market");
  await call("predictionMarkets", "/v1/prediction/markets");
  const hours = { atoms: "300", scale: 0, unit: "GPU_HOUR" },
    price = (atoms: string) => ({ atoms, scale: 6, unit: "USD/GPU_HOUR" });
  const calc = await call("hedge", "/v1/calculator/hedge", {
    gpuHours: hours,
    providerInitial: price("3500000"),
    providerScenario: price("4300000"),
    indexInitial: price("3500000"),
    indexScenario: price("3800000"),
    direction: "long",
    exposureHours: hours,
    feesUsd: null,
    fundingUsd: null,
    prediction: null,
  });
  assert.deepEqual(calc.data.remainingBeforeCosts, {
    atoms: "150000000",
    scale: 6,
    unit: "USD",
  });
  assert.equal(calc.data.remainingAfterCosts, null);
  const { wallet } = fixtureQuote;
  const perp = await call("perpQuote", "/v1/perp/quote", {
    wallet,
    marketId: "h100-perp",
    side: "long",
    size: hours,
    limitPrice: price("3500000"),
  });
  const open = await call("perpOpen", "/v1/perp/open", {
    wallet,
    quoteId: perp.data.quoteId,
    clientRequestId: "open-" + runId,
  });
  assert.deepEqual(open.data.payload, {
    kind: "mock",
    scenarioId: "perp_open",
  });
  const prediction = await call("predictionQuote", "/v1/prediction/quote", {
    wallet,
    marketId: "h100-yes-no",
    outcome: "YES",
    spend: fixtureQuote.spend,
    slippageBps: 100,
  });
  const buy = await call("predictionBuy", "/v1/prediction/buy", {
    wallet,
    quoteId: prediction.data.quoteId,
    clientRequestId: "buy-" + runId,
  });
  await call(
    "awaitingSignature",
    "/v1/transaction-intents/" + buy.data.intentId,
    undefined,
    200,
    "/v1/transaction-intents/:intentId",
  );
  const rejected = await call(
    "mockSubmit",
    "/v1/transactions/submit",
    { intentId: buy.data.intentId, signedTransactionBase64: "YQ==" },
    409,
  );
  assert.equal(rejected.error?.code, "UNSUPPORTED");
  await call(
    "quoteExpired",
    "/v1/perp/open",
    {
      wallet,
      quoteId: "unavailable-example",
      clientRequestId: "expired-" + runId,
    },
    409,
  );
  await call(
    "rpcDenied",
    "/v1/rpc",
    { jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [] },
    409,
  );
  return examples;
}
