import Fastify, { LogController, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { z, ZodError } from "zod";
import { config, type Config } from "./config/env";
import { Rpc, providers, type Transport } from "./rpc/client";
import { ApiError, blocked } from "./api/errors";
import * as C from "./api/contracts";
import {
  RpcBody,
  RelayBody,
  SubmitBody,
  walletParam,
  signature,
  id,
} from "./api/requests";
import { openapi, endpoints } from "./api/openapi";
import { docs } from "./api/docs";
import { hedge } from "./calculator/hedge";
import { mockPerp, fixtureClock } from "./perp/mock";
import {
  blockedPerp,
  perpAdapterError,
  type PerpVerification,
} from "./perp/boundary";
import { PerpService, unavailablePerp } from "./perp/service";
import { PredictionService } from "./prediction/service";
import { MarketLifecycle } from "./prediction/lifecycle";
import { runtimeDir, readSpec } from "./prediction/runtime";
import { PredictionStore } from "./transaction/prediction-store";
import { PublicIntents } from "./transaction/public";
export interface Dependencies {
  config?: Config;
  transport?: Transport;
  logging?: boolean;
  perp?: C.PerpAdapter;
  prediction?: MarketLifecycle;
  clock?: () => number;
  quoteStore?: PredictionStore;
  intentStore?: PredictionStore;
  perpVerification?: PerpVerification;
}
export function createApp(deps: Dependencies = {}) {
  const c = deps.config ?? config(),
    mock = c.MODE === "mock";
  const now = deps.clock ?? (mock ? () => Date.parse(fixtureClock) : Date.now);
  const rpc = new Rpc(providers(c), deps.transport);
  const app = Fastify({
    requestTimeout: 15000,
    bodyLimit: 32768,
    requestIdHeader: false,
    genReqId: () => randomUUID(),
    logController: new LogController({ disableRequestLogging: true }),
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
  const dir = runtimeDir(c.PREDICTION_RUN_DIR);
  if (!deps.intentStore) mkdirSync(dir, { recursive: true });
  const journal =
    deps.intentStore ??
    new PredictionStore(
      join(dir, mock ? "mock.sqlite" : "intents.sqlite"),
      now,
    );
  const quotes = deps.quoteStore ?? journal;
  app.addHook("onClose", async () => {
    if (!deps.intentStore) journal.close();
  });
  let lifecycle = deps.prediction;
  const engine = () => {
    if (mock) throw blocked("Devnet prediction disabled in mock mode");
    if (lifecycle) return lifecycle;
    try {
      return (lifecycle = new MarketLifecycle(rpc, readSpec(dir)));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw blocked(
        "Frozen H100 prediction specification is invalid or unreadable",
      );
    }
  };
  const intents = new PublicIntents(
    journal,
    rpc,
    c.MODE,
    now,
    engine,
    deps.perpVerification,
  );
  const perp = new PerpService(
    deps.perp ?? (mock ? mockPerp : blockedPerp),
    c.MODE,
    now,
    quotes,
    intents,
    deps.perpVerification,
  );
  const prediction = new PredictionService(
    c.MODE,
    now,
    engine,
    quotes,
    intents,
  );
  const meta = (r: FastifyRequest) => ({
    mode: c.MODE,
    network: "devnet" as const,
    requestId: r.id,
  });
  app.register(cors, { origin: c.FRONTEND_ORIGIN, methods: ["GET", "POST"] });
  app.register(rateLimit, { max: 60, timeWindow: "1 minute" });
  app.addHook("onRequest", async (r) => {
    if (r.headers.origin && r.headers.origin !== c.FRONTEND_ORIGIN)
      throw new ApiError("UNAUTHORIZED", "Origin unavailable", 403);
  });
  app.addHook("onResponse", async (r, reply) => {
    r.log.info(
      { method: r.method, route: r.routeOptions.url, status: reply.statusCode },
      "Request completed",
    );
  });
  app.setNotFoundHandler(() => {
    throw new ApiError("NOT_FOUND", "Route unavailable", 404);
  });
  app.setErrorHandler((e, r, reply) => {
    const status = Number((e as { statusCode?: number })?.statusCode ?? 500);
    const adapterError = r.routeOptions.url?.startsWith("/v1/perp/")
      ? perpAdapterError(e)
      : undefined;
    const err =
      e instanceof ApiError
        ? e
        : (adapterError ??
          (e instanceof ZodError || [400, 413, 415].includes(status)
            ? new ApiError(
                "INVALID_INPUT",
                "Invalid request",
                status === 500 ? 400 : status,
              )
            : status === 429
              ? new ApiError("RATE_LIMITED", "Too many requests", 429, true)
              : new ApiError("INTERNAL_ERROR", "Request failed", 500)));
    if (r.routeOptions.url === "/v1/rpc") {
      const parsed = RpcBody.safeParse(r.body);
      const code =
        err.code === "UNSUPPORTED"
          ? -32601
          : (e as { code?: string }).code === "FST_ERR_CTP_INVALID_JSON_BODY"
            ? -32700
            : err.code === "INVALID_INPUT"
              ? parsed.success
                ? -32602
                : -32600
              : -32000;
      return reply.code(err.status).send({
        jsonrpc: "2.0",
        id: parsed.success ? (parsed.data.id ?? null) : null,
        error: { code, message: err.message },
      });
    }
    return reply.code(err.status).send({
      error: {
        code: err.code,
        message: err.message,
        retryable: err.retryable,
      },
      meta: meta(r),
    });
  });
  async function capabilities(): Promise<C.Capabilities> {
    const [market, registry, pred, health] = await Promise.all([
      perp.market().catch(() => null),
      perp.registry().catch(() => null),
      prediction.capabilities(),
      mock ? Promise.resolve([]) : rpc.health(),
    ]);
    const healthy = health.filter((h) => h.healthy).length;
    const canSend =
      mock || health.some((p) => p.provider === "OrbitFlare" && p.healthy);
    if (!canSend && market && market.availability !== "blocked") {
      market.capabilities = {
        long: false,
        short: false,
        safeClose: false,
        deposit: false,
        withdraw: false,
      };
      market.availability = "degraded";
      market.reason = "Primary Devnet submission provider unavailable";
    }
    if (!canSend && pred.availability !== "blocked") {
      pred.buy = false;
      pred.claim = false;
      pred.availability = "degraded";
      pred.reason = "Primary Devnet submission provider unavailable";
    }
    if (market?.capabilities.long || market?.capabilities.short) {
      try {
        await perp.fresh();
      } catch {
        market.capabilities.long = false;
        market.capabilities.short = false;
        market.availability = "degraded";
        market.reason = "Fresh perpetual oracle required";
      }
    }
    return {
      perp: market
        ? {
            ...market.capabilities,
            availability: market.availability,
            reason: market.reason,
          }
        : unavailablePerp,
      prediction: pred,
      calculator: { availability: "ready" },
      customRegistry: !registry
        ? "blocked"
        : registry.status === "active" && !registry.referencePrice.stale
          ? "ready"
          : "degraded",
      rpc: healthy === 2 ? "ready" : healthy ? "degraded" : "blocked",
    };
  }
  const wallet = (r: FastifyRequest) => walletParam.parse(r.params).wallet;
  const handlers: Record<string, (r: FastifyRequest) => unknown> = {
    "/health": () => ({ status: "ok" }),
    "/ready": capabilities,
    "/v1/capabilities": capabilities,
    "/openapi.json": () => openapi,
    "/v1/rpc": async (r) => {
      const b = RpcBody.parse(r.body);
      if (
        ![
          "getGenesisHash",
          "getHealth",
          "getSlot",
          "getBlockHeight",
          "getLatestBlockhash",
          "getBalance",
          "getSignatureStatuses",
        ].includes(b.method)
      )
        throw new ApiError("UNSUPPORTED", "RPC method unavailable", 409);
      const request = RelayBody.parse(b);
      if (mock) throw blocked("RPC disabled in mock mode");
      return {
        jsonrpc: "2.0",
        id: b.id,
        result: await rpc.relay(request),
      };
    },
    "/v1/perp/market": () => perp.market(),
    "/v1/perp/oracle": () => perp.oracle(),
    "/v1/perp/registry": () => perp.registry(),
    "/v1/perp/collateral/:wallet": (r) => perp.collateral(wallet(r)),
    "/v1/perp/positions/:wallet": (r) => perp.position(wallet(r)),
    "/v1/perp/settlements/:signature": (r) =>
      perp.settlement(
        walletParam.parse(r.query).wallet,
        z.object({ signature }).parse(r.params).signature,
      ),
    "/v1/perp/quote": (r) => perp.quote(r.body),
    "/v1/perp/open": (r) => perp.open(r.body),
    "/v1/perp/close": (r) => perp.close(r.body),
    "/v1/perp/deposit": (r) => perp.transfer("deposit", r.body),
    "/v1/perp/withdraw": (r) => perp.transfer("withdraw", r.body),
    "/v1/prediction/markets": async () => [await prediction.inspect()],
    "/v1/prediction/markets/:marketId": () => prediction.inspect(),
    "/v1/prediction/positions/:wallet": (r) => prediction.positions(wallet(r)),
    "/v1/prediction/quote": (r) => prediction.quote(r.body),
    "/v1/prediction/buy": (r) => prediction.buy(r.body),
    "/v1/prediction/claim": (r) => prediction.claim(r.body),
    "/v1/calculator/hedge": (r) => hedge(r.body),
    "/v1/transactions/submit": (r) => {
      const b = SubmitBody.parse(r.body);
      return intents.submit(b.intentId, b.signedTransactionBase64);
    },
    "/v1/transactions/:signature": (r) =>
      intents.observe(
        journal.bySignature(z.object({ signature }).parse(r.params).signature),
      ),
    "/v1/transaction-intents/:intentId": (r) =>
      intents.observe(
        journal.get(z.object({ intentId: id }).parse(r.params).intentId),
      ),
  };
  app.register(async (routes) => {
    for (const [url, ep] of Object.entries(endpoints)) {
      routes.route({
        method: ep.body ? "POST" : "GET",
        url,
        config: {
          rateLimit: {
            max:
              url === "/v1/rpc" || url === "/v1/transactions/submit" ? 15 : 60,
            timeWindow: "1 minute",
          },
        },
        handler: async (r, reply) => {
          if (url === "/v1/rpc" && RpcBody.parse(r.body).id === undefined)
            return reply.code(204).send();
          if (
            url.endsWith("/:marketId") &&
            z.object({ marketId: id }).parse(r.params).marketId !==
              "h100-yes-no"
          )
            throw new ApiError("NOT_FOUND", "Unknown market", 404);
          const result = await handlers[url]!(r);
          if (url === "/openapi.json") return result;
          const valid = ep.data.safeParse(result);
          if (!valid.success)
            throw new ApiError(
              "INTERNAL_ERROR",
              "Invalid service response",
              500,
            );
          return ep.raw ? valid.data : { data: valid.data, meta: meta(r) };
        },
      });
    }
    docs(routes);
  });
  return app;
}
