import { PredictionDesk } from "./prediction/runtime";
import { BuyBody, ClaimBody } from "./api/openapi";
import { address, PredictionQuoteRequestSchema } from "./api/contracts";
import Fastify from "fastify";
import type { FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import cors from "@fastify/cors";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { config, type Config } from "./config/env";
import { providers, Rpc, type Transport } from "./rpc/client";
import { ApiError, blocked } from "./api/errors";
import type { Capabilities } from "./api/contracts";
import { mockPerp } from "./perp/mock";
import { fixtureMarket } from "./prediction/fixtures";
import { hedge } from "./calculator/hedge";
import { openapi } from "./api/openapi";
import type { PerpAdapter } from "./api/contracts";
export function createApp(
  deps: {
    config?: Config;
    transport?: Transport;
    logging?: boolean;
    perp?: PerpAdapter;
  } = {},
) {
  const c = deps.config ?? config();
  const mock = c.MODE === "mock";
  const rpc = new Rpc(providers(c), deps.transport);
  const app = Fastify({
    bodyLimit: 32768,
    requestTimeout: 15000,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    disableRequestLogging: true,
    logger: deps.logging
      ? {
          redact: [
            "req.headers.authorization",
            "req.headers.cookie",
            "req.body",
            "res.headers",
          ],
        }
      : false,
  });
  app.register(cors, { origin: c.FRONTEND_ORIGIN, methods: ["GET", "POST"] });
  app.register(rateLimit, { max: 60, timeWindow: "1 minute" });
  const meta = (r: FastifyRequest) => ({
    mode: c.MODE,
    network: "devnet" as const,
    requestId: r.id,
  });
  app.addHook("onResponse", async (r, reply) => {
    r.log.info(
      { method: r.method, route: r.routeOptions.url, status: reply.statusCode },
      "Request completed",
    );
  });
  app.setErrorHandler((e, r, reply) => {
    const code =
      e && typeof e === "object" && "statusCode" in e
        ? Number(e.statusCode)
        : 500;
    const error =
      e instanceof ApiError
        ? e
        : e instanceof ZodError || [400, 413, 415].includes(code)
          ? new ApiError(
              "INVALID_INPUT",
              "Invalid request",
              code === 500 ? 400 : code,
            )
          : code === 429
            ? new ApiError("RATE_LIMITED", "Too many requests", 429, true)
            : new ApiError("INTERNAL_ERROR", "Request failed", 500);
    return reply.status(error.status).send({
      error: {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
      },
      meta: meta(r),
    });
  });
  app.setNotFoundHandler(() => {
    throw new ApiError("NOT_FOUND", "Route unavailable", 404);
  });
  let desk: PredictionDesk | undefined;
  async function prediction() {
    if (mock)
      throw new ApiError(
        "UNSUPPORTED",
        "Mock transaction preparation is unavailable in B2",
        409,
      );
    desk ??= PredictionDesk.open(rpc);
    await desk.market.verifyDeployment();
    await desk.market.collateralAndOutcomes();
    return desk;
  }
  app.addHook("onClose", async () => {
    desk?.store.close();
  });
  async function predictionCapability(): Promise<Capabilities["prediction"]> {
    if (mock)
      return { availability: "ready", reason: null, buy: false, claim: false };
    try {
      const service = await prediction();
      const info = await service.market.inspect();
      const pool = await service.market.pool();
      return {
        availability: "ready",
        reason: null,
        buy:
          info.state === "open" &&
          BigInt(pool.state.totalLpShares.toString()) > 0n,
        claim: info.state === "resolved",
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
  async function capabilities(): Promise<Capabilities> {
    const health = mock ? [] : await rpc.health();
    const healthy = health.filter((p) => p.healthy).length;
    return {
      perp: {
        availability: mock ? "ready" : "blocked",
        reason: mock ? null : "Verified perp adapter pending",
        long: mock,
        short: false,
        safeClose: mock,
        deposit: false,
        withdraw: false,
      },
      prediction: await predictionCapability(),
      calculator: { availability: "ready" },
      rpc: mock
        ? "blocked"
        : healthy === 2
          ? "ready"
          : healthy
            ? "degraded"
            : "blocked",
      customRegistry: "blocked",
    };
  }
  app.addHook("onReady", async () => {
    if (!mock) await rpc.health();
  });
  app.get("/health", async (r) => ({ data: { status: "ok" }, meta: meta(r) }));
  for (const path of ["/ready", "/v1/capabilities"])
    app.get(path, async (r) => ({ data: await capabilities(), meta: meta(r) }));
  app.get("/openapi.json", async () => openapi);
  const perp = deps.perp ?? (mock ? mockPerp : undefined);
  const checkSource = (source: string) => {
    if (mock !== (source === "mock"))
      throw blocked("Adapter provenance differs from application mode");
  };
  app.get("/v1/perp/market", async (r) => {
    if (!perp) throw blocked("Verified perp adapter pending");
    const data = await perp.getMarket("h100-perp");
    checkSource(data.source);
    return { data, meta: meta(r) };
  });
  app.get("/v1/perp/oracle", async (r) => {
    if (!perp) throw blocked("Verified perp oracle pending");
    const data = await perp.getOraclePrice("h100-perp");
    checkSource(data.source);
    return { data, meta: meta(r) };
  });
  app.get("/v1/prediction/markets", async (r) => {
    return {
      data: [mock ? fixtureMarket : await (await prediction()).inspect()],
      meta: meta(r),
    };
  });
  app.get<{ Params: { marketId: string } }>(
    "/v1/prediction/markets/:marketId",
    async (r) => {
      if (r.params.marketId !== "h100-yes-no")
        throw new ApiError("NOT_FOUND", "Unknown market", 404);
      return {
        data: mock ? fixtureMarket : await (await prediction()).inspect(),
        meta: meta(r),
      };
    },
  );
  app.get<{ Params: { wallet: string } }>(
    "/v1/prediction/positions/:wallet",
    async (r) => {
      const wallet = address.parse(r.params.wallet);
      return {
        data: mock ? [] : [await (await prediction()).market.position(wallet)],
        meta: meta(r),
      };
    },
  );
  app.post("/v1/prediction/quote", async (r) => {
    const q = PredictionQuoteRequestSchema.parse(r.body);
    return { data: await (await prediction()).quote(q), meta: meta(r) };
  });
  app.post("/v1/prediction/buy", async (r) => {
    const b = BuyBody.parse(r.body);
    const d = await prediction();
    return {
      data: d.wire(
        await d.prepare(b.wallet, "buy", b.clientRequestId, b.quoteId),
        b.clientRequestId,
      ),
      meta: meta(r),
    };
  });
  app.post("/v1/prediction/claim", async (r) => {
    const b = ClaimBody.parse(r.body);
    const d = await prediction();
    return {
      data: d.wire(
        await d.prepare(b.wallet, "claim", b.clientRequestId),
        b.clientRequestId,
      ),
      meta: meta(r),
    };
  });
  app.post("/v1/calculator/hedge", async (r) => ({
    data: hedge(r.body),
    meta: meta(r),
  }));
  return app;
}
