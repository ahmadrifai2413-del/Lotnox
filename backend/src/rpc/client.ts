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
  name: "OrbitFlare" | "public-devnet";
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
  return list;
}
export const publicDevnet: Provider = {
  name: "public-devnet",
  url: "https://api.devnet.solana.com",
};
export function runtimeRpc(c: Config, transport?: Transport) {
  const sponsors = providers(c);
  return new Rpc(
    sponsors,
    transport,
    undefined,
    c.MODE === "devnet" && sponsors.length ? publicDevnet : undefined,
  );
}
export const account = z.object({
  owner: address,
  executable: z.boolean(),
  data: z.unknown(),
});
const context = <T extends z.ZodType>(value: T) =>
  z.object({ context: z.object({ slot: safe }), value });
const statusParams = (signature: string, history = true) => [
  [signature],
  { searchTransactionHistory: history },
];
const statusResult = context(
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
);
export class Rpc {
  constructor(
    private readonly upstreams: Provider[],
    private readonly transport: Transport = httpTransport,
    private readonly timeoutMs = 4000,
    private readonly independent?: Provider,
  ) {}
  private witnesses() {
    const primary = this.upstreams.find((p) => p.name === "OrbitFlare");
    const witness =
      this.independent ??
      this.upstreams.find((p) => p.name === "public-devnet");
    return primary && witness && primary.url !== witness.url
      ? [primary, witness]
      : this.upstreams.slice(0, 1);
  }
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
    const [health, finalizedSlot] = await Promise.all([
      this.call(p, "getHealth"),
      this.call(p, "getSlot", [commitment]),
    ]);
    if (health !== "ok") throw rpcError();
    const slot = safe.parse(finalizedSlot);
    const ts = safe.parse(await this.call(p, "getBlockTime", [slot]));
    if (Math.abs(Date.now() / 1000 - ts) > 180) throw rpcError();
    return { slot, time: ts };
  }
  async health() {
    return Promise.all(
      this.upstreams.map(async (p) => {
        try {
          return {
            provider: p.name,
            healthy: true,
            slot: (await this.verify(p)).slot,
          };
        } catch {
          return { provider: p.name, healthy: false, slot: null };
        }
      }),
    );
  }
  private async withVerifiedProvider<T>(
    read: (
      provider: Provider,
      verified: { slot: number; time: number },
    ) => Promise<T>,
    tryNextOnNull = false,
    upstreams = this.upstreams,
  ): Promise<T> {
    if (!upstreams.length) throw blocked("Configure a Devnet RPC provider");
    let failure: ApiError = rpcError();
    let empty: { value: T } | undefined;
    for (const p of upstreams) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const value = await read(p, await this.verify(p));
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
  private read<T>(
    method: Method,
    params: unknown[],
    schema: z.ZodType<T>,
    tryNextOnNull = false,
    upstreams = this.upstreams,
  ) {
    return this.withVerifiedProvider(
      async (p) => schema.parse(await this.call(p, method, params)),
      tryNextOnNull,
      upstreams,
    );
  }
  chainTime() {
    return this.withVerifiedProvider(
      async (_provider, verified) => verified.time,
    );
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
      this.witnesses(),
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
    if (!signatureSchema.safeParse(signature).success)
      throw invalid("Invalid signature");
    return this.read(
      "getSignatureStatuses",
      statusParams(signature),
      statusResult,
    );
  }
  async observeAfterTimeout(signature: string) {
    if (!signatureSchema.safeParse(signature).success)
      throw invalid("Invalid signature");
    return Promise.all(
      this.witnesses().map(async (provider) => {
        try {
          const observation = await this.withVerifiedProvider(
            async (p, { slot }) => {
              const status = async (history: boolean) => {
                const result = statusResult.parse(
                  await this.call(
                    p,
                    "getSignatureStatuses",
                    statusParams(signature, history),
                  ),
                );
                if (result.context.slot < slot) throw rpcError();
                return result;
              };
              try {
                return await status(true);
              } catch {
                // The recent cache can establish a positive observation only.
                const recent = await status(false);
                if (recent.value[0] === null) throw rpcError();
                return recent;
              }
            },
            false,
            [provider],
          );
          return { provider: provider.name, available: true, observation };
        } catch {
          return {
            provider: provider.name,
            available: false,
            observation: null,
          };
        }
      }),
    );
  }
  async independentlyAbsent(signature: string) {
    const reports = await this.observeAfterTimeout(signature);
    return (
      reports.length === 2 &&
      reports[0]?.provider === "OrbitFlare" &&
      reports[1]?.provider === "public-devnet" &&
      reports.every(
        (report) => report.available && report.observation?.value[0] === null,
      )
    );
  }
  async absentSince(
    sig: string | null,
    wallet: string,
    firstSlot: number,
    lastHeight: number,
    blockhash: string,
  ) {
    const witnesses = this.witnesses();
    if (witnesses.length !== 2) return null;
    const proofs = await Promise.all(
      witnesses.map(async (p) => {
        try {
          const { slot } = await this.verify(p);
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
