import { it, expect, vi } from "vitest";
import {
  Rpc,
  GENESIS,
  runtimeRpc,
  publicDevnet,
  type Transport,
  type Provider,
} from "../src/rpc/client";
import { fixtureQuote } from "../src/prediction/fixtures";
import { manifest } from "../src/prediction/manifest";
import { PredictDevnet } from "../src/prediction/adapter";
const primary: Provider = { name: "OrbitFlare", url: "primary" },
  secondary: Provider = { name: "public-devnet", url: "secondary" };
it("checks the identical signature on both providers after a timeout", async () => {
  const t = vi.fn(ok);
  const signature = "1".repeat(64);
  const observations = await new Rpc(
    [primary, secondary],
    t,
  ).observeAfterTimeout(signature);
  expect(observations.every((row) => row.available)).toBe(true);
  expect(
    t.mock.calls
      .filter((c) => c[1] === "getSignatureStatuses")
      .map((c) => [c[0], c[2]]),
  ).toEqual(
    ["primary", "secondary"].map((url) => [
      url,
      [[signature], { searchTransactionHistory: true }],
    ]),
  );
  expect(t.mock.calls.some((c) => c[1] === "getLatestBlockhash")).toBe(false);
});
const ok: Transport = async (_, method) =>
  ({
    getFeeForMessage: null,
    getSignaturesForAddress: [],
    getFirstAvailableBlock: 0,
    isBlockhashValid: { context: { slot: 42 }, value: false },
    simulateTransaction: null,
    getTransaction: null,
    sendTransaction: null,
    getGenesisHash: GENESIS,
    getHealth: "ok",
    getSlot: 42,
    getBlockTime: Math.floor(Date.now() / 1000),
    getBalance: { context: { slot: 42 }, value: "18446744073709551615" },
    getAccountInfo: {
      context: { slot: 42 },
      value: { owner: fixtureQuote.wallet, executable: false, data: {} },
    },
    getBlockHeight: 33,
    getLatestBlockhash: {
      context: { slot: 42 },
      value: { blockhash: fixtureQuote.wallet, lastValidBlockHeight: 50 },
    },
    getSignatureStatuses: { context: { slot: 42 }, value: [null] },
    getTokenAccountsByOwner: { context: { slot: 42 }, value: [] },
  })[method];
it("aborts timed out primary and verifies secondary before reading", async () => {
  let aborts = 0;
  const t = vi.fn<Transport>((url, m, p, s) =>
    url === "primary"
      ? new Promise((_, reject) =>
          s.addEventListener("abort", () => {
            aborts++;
            reject(Error("timeout"));
          }),
        )
      : ok(url, m, p, s),
  );
  const rpc = new Rpc([primary, secondary], t, 10);
  expect(await rpc.balance(fixtureQuote.wallet)).toBe(18446744073709551615n);
  expect(aborts).toBe(2);
  expect(
    t.mock.calls.filter((c) => c[0] === "secondary").map((c) => c[1]),
  ).toEqual([
    "getGenesisHash",
    "getHealth",
    "getSlot",
    "getBlockTime",
    "getBalance",
  ]);
});
it("rejects foreign genesis before account lookup", async () => {
  const t = vi.fn<Transport>(async () => "foreign");
  await expect(
    new Rpc([primary], t).getAccount(manifest.programId),
  ).rejects.toMatchObject({ code: "INTEGRATION_BLOCKED" });
  expect(t).toHaveBeenCalledTimes(1);
});
it("suppresses sensitive upstream failures and bounds retries", async () => {
  const t = vi.fn<Transport>(async () => {
    throw Error("https://secret.example/key");
  });
  await expect(new Rpc([primary], t).height()).rejects.toMatchObject({
    code: "RPC_UNAVAILABLE",
    retryable: true,
    message: "Devnet RPC read unavailable",
  });
  expect(t).toHaveBeenCalledTimes(2);
});
it("keeps submission on the primary and returns a retryable error when it is unreachable", async () => {
  const transport = vi.fn<Transport>(async (url, method, params, signal) => {
    if (url === primary.url) throw Error("private RPC URL");
    return ok(url, method, params, signal);
  });
  await expect(
    new Rpc([primary, secondary], transport).primaryReady(),
  ).rejects.toMatchObject({
    code: "RPC_UNAVAILABLE",
    retryable: true,
    message: "Devnet RPC read unavailable",
  });
  expect(transport.mock.calls.map(([url, method]) => [url, method])).toEqual([
    ["primary", "getGenesisHash"],
  ]);
});
it("rejects unexpected account ownership or executable flag", async () => {
  const rpc = new Rpc([primary], ok);
  await expect(
    rpc.owned(manifest.programId, manifest.programOwner, true),
  ).rejects.toMatchObject({ code: "INTEGRATION_BLOCKED" });
  await expect(new PredictDevnet(rpc).verifyDeployment()).rejects.toMatchObject(
    { code: "INTEGRATION_BLOCKED" },
  );
});
it("rejects a stale node", async () => {
  const rpc = new Rpc([primary], (u, m, p, s) =>
    m === "getBlockTime" ? Promise.resolve(1) : ok(u, m, p, s),
  );
  expect(await rpc.health()).toEqual([
    { provider: primary.name, healthy: false, slot: null },
  ]);
});
it("uses public Devnet for independent evidence only with a configured sponsor", async () => {
  const transport = vi.fn(ok);
  const rpc = runtimeRpc(
    {
      MODE: "devnet",
      NETWORK: "devnet",
      PORT: 4000,
      FRONTEND_ORIGIN: "http://localhost:3000",
      PREDICTION_RUN_DIR: ".lotnox/prediction",
      ORBITFLARE_URL: primary.url,
      PERP_ADAPTER_ENTRY: undefined,
    },
    transport,
  );
  await rpc.balance(fixtureQuote.wallet);
  expect(transport.mock.calls.every(([url]) => url === primary.url)).toBe(true);
  expect(await rpc.independentlyAbsent("1".repeat(64))).toBe(true);
  expect(
    transport.mock.calls
      .filter(([url]) => url === publicDevnet.url)
      .map(([, method]) => method),
  ).toContain("getSignatureStatuses");
  await expect(rpc.sendApprovedBytes("bytes")).rejects.toMatchObject({
    code: "RPC_UNAVAILABLE",
  });
  expect(
    transport.mock.calls
      .filter(([, method]) => method === "sendTransaction")
      .map(([url]) => url),
  ).toEqual([primary.url]);
});
it("keeps the original intent uncertain with an absent, stale or duplicate verifier", async () => {
  const signature = "1".repeat(64);
  const transport: Transport = (url, method, params, signal) =>
    url === secondary.url && method === "getSignatureStatuses"
      ? Promise.resolve({ context: { slot: 41 }, value: [null] })
      : ok(url, method, params, signal);
  for (const rpc of [
    new Rpc([primary], ok),
    new Rpc([primary], ok, undefined, { ...secondary, url: primary.url }),
    new Rpc([primary], transport, undefined, secondary),
  ]) {
    expect(await rpc.independentlyAbsent(signature)).toBe(false);
    expect(
      await rpc.absentSince(
        signature,
        fixtureQuote.wallet,
        40,
        32,
        fixtureQuote.wallet,
      ),
    ).toBeFalsy();
  }
});
it("reads block context and preserves absent signature status", async () => {
  const rpc = new Rpc([primary], ok);
  expect(await rpc.height()).toBe(33);
  expect(await rpc.slot()).toBe(42);
  expect((await rpc.blockhash()).value.lastValidBlockHeight).toBe(50);
  expect((await rpc.statuses("1".repeat(64))).value).toEqual([null]);
});

it("uses the verified finalized timestamp without a second slot or block-time lookup", async () => {
  const t = vi.fn(ok);
  const chain = new Rpc([primary], t);
  expect(await chain.chainTime()).toBeGreaterThan(0);
  expect(t.mock.calls.map(([, method]) => method)).toEqual([
    "getGenesisHash",
    "getHealth",
    "getSlot",
    "getBlockTime",
  ]);
});

it("uses recent status for positive evidence only when transaction history is unavailable", async () => {
  const sig = "1".repeat(64);
  const finalized = { slot: 41, err: null, confirmationStatus: "finalized" };
  const rpc = (seen: boolean) =>
    new Rpc(
      [primary],
      (url, method, params, signal) => {
        if (url !== primary.url || method !== "getSignatureStatuses")
          return ok(url, method, params, signal);
        if (
          (params[1] as { searchTransactionHistory: boolean })
            .searchTransactionHistory
        )
          throw Error("history unavailable");
        return Promise.resolve({
          context: { slot: 42 },
          value: [seen ? finalized : null],
        });
      },
      undefined,
      secondary,
    );
  expect((await rpc(true).observeAfterTimeout(sig))[0]).toMatchObject({
    available: true,
    observation: { value: [finalized] },
  });
  expect((await rpc(false).observeAfterTimeout(sig))[0]).toMatchObject({
    available: false,
  });
  expect(await rpc(false).independentlyAbsent(sig)).toBe(false);
});
