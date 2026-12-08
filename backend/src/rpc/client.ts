import { z } from "zod";
import jsonBigInt from "json-bigint";
import { address } from "../api/contracts";
import {
  signature as signatureSchema,
  type RelayRequest,
} from "../api/requests";
import { ApiError, blocked, invalid } from "../api/errors";
import type { Config } from "../config/env";
export const GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const methods = [
  "getGenesisHash",
  "getHealth",
  "getSlot",
  "getBlockHeight",
  "getAccountInfo",
  "getBalance",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "getTokenAccountsByOwner",
  "getBlockTime",
  "getFeeForMessage",
  "simulateTransaction",
  "getTransaction",
  "sendTransaction",
  "getSignaturesForAddress",
  "getFirstAvailableBlock",
  "isBlockhashValid",
] as const;
type Method = (typeof methods)[number];
export type Transport = (
  url: string,
  method: Method,
  params: unknown[],
  signal: AbortSignal,
) => Promise<unknown>;
export type Provider = {
  name: "OrbitFlare" | "Helius" | "public-devnet";
  url: string;
};
const commitment = { commitment: "finalized" };
const safe = z.int().nonnegative();
const chainError = z.union([
  z.null(),
  z.string(),
  z.record(z.string(), z.unknown()),
]);
const tokenBalance = z.object({
  accountIndex: safe,
  mint: address,
  owner: address.optional(),
  uiTokenAmount: z.object({
    amount: z.string().regex(/^(0|[1-9]\d*)$/),
    decimals: safe,
  }),
});
const rpcError = () =>
  new ApiError("RPC_UNAVAILABLE", "Devnet RPC read unavailable", 503, true);
const parse = jsonBigInt({
  storeAsString: true,
  protoAction: "error",
  constructorAction: "error",
}).parse;
export const httpTransport: Transport = async (url, method, params, signal) => {
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal,
  });
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw rpcError();
  }
  const reader = res.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw rpcError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = parse(Buffer.concat(chunks, size).toString("utf8"));
  if (
    body.jsonrpc !== "2.0" ||
    body.id !== 1 ||
    body.error ||
    !("result" in body)
  )
    throw rpcError();
  return body.result;
};
export function providers(c: Config): Provider[] {
  const list: Provider[] = [];
  if (c.ORBITFLARE_URL)
    list.push({ name: "OrbitFlare", url: c.ORBITFLARE_URL });
  if (c.HELIUS_URL) list.push({ name: "Helius", url: c.HELIUS_URL });
  return list;
}
export const account = z.object({
  owner: address,
  executable: z.boolean(),
  data: z.unknown(),
});
const context = <T extends z.ZodType>(value: T) =>
  z.object({ context: z.object({ slot: safe }), value });
export class Rpc {
  constructor(
    private readonly upstreams: Provider[],
    private readonly transport: Transport = httpTransport,
    private readonly timeoutMs = 4000,
  ) {}
  private async call(p: Provider, method: Method, params: unknown[] = []) {
    if (!methods.includes(method)) throw invalid("Unsupported RPC method");
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        this.transport(p.url, method, params, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(rpcError());
          }, this.timeoutMs);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  private async verify(p: Provider) {
    if ((await this.call(p, "getGenesisHash")) !== GENESIS)
      throw blocked("Upstream genesis hash differs from Devnet");
    if ((await this.call(p, "getHealth")) !== "ok") throw rpcError();
    const slot = safe.parse(await this.call(p, "getSlot", [commitment]));
    const ts = safe.parse(await this.call(p, "getBlockTime", [slot]));
    if (Math.abs(Date.now() / 1000 - ts) > 180) throw rpcError();
    return slot;
  }
  async health() {
    return Promise.all(
      this.upstreams.map(async (p) => {
        try {
          return {
            provider: p.name,
            healthy: true,
            slot: await this.verify(p),
          };
        } catch {
          return { provider: p.name, healthy: false, slot: null };
        }
      }),
    );
  }
  private async read<T>(
    method: Method,
    params: unknown[],
    schema: z.ZodType<T>,
    tryNextOnNull = false,
  ): Promise<T> {
    if (!this.upstreams.length)
      throw blocked("Configure a Devnet RPC provider");
    let failure: ApiError = rpcError();
    let empty: { value: T } | undefined;
    for (const p of this.upstreams) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await this.verify(p);
          const value = schema.parse(await this.call(p, method, params));
          if (!tryNextOnNull || value !== null) return value;
          empty = { value };
          break;
        } catch (e) {
          failure = e instanceof ApiError ? e : rpcError();
          if (!failure.retryable) break;
          if (attempt === 0) await new Promise((r) => setTimeout(r, 75));
        }
      }
    }
    if (empty) return empty.value;
    throw failure;
  }
  async chainTime() {
    return this.read("getBlockTime", [await this.slot()], safe);
  }
  async relay(request: RelayRequest) {
    switch (request.method) {
      case "getGenesisHash":
        return this.read(request.method, [], z.literal(GENESIS));
      case "getHealth":
        return this.read(request.method, [], z.literal("ok"));
      case "getSlot":
        return this.slot();
      case "getBlockHeight":
        return this.height();
      case "getLatestBlockhash":
        return this.blockhash();
      case "getBalance":
        return this.read(
          request.method,
          [request.params[0], commitment],
          context(safe),
        );
      case "getSignatureStatuses":
        return this.statuses(request.params[0][0]);
    }
  }
  async feeForMessage(message: string) {
    const result = await this.read(
      "getFeeForMessage",
      [message, commitment],
      context(safe.nullable()),
    );
    if (result.value === null)
      throw blocked("Blockhash expired or fee unavailable");
    return BigInt(result.value);
  }
  simulateUnsigned(bytes: string) {
    return this.read(
      "simulateTransaction",
      [
        bytes,
        {
          ...commitment,
          encoding: "base64",
          sigVerify: false,
          innerInstructions: true,
        },
      ],
      context(
        z.object({
          err: chainError,
          innerInstructions: z
            .array(
              z.object({ index: safe, instructions: z.array(z.unknown()) }),
            )
            .nullable(),
        }),
      ),
    );
  }
  transaction(signature: string) {
    return this.read(
      "getTransaction",
      [
        signature,
        {
          ...commitment,
          encoding: "base64",
          maxSupportedTransactionVersion: 0,
        },
      ],
      z
        .object({
          slot: safe,
          transaction: z.tuple([z.string(), z.literal("base64")]),
          meta: z.object({
            err: chainError,
            fee: safe,
            preTokenBalances: z.array(tokenBalance).optional(),
            postTokenBalances: z.array(tokenBalance).optional(),
          }),
        })
        .nullable(),
      true,
    );
  }
  async primaryReady() {
    const primary = this.upstreams.find((p) => p.name === "OrbitFlare");
    if (!primary) throw blocked("Configure OrbitFlare for Devnet submission");
    try {
      await this.verify(primary);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw rpcError();
    }
    return primary;
  }
  async sendApprovedBytes(bytes: string, beforeSend?: () => void) {
    const primary = await this.primaryReady();
    beforeSend?.();
    try {
      return z.string().parse(
        await this.call(primary, "sendTransaction", [
          bytes,
          {
            encoding: "base64",
            preflightCommitment: "finalized",
            skipPreflight: false,
            maxRetries: 0,
          },
        ]),
      );
    } catch {
      throw rpcError();
    }
  }

  slot() {
    return this.read("getSlot", [commitment], safe);
  }
  height() {
    return this.read("getBlockHeight", [commitment], safe);
  }
  blockhash() {
    return this.read(
      "getLatestBlockhash",
      [commitment],
      context(z.object({ blockhash: address, lastValidBlockHeight: safe })),
    );
  }
  async balance(wallet: string) {
    const result = await this.read(
      "getBalance",
      [address.parse(wallet), commitment],
      context(z.union([safe, z.string().regex(/^(0|[1-9]\d*)$/)])),
    );
    return BigInt(result.value);
  }
  getAccount(key: string) {
    return this.read(
      "getAccountInfo",
      [address.parse(key), { ...commitment, encoding: "jsonParsed" }],
      context(account.nullable()),
    );
  }
  async owned(key: string, owner: string, executable = false) {
    const result = await this.getAccount(key);
    if (
      !result.value ||
      result.value.owner !== owner ||
      result.value.executable !== executable
    )
      throw blocked("Account missing or unexpected owner/executable flag");
    return { ...result, value: result.value };
  }
  tokens(wallet: string, mint: string) {
    return this.read(
      "getTokenAccountsByOwner",
      [
        address.parse(wallet),
        { mint: address.parse(mint) },
        { ...commitment, encoding: "jsonParsed" },
      ],
      context(z.array(z.object({ pubkey: address, account }))),
    );
  }
  statuses(signature: string) {
    if (!/^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(signature))
      throw invalid("Invalid signature");
    return this.read(
      "getSignatureStatuses",
      [[signature], { searchTransactionHistory: true }],
      context(
        z.tuple([
          z
            .object({
              slot: safe,
              err: chainError,
              confirmationStatus: z
                .enum(["processed", "confirmed", "finalized"])
                .nullable(),
            })
            .nullable(),
        ]),
      ),
    );
  }
  async observeAfterTimeout(signature: string) {
    return Promise.all(
      this.upstreams.map(async (provider) => {
        const reader = new Rpc([provider], this.transport, this.timeoutMs);
        try {
          const observation = await reader.statuses(signature);
          return { provider: provider.name, available: true, observation };
        } catch (error) {
          if (error instanceof ApiError && error.code === "INVALID_INPUT")
            throw error;
          return {
            provider: provider.name,
            available: false,
            observation: null,
          };
        }
      }),
    );
  }
  async absentSince(
    sig: string | null,
    wallet: string,
    firstSlot: number,
    lastHeight: number,
    blockhash: string,
  ) {
    if (
      !["OrbitFlare", "Helius"].every((name) =>
        this.upstreams.some((p) => p.name === name),
      )
    )
      return false;
    const proofs = await Promise.all(
      this.upstreams.map(async (p) => {
        try {
          const slot = await this.verify(p);
          const height = safe.parse(
            await this.call(p, "getBlockHeight", [commitment]),
          );
          const firstAvailable = safe.parse(
            await this.call(p, "getFirstAvailableBlock"),
          );
          if (height <= lastHeight || firstAvailable > firstSlot) return null;
          const validity = context(z.boolean()).parse(
            await this.call(p, "isBlockhashValid", [
              blockhash,
              { ...commitment, minContextSlot: slot },
            ]),
          );
          if (validity.value || validity.context.slot < slot) return null;
          const history = z
            .array(z.object({ signature: signatureSchema, slot: safe }))
            .max(256)
            .parse(
              await this.call(p, "getSignaturesForAddress", [
                wallet,
                { ...commitment, minContextSlot: slot, limit: 256 },
              ]),
            );
          const proof = {
            provider: p.name,
            height,
            slot,
            firstAvailable,
            firstSlot,
            lastHeight,
            blockhashValid: validity.value,
            entries: history.length,
            oldestSlot: history.at(-1)?.slot ?? null,
          };
          if (sig === null)
            return history.every((r) => r.slot < firstSlot) ? proof : null;
          const status = await new Rpc(
            [p],
            this.transport,
            this.timeoutMs,
          ).statuses(sig);
          return status.context.slot >= slot &&
            status.value[0] === null &&
            history.every((r) => r.signature !== sig) &&
            (history.length < 256 || history.at(-1)!.slot < firstSlot)
            ? proof
            : null;
        } catch {
          return false;
        }
      }),
    );
    return proofs.every(Boolean) ? proofs : null;
  }
}
