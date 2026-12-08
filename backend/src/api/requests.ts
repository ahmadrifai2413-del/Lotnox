import { z } from "zod";
import { utils } from "@anchor-lang/core";
import {
  address,
  CloseRequestSchema,
  CollateralRequestSchema,
} from "./contracts";
export const id = z.string().min(1).max(128);
export const signature = z
  .string()
  .regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/)
  .refine((v) => {
    try {
      return utils.bytes.bs58.decode(v).length === 64;
    } catch {
      return false;
    }
  });
export const walletParam = z.strictObject({ wallet: address });
export const BuyBody = walletParam.extend({ quoteId: id, clientRequestId: id });
export const ClaimBody = walletParam.extend({
  marketId: z.literal("h100-yes-no"),
  clientRequestId: id,
});
export const CloseBody = CloseRequestSchema.extend({ clientRequestId: id });
export const CollateralBody = CollateralRequestSchema.extend({
  clientRequestId: id,
});
export const SubmitBody = z.strictObject({
  intentId: id,
  signedTransactionBase64: z.base64().min(1).max(1644),
});
export const RpcBody = z.strictObject({
  jsonrpc: z.literal("2.0"),
  id: z.union([id, z.int(), z.null()]).optional(),
  method: id,
  params: z.array(z.unknown()).max(2).default([]),
});

const finalized = z.strictObject({ commitment: z.literal("finalized") });
const noArgs = z.tuple([]),
  oneSignature = z.tuple([signature]);
export const RelayBody = z.union([
  RpcBody.extend({
    method: z.enum(["getGenesisHash", "getHealth"]),
    params: noArgs.optional(),
  }),
  RpcBody.extend({
    method: z.enum(["getSlot", "getBlockHeight", "getLatestBlockhash"]),
    params: z.union([noArgs, z.tuple([finalized])]).optional(),
  }),
  RpcBody.extend({
    method: z.literal("getBalance"),
    params: z.union([z.tuple([address]), z.tuple([address, finalized])]),
  }),
  RpcBody.extend({
    method: z.literal("getSignatureStatuses"),
    params: z.union([
      z.tuple([oneSignature]),
      z.tuple([
        oneSignature,
        z.strictObject({ searchTransactionHistory: z.literal(true) }),
      ]),
    ]),
  }),
]);
export type RelayRequest = z.infer<typeof RelayBody>;
