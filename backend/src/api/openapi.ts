import { z } from "zod";
import {
  successEnvelope,
  CapabilitiesSchema,
  HedgeResultSchema,
  HedgeRequestSchema,
  ErrorEnvelopeSchema,
  PredictionMarketSchema,
  MarketInfoSchema,
  PredictionQuoteRequestSchema,
  PredictionQuoteSchema,
  PredictionPositionSchema,
  PreparedIntentSchema,
  address,
  OraclePriceSchema,
} from "./contracts";
export const HealthSchema = z.strictObject({ status: z.literal("ok") });
export const BuyBody = z.strictObject({
  wallet: address,
  quoteId: z.string().min(1),
  clientRequestId: z.string().min(1).max(128),
});
export const ClaimBody = z.strictObject({
  wallet: address,
  marketId: z.literal("h100-yes-no"),
  clientRequestId: z.string().min(1).max(128),
});
const bodies: Record<string, z.ZodType> = {
  "/v1/calculator/hedge": HedgeRequestSchema,
  "/v1/prediction/quote": PredictionQuoteRequestSchema,
  "/v1/prediction/buy": BuyBody,
  "/v1/prediction/claim": ClaimBody,
};
const routes = [
  ["/v1/prediction/markets/{marketId}", PredictionMarketSchema],
  ["/v1/prediction/positions/{wallet}", z.array(PredictionPositionSchema)],
  ["/v1/prediction/quote", PredictionQuoteSchema],
  ["/v1/prediction/buy", PreparedIntentSchema],
  ["/v1/prediction/claim", PreparedIntentSchema],
  ["/health", HealthSchema],
  ["/ready", CapabilitiesSchema],
  ["/v1/capabilities", CapabilitiesSchema],
  ["/v1/prediction/markets", z.array(PredictionMarketSchema)],
  ["/v1/perp/market", MarketInfoSchema],
  ["/v1/perp/oracle", OraclePriceSchema],
  ["/v1/calculator/hedge", HedgeResultSchema],
] as const;
const json = (schema: z.ZodType) => ({
  "application/json": { schema: z.toJSONSchema(schema) },
});
export const openapi = {
  openapi: "3.1.0",
  info: { title: "Lotnox Backend", version: "1.0.0" },
  paths: Object.fromEntries(
    routes.map(([path, schema]) => {
      const post = bodies[path];
      const param = path.match(/\{(\w+)\}/)?.[1];
      return [
        path,
        {
          [post ? "post" : "get"]: {
            ...(param
              ? {
                  parameters: [
                    {
                      name: param,
                      in: "path",
                      required: true,
                      schema: { type: "string" },
                    },
                  ],
                }
              : {}),
            ...(post
              ? {
                  requestBody: {
                    required: true,
                    content: json(post),
                  },
                }
              : {}),
            responses: {
              "200": {
                description: "Success",
                content: json(successEnvelope(schema)),
              },
              default: {
                description: "Structured error",
                content: json(ErrorEnvelopeSchema),
              },
            },
          },
        },
      ];
    }),
  ),
};
