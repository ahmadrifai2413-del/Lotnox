import { z } from "zod";
import {
  capabilitiesSchema, errorSchema, hedgeResultSchema, metaSchema, oracleSchema, perpMarketSchema,
  predictionsSchema, type HedgeRequest, type Mode,
} from "./contract";
import { calculateHedge } from "@/lib/money/scenario";
import { fixturePrediction, mockReads, type DemoVariant } from "@/mocks/market";

export class ApiError extends Error {
  constructor(public code: string, message: string, public retryable = false) {
    super(message);
    this.name = "ApiError";
  }
}

const envelope = z.object({ meta: metaSchema, data: z.unknown().optional(), error: errorSchema.optional() });

function containsMockProvenance(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsMockProvenance);
  if (!value || typeof value !== "object") return false;
  const fields = value as Record<string, unknown>;
  return ["source", "kind", "dataKind"].some((key) => fields[key] === "mock")
    || Object.values(fields).some(containsMockProvenance);
}

export function parseEnvelope<T>(mode: Mode, schema: z.ZodType<T>, raw: unknown): T {
  const parsed = envelope.safeParse(raw);
  if (!parsed.success) throw new ApiError("INVALID_DATA", "The response envelope is invalid.");
  const { meta, data, error } = parsed.data;
  if (meta.mode !== mode) throw new ApiError("MODE_MISMATCH", "The response mode does not match this session.");
  if (mode === "devnet" && containsMockProvenance(data)) {
    throw new ApiError("MODE_MISMATCH", "Mock provenance is not permitted in devnet.");
  }
  if (error) throw new ApiError(error.code, error.message, error.retryable);
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiError("INVALID_DATA", "The response does not match its schema.");
  return result.data;
}

export function createClient(mode: Mode, variant: DemoVariant = "example") {
  function read<T>(path: string, schema: z.ZodType<T>, produce: () => unknown, signal?: AbortSignal): Promise<T> {
    return Promise.resolve().then(() => {
      signal?.throwIfAborted();
      if (mode === "devnet") {
        throw new ApiError("INTEGRATION_BLOCKED", "Devnet integration is unavailable in this foundation build.");
      }
      return parseEnvelope(mode, schema, {
        data: produce(), meta: { mode: "mock", network: "devnet", requestId: "fixture:" + path },
      });
    });
  }

  return {
    capabilities: () => read("/v1/capabilities", capabilitiesSchema, () => mockReads(variant).capabilities),
    market: () => read("/v1/perp/market", perpMarketSchema, () => mockReads(variant).market),
    oracle: () => read("/v1/perp/oracle", oracleSchema, () => mockReads(variant).oracle),
    predictions: () => read("/v1/prediction/markets", predictionsSchema, () => [fixturePrediction]),
    calculate: (input: HedgeRequest, signal?: AbortSignal) =>
      read("/v1/calculator/hedge", hedgeResultSchema, () => calculateHedge(input), signal),
  };
}
