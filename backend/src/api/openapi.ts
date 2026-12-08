import { z } from "zod";
import * as C from "./contracts";
import {
  BuyBody,
  ClaimBody,
  CloseBody,
  CollateralBody,
  SubmitBody,
  RelayBody,
  id,
  signature,
} from "./requests";
export const HealthSchema = z.strictObject({ status: z.literal("ok") });
export { BuyBody, ClaimBody };
type Endpoint = {
  data: z.ZodType;
  body?: z.ZodType;
  query?: z.ZodType;
  raw?: boolean;
};
const rpcReply = z.union([
  z.strictObject({
    jsonrpc: z.literal("2.0"),
    id: z.union([id, z.int(), z.null()]),
    result: z.unknown(),
  }),
  z.strictObject({
    jsonrpc: z.literal("2.0"),
    id: z.union([id, z.int(), z.null()]),
    error: z.strictObject({ code: z.int(), message: z.string() }),
  }),
]);
export const endpoints: Record<string, Endpoint> = {
  "/health": { data: HealthSchema },
  "/ready": { data: C.CapabilitiesSchema },
  "/openapi.json": {
    data: z.object({
      openapi: z.string(),
      info: z.unknown(),
      paths: z.unknown(),
    }),
    raw: true,
  },
  "/v1/capabilities": { data: C.CapabilitiesSchema },
  "/v1/rpc": { body: RelayBody, data: rpcReply, raw: true },
  "/v1/perp/market": { data: C.MarketInfoSchema },
  "/v1/perp/oracle": { data: C.OraclePriceSchema },
  "/v1/perp/registry": { data: C.RegistryInfoSchema.nullable() },
  "/v1/perp/collateral/:wallet": { data: C.CollateralInfoSchema },
  "/v1/perp/quote": {
    body: C.QuoteRequestSchema,
    data: C.PerpQuoteResponseSchema,
  },
  "/v1/perp/open": { body: BuyBody, data: C.PreparedIntentSchema },
  "/v1/perp/close": { body: CloseBody, data: C.PreparedIntentSchema },
  "/v1/perp/deposit": { body: CollateralBody, data: C.PreparedIntentSchema },
  "/v1/perp/withdraw": { body: CollateralBody, data: C.PreparedIntentSchema },
  "/v1/perp/positions/:wallet": { data: C.PositionSnapshotSchema.nullable() },
  "/v1/perp/settlements/:signature": {
    data: C.SettlementSchema.nullable(),
    query: C.address,
  },
  "/v1/prediction/markets": { data: z.array(C.PredictionMarketSchema) },
  "/v1/prediction/markets/:marketId": { data: C.PredictionMarketSchema },
  "/v1/prediction/positions/:wallet": {
    data: z.array(C.PredictionPositionSchema),
  },
  "/v1/prediction/quote": {
    body: C.PredictionQuoteRequestSchema,
    data: C.PredictionQuoteSchema,
  },
  "/v1/prediction/buy": { body: BuyBody, data: C.PreparedIntentSchema },
  "/v1/prediction/claim": { body: ClaimBody, data: C.PreparedIntentSchema },
  "/v1/calculator/hedge": {
    body: C.HedgeRequestSchema,
    data: C.HedgeResultSchema,
  },
  "/v1/transactions/submit": {
    body: SubmitBody,
    data: C.TransactionObservationSchema,
  },
  "/v1/transactions/:signature": { data: C.TransactionObservationSchema },
  "/v1/transaction-intents/:intentId": { data: C.TransactionObservationSchema },
};
const json = (schema: z.ZodType) => ({
  "application/json": { schema: z.toJSONSchema(schema) },
});
function operation(path: string, ep: Endpoint) {
  const name = path.match(/:(\w+)/)?.[1];
  const parameters = [];
  if (name)
    parameters.push({
      name,
      in: "path",
      required: true,
      schema: z.toJSONSchema(
        name === "signature" ? signature : name === "wallet" ? C.address : id,
      ),
    });
  if (ep.query)
    parameters.push({
      name: "wallet",
      in: "query",
      required: true,
      schema: z.toJSONSchema(ep.query),
    });
  return {
    [ep.body ? "post" : "get"]: {
      parameters,
      ...(ep.body
        ? { requestBody: { required: true, content: json(ep.body) } }
        : {}),
      responses: {
        ...(path === "/v1/rpc"
          ? { "204": { description: "Read-only notification acknowledged" } }
          : {}),
        "200": {
          description: "Success",
          content: json(ep.raw ? ep.data : C.successEnvelope(ep.data)),
        },
        default: {
          description: "Error",
          content: json(path === "/v1/rpc" ? rpcReply : C.ErrorEnvelopeSchema),
        },
      },
    },
  };
}
export const openapi = {
  openapi: "3.1.0",
  info: { title: "Lotnox Backend", version: "1.0.0" },
  paths: Object.fromEntries(
    Object.entries(endpoints).map(([path, ep]) => [
      path.replace(/:(\w+)/g, "{$1}"),
      operation(path, ep),
    ]),
  ),
};
