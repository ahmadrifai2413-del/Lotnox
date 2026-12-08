import { it, expect, vi, afterEach } from "vitest";
import { createApp } from "../src/app";
import { config } from "../src/config/env";
import {
  CapabilitiesSchema,
  ErrorEnvelopeSchema,
  successEnvelope,
} from "../src/api/contracts";
const apps: ReturnType<typeof createApp>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});
it("rejects mock observations injected into Devnet", async () => {
  const { mockPerp } = await import("../src/perp/mock.js");
  const app = createApp({ config: config({ MODE: "devnet" }), perp: mockPerp });
  apps.push(app);
  for (const path of ["/v1/perp/market", "/v1/perp/oracle"]) {
    const res = await app.inject(path);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("INTEGRATION_BLOCKED");
  }
});
it("labels mock responses, uses unique request IDs and makes zero RPC calls", async () => {
  const transport = vi.fn();
  const app = createApp({
    config: config({
      MODE: "mock",
      ORBITFLARE_URL: "https://devnet.rpc.orbitflare.com",
    }),
    transport,
  });
  apps.push(app);
  const health = await app.inject("/health"),
    ready = await app.inject("/ready");
  expect(health.json()).toMatchObject({
    data: { status: "ok" },
    meta: { mode: "mock", network: "devnet" },
  });
  const data = successEnvelope(CapabilitiesSchema).parse(ready.json());
  expect(data.meta.requestId).not.toBe(health.json().meta.requestId);
  expect(data.data.calculator.availability).toBe("ready");
  expect(transport).not.toHaveBeenCalled();
});
it("devnet returns explicit errors and calculator availability without a perp adapter", async () => {
  const app = createApp({ config: config({ MODE: "devnet" }) });
  apps.push(app);
  const ready = (await app.inject("/ready")).json();
  expect(ready.data).toMatchObject({
    perp: { availability: "blocked" },
    prediction: { buy: false },
    calculator: { availability: "ready" },
    rpc: "blocked",
  });
  for (const path of [
    "/v1/perp/market",
    "/v1/perp/oracle",
    "/v1/prediction/markets",
  ]) {
    const res = await app.inject(path);
    expect(res.statusCode).toBe(503);
    expect(ErrorEnvelopeSchema.parse(res.json()).error.code).toBe(
      "INTEGRATION_BLOCKED",
    );
  }
});
it("rejects invalid input and unrestricted relay calls", async () => {
  const app = createApp({ config: config({}) });
  apps.push(app);
  const res = await app.inject({
    method: "POST",
    url: "/v1/calculator/hedge",
    payload: { price: 3.5 },
  });
  expect(res.statusCode).toBe(400);
  expect(ErrorEnvelopeSchema.parse(res.json()).error.code).toBe(
    "INVALID_INPUT",
  );
  expect(
    (
      await app.inject({
        method: "POST",
        url: "/v1/rpc",
        payload: { method: "sendTransaction" },
      })
    ).statusCode,
  ).toBe(400);
});
it("publishes the implemented HTTP contract", async () => {
  const app = createApp({ config: config({}) });
  apps.push(app);
  expect(
    (await app.inject("/openapi.json")).json().paths["/v1/calculator/hedge"]
      .post,
  ).toBeDefined();
});
