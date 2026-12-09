import { describe, expect, it, vi } from "vitest";
import {
  Keypair,
  Transaction,
  PublicKey,
  SystemProgram,
} from "@solana/web3.js";
import { utils } from "@anchor-lang/core";
import { bn } from "@pm-amm/sdk";
import {
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Rpc } from "../src/rpc/client";
import { inspectWalletFunding } from "../src/prediction/adapter";
import {
  expiry,
  freeze,
  hash,
  identity,
  evaluate,
  resolve,
} from "../src/prediction/specification";
import {
  MarketLifecycle,
  units,
  winningBalance,
  verifyQuote,
  collateral,
  type Preview,
} from "../src/prediction/lifecycle";
import { manifest } from "../src/prediction/manifest";
import { buyFill } from "../src/prediction/simulation";
import { PredictionStore } from "../src/transaction/prediction-store";
import { reconcile, deltas } from "../src/transaction/reconcile";
import { fixtureQuote } from "../src/prediction/fixtures";
const pub = (n: number) =>
  Keypair.fromSeed(new Uint8Array(32).fill(n)).publicKey;
const resolver = pub(1),
  trader = pub(2),
  lp = pub(3),
  now = 1800000000;
const spec = freeze(now, resolver.toBase58());
const rpc = () => new Rpc([]);
it("counts only usable associated mUSDC toward the funding gate", async () => {
  const wallet = trader.toBase58();
  const associated = getAssociatedTokenAddressSync(
    new PublicKey(manifest.collateralMint),
    trader,
  ).toBase58();
  const token = (pubkey: string, amount: string, state: string) => ({
    pubkey,
    account: {
      owner: manifest.tokenProgram,
      executable: false,
      data: {
        parsed: {
          type: "account",
          info: {
            owner: wallet,
            mint: manifest.collateralMint,
            state,
            tokenAmount: { amount, decimals: 6 },
          },
        },
      },
    },
  });
  const tokens = vi.fn<Rpc["tokens"]>();
  const getAccount = vi.fn<Rpc["getAccount"]>();
  const funding = (all = false) =>
    inspectWalletFunding(
      { balance: async () => 100000000n, getAccount, tokens },
      wallet,
      100000000n,
      10000000n,
      all,
    );
  const other = token(lp.toBase58(), "50000000", "initialized");
  getAccount.mockResolvedValue({
    context: { slot: 1 },
    value: token(associated, "10000000", "frozen").account,
  });
  tokens.mockResolvedValue({
    context: { slot: 1 },
    value: [other, token(associated, "10000000", "frozen")],
  });
  expect(await funding(true)).toMatchObject({
    mUsdcAtoms: "60000000",
    availableMusdcAtoms: "0",
    funded: false,
  });
  getAccount.mockResolvedValue({
    context: { slot: 1 },
    value: token(associated, "9000000", "initialized").account,
  });
  tokens.mockResolvedValue({
    context: { slot: 1 },
    value: [other, token(associated, "9000000", "initialized")],
  });
  expect(await funding(true)).toMatchObject({
    mUsdcAtoms: "59000000",
    availableMusdcAtoms: "9000000",
    funded: false,
  });
  getAccount.mockResolvedValue({
    context: { slot: 1 },
    value: token(associated, "10000000", "initialized").account,
  });
  tokens.mockReset().mockRejectedValue(Error("index unavailable"));
  expect(await funding()).toMatchObject({
    mUsdcAtoms: null,
    associatedAccount: associated,
    availableMusdcAtoms: "10000000",
    funded: true,
  });
  expect(getAccount).toHaveBeenLastCalledWith(associated);
  expect(tokens).not.toHaveBeenCalled();
});
it("rejects expiry at the strict boundary, permits buffered expiry", () => {
  expect(() => expiry(now, now + 300)).toThrow();
  expect(() => expiry(now, now + 299)).toThrow();
  expect(() => expiry(now, now + 600)).not.toThrow();
});
it.each([
  ["3800000", "NO"],
  ["3799999", "NO"],
  ["3800001", "YES"],
])("resolves %s with exact comparison", (price, outcome) => {
  const observations = spec.required.map((timestamp) => ({
    timestamp,
    priceAtoms: price,
  }));
  expect(
    evaluate(spec.required, observations, hash(observations)).outcome,
  ).toBe(outcome);
});
it("compares exact rational mean even when displayed mean rounds to threshold", () => {
  const obs = spec.required.map((timestamp, i) => ({
    timestamp,
    priceAtoms: i ? "3800000" : "3800001",
  }));
  const result = evaluate(spec.required, obs, hash(obs));
  expect(result.average.atoms).toBe("3800000");
  expect(result.outcome).toBe("YES");
});
it("fails closed on missing, repeated, tampered and unordered samples", () => {
  for (const obs of [
    spec.observations.slice(1),
    [spec.observations[0]!, spec.observations[0]!, spec.observations[2]!],
    [...spec.observations].reverse(),
  ])
    expect(() => evaluate(spec.required, obs, hash(obs))).toThrow();
  expect(() =>
    evaluate(spec.required, spec.observations, "0".repeat(64)),
  ).toThrow("hash");
  expect(identity(spec).name.length).toBeLessThanOrEqual(64);
  expect(
    identity({ ...spec, resolver: trader.toBase58() }).market.equals(
      identity(spec).market,
    ),
  ).toBe(false);
});
it("checks authority, time and prior resolution", () => {
  expect(() => resolve(spec, now + 610, trader.toBase58(), false)).toThrow(
    "Unauthorized",
  );
  expect(() => resolve(spec, now, resolver.toBase58(), false)).toThrow("open");
  expect(() => resolve(spec, now + 610, resolver.toBase58(), true)).toThrow(
    "already",
  );
  expect(resolve(spec, now + 610, resolver.toBase58(), false).outcome).toBe(
    "YES",
  );
});
it("enforces positive u64 bounds and exact amounts above Number precision", () => {
  expect(units("9007199254740993")).toBe(9007199254740993n);
  for (const s of ["0", "01", "1e9", "18446744073709551616"])
    expect(() => units(s)).toThrow();
});
it("requires resolved winning tokens and rejects repeated empty claims", () => {
  expect(() => winningBalance(null, 1n, 0n)).toThrow();
  expect(() => winningBalance("NO", 1n, 0n)).toThrow();
  expect(winningBalance("YES", 9007199254740993n, 0n)).toBe(9007199254740993n);
});
it("rejects mock, expired and wrong-wallet quotes", () => {
  const q = {
    ...fixtureQuote,
    spend: collateral(10000000n),
    source: "venue" as const,
  };
  expect(() => verifyQuote(fixtureQuote, trader.toBase58(), now)).toThrow();
  expect(() => verifyQuote(q, q.wallet, now)).toThrow("new quote");
  expect(() => verifyQuote(q, trader.toBase58(), 0)).toThrow("binding");
});
function engine(marketSpec = spec) {
  const chain = rpc(),
    desk = new MarketLifecycle(chain, marketSpec);
  vi.spyOn(chain, "blockhash").mockResolvedValue({
    context: { slot: 10 },
    value: { blockhash: lp.toBase58(), lastValidBlockHeight: 20 },
  });
  vi.spyOn(chain, "chainTime").mockResolvedValue(now);
  vi.spyOn(chain, "feeForMessage").mockResolvedValue(5000n);
  vi.spyOn(chain, "balance").mockResolvedValue(1000000n);
  vi.spyOn(chain, "simulateUnsigned").mockResolvedValue({
    context: { slot: 10 },
    value: { err: null, innerInstructions: [] },
  });
  return { desk, chain };
}
const ix = (type: string, info: Record<string, string>) => ({
  programId: TOKEN_PROGRAM_ID.toBase58(),
  parsed: { type, info },
});
describe("pinned SDK integration with injected Devnet responses", () => {
  it("constructs unsigned create, deposit and resolution messages for separate authorities", async () => {
    const { desk, chain } = engine();
    vi.spyOn(chain, "getAccount").mockResolvedValue({
      context: { slot: 10 },
      value: null,
    });
    const create = await desk.create();
    expect(create.transaction.requiredSigners).toEqual([resolver.toBase58()]);
    expect(
      Transaction.from(
        Buffer.from(create.transaction.transactionBase64, "base64"),
      ).signature,
    ).toBeNull();
    vi.spyOn(desk, "openPool").mockResolvedValue(
      {} as Awaited<ReturnType<typeof desk.inspect>>,
    );
    vi.spyOn(desk, "token").mockResolvedValue({ atoms: 60000000n, slot: 10 });
    expect((await desk.fund(lp.toBase58(), "50000000")).signer).toBe(
      lp.toBase58(),
    );
    vi.spyOn(desk, "pool").mockResolvedValue({
      state: { resolved: false },
      slot: 10,
    } as Awaited<ReturnType<typeof desk.pool>>);
    vi.mocked(chain.chainTime).mockResolvedValue(now + 601);
    expect((await desk.resolution(resolver.toBase58())).expected.outcome).toBe(
      "YES",
    );
  });
  it("decodes a real SDK binary layout and rejects a substituted market", async () => {
    const { desk, chain } = engine();
    const zero = bn(0);
    const name = Buffer.alloc(64);
    name.write(desk.identity.name);
    const state = {
      authority: resolver,
      marketId: bn(desk.identity.id),
      collateralMint: new PublicKey(manifest.collateralMint),
      yesMint: desk.yes,
      noMint: desk.no,
      vault: desk.vault,
      startTs: bn(now),
      endTs: bn(now + 600),
      lZero: zero,
      reserveYes: zero,
      reserveNo: zero,
      lastAccrualTs: bn(now),
      cumYesPerShare: zero,
      cumNoPerShare: zero,
      totalYesDistributed: zero,
      totalNoDistributed: zero,
      totalLpShares: zero,
      resolved: false,
      winningSide: 0,
      bump: 255,
      name: [...name],
      initialPriceBps: 5000,
      group: PublicKey.default,
      unclaimedExcessYes: zero,
      unclaimedExcessNo: zero,
    };
    const blob = async (authority: PublicKey) => ({
      context: { slot: 10 },
      value: {
        owner: manifest.programId,
        executable: false,
        data: [
          (
            await desk.sdk.program.coder.accounts.encode("market", {
              ...state,
              authority,
            })
          ).toString("base64"),
          "base64",
        ],
      },
    });
    const read = vi
      .spyOn(chain, "getAccount")
      .mockResolvedValue(await blob(resolver));
    expect((await desk.pool()).state.authority.equals(resolver)).toBe(true);
    read.mockResolvedValue(await blob(trader));
    await expect(desk.pool()).rejects.toThrow("differ");
  });
  it.each([
    ["YES", "parsed", "official"],
    ["NO", "parsed", "official"],
    ["YES", "addressed", "official"],
    ["NO", "addressed", "official"],
    ["YES", "addressed", "demo"],
    ["NO", "addressed", "demo"],
  ] as const)(
    "quotes and prepares %s using %s simulation token CPI amounts with %s collateral",
    async (side, encoding, asset) => {
      const marketSpec =
        asset === "demo"
          ? freeze(now, spec.resolver, 600, pub(25).toBase58())
          : spec;
      const { desk, chain } = engine(marketSpec);
      vi.spyOn(desk, "openPool").mockResolvedValue(
        {} as Awaited<ReturnType<typeof desk.inspect>>,
      );
      vi.spyOn(desk, "token").mockResolvedValue({ atoms: 10000001n, slot: 10 });
      const mint = desk.collateralMint,
        key = side === "YES" ? desk.yes : desk.no,
        ata = (m: PublicKey, w: PublicKey) =>
          getAssociatedTokenAddressSync(m, w).toBase58(),
        input = ata(mint, trader);
      const inner = [
        ix("transfer", {
          source: input,
          destination: desk.vault.toBase58(),
          amount: "9800001",
        }),
        ix("transfer", {
          source: input,
          destination: desk.collateralAsset.daoTokenAccount,
          amount: "100000",
        }),
        ix("transfer", {
          source: input,
          destination: ata(mint, resolver),
          amount: "100000",
        }),
        ix("mintTo", {
          mint: key.toBase58(),
          account: ata(key, trader),
          amount: "12000001",
        }),
      ];
      const instructions =
        encoding === "parsed"
          ? inner
          : [
              {
                programId: SystemProgram.programId.toBase58(),
                accounts: [trader.toBase58()],
                data: "",
                stackHeight: 2,
              },
              ...inner.map(({ programId, parsed: { type, info } }) => {
                const mintTo = type === "mintTo";
                const data = Buffer.alloc(9);
                data[0] = mintTo ? 7 : 3;
                data.writeBigUInt64LE(BigInt(info.amount!), 1);
                return {
                  programId,
                  accounts: mintTo
                    ? [info.mint, info.account]
                    : [info.source, info.destination],
                  data: utils.bytes.bs58.encode(data),
                  stackHeight: 2,
                };
              }),
            ];
      vi.mocked(chain.simulateUnsigned).mockImplementation(async (bytes) => ({
        context: { slot: 10 },
        value: {
          err: null,
          innerInstructions: [
            {
              index:
                Transaction.from(Buffer.from(bytes, "base64")).instructions
                  .length - 1,
              instructions,
            },
          ],
        },
      }));
      using clock = vi.spyOn(Date, "now").mockReturnValue((now + 24) * 1000);
      const q = await desk.quote({
        marketId: manifest.marketId,
        wallet: trader.toBase58(),
        outcome: side,
        spend: desk.collateralAmount(10000001n),
        slippageBps: 100,
      });
      expect(q.fee?.atoms).toBe("200000");
      expect(q.fee?.symbol).toBe(asset === "demo" ? "LOTNOX-TEST" : "mUSDC");
      if (asset === "demo") {
        expect(desk.identity.market.equals(identity(spec).market)).toBe(false);
        await expect(
          desk.quote({
            marketId: manifest.marketId,
            wallet: q.wallet,
            outcome: q.outcome,
            spend: collateral(10000001n),
            slippageBps: q.slippageBps,
          }),
        ).rejects.toThrow("Invalid collateral");
        expect(() =>
          verifyQuote(
            { ...q, spend: collateral(10000001n) },
            q.wallet,
            now,
            desk.collateralAsset,
          ),
        ).toThrow("binding");
      }
      expect(q.totalDebit).toEqual(q.spend);
      expect(q.minOut.atoms).toBe("11880000");
      expect(q.expiresAt).toBe(new Date((now + 54) * 1000).toISOString());
      const p = await desk.purchase(q, q.wallet);
      const tx = Transaction.from(
        Buffer.from(p.transaction.transactionBase64, "base64"),
      );
      expect(tx.signature).toBeNull();
      expect(
        tx.instructions
          .at(-1)
          ?.data.readBigUInt64LE(tx.instructions.at(-1)!.data.length - 8),
      ).toBe(11880000n);
      clock.mockReturnValue((now + 54) * 1000);
      await expect(desk.purchase(q, q.wallet)).rejects.toMatchObject({
        code: "QUOTE_EXPIRED",
      });
      instructions.pop();
      await expect(desk.quote(q)).rejects.toThrow();
      expect(() =>
        buyFill(
          [],
          tx,
          { input, output: "x", mint: "x", vault: "x", dao: "x", creator: "x" },
          1n,
        ),
      ).toThrow();
    },
  );
  it("checks collateral before an unsigned purchase", async () => {
    const { desk } = engine();
    vi.spyOn(desk, "token").mockResolvedValue({ atoms: 1n, slot: 10 });
    await expect(desk.sufficient(trader, 2n)).rejects.toMatchObject({
      code: "INSUFFICIENT_COLLATERAL",
    });
  });
  it("does not count frozen collateral toward a purchase or LP deposit", async () => {
    const { desk, chain } = engine();
    const mint = new PublicKey(manifest.collateralMint);
    const account = (state: string) => ({
      owner: TOKEN_PROGRAM_ID.toBase58(),
      executable: false,
      data: {
        parsed: {
          type: "account",
          info: {
            owner: trader.toBase58(),
            mint: mint.toBase58(),
            state,
            tokenAmount: { amount: "10000000", decimals: 6 },
          },
        },
      },
    });
    const getAccount = vi.spyOn(chain, "getAccount").mockResolvedValue({
      context: { slot: 10 },
      value: account("frozen"),
    });
    await expect(desk.sufficient(trader, 10000000n)).rejects.toMatchObject({
      code: "INSUFFICIENT_COLLATERAL",
    });
    expect(await desk.token(trader, mint)).toEqual({
      atoms: 10000000n,
      slot: 10,
    });
    getAccount.mockResolvedValue({
      context: { slot: 11 },
      value: account("initialized"),
    });
    await expect(desk.sufficient(trader, 10000000n)).resolves.toBeUndefined();
  });
  it("builds unsigned claim only for a holder of the winning side", async () => {
    const { desk } = engine();
    const pos = {
      marketId: manifest.marketId,
      wallet: trader.toBase58(),
      yesBalance: { ...collateral(7n), mint: desk.yes.toBase58() },
      noBalance: collateral(0n),
      claimable: collateral(7n),
      outcome: "YES" as const,
      observedSlot: 10,
      source: "venue" as const,
    };
    const p = vi.spyOn(desk, "position").mockResolvedValue(pos);
    expect((await desk.claim(pos.wallet)).expected.claimable).toBe("7");
    p.mockResolvedValue({ ...pos, yesBalance: collateral(0n) });
    await expect(desk.claim(pos.wallet)).rejects.toThrow("no winning");
  });
});
it("deduplicates request and signature, retaining unknown across timeout", async () => {
  const store = new PredictionStore(":memory:"),
    { chain, desk } = engine();
  try {
    const build = vi.fn(
      async () =>
        ({
          operation: "buy",
          market: desk.identity.market.toBase58(),
        }) as Preview,
    );
    const a = await store.prepare("r", "id", { n: 1 }, build);
    expect((await store.prepare("r", "id", { n: 1 }, build)).id).toBe(a.id);
    await expect(store.prepare("r", "id", { n: 2 }, build)).rejects.toThrow(
      "different",
    );
    store.reserve(a.id, "1".repeat(64));
    expect(() => store.reserve(a.id, "1".repeat(64))).toThrow();
    vi.spyOn(chain, "observeAfterTimeout").mockResolvedValue([]);
    expect((await reconcile(a.id, store, chain, desk)).status).toBe("unknown");
    await expect(store.prepare("r", "new", {}, build)).rejects.toThrow(
      "Reconcile",
    );
    expect(build).toHaveBeenCalledTimes(1);
  } finally {
    store.close();
  }
});
it("records exact transaction-attributed balance deltas", () => {
  const bal = (amount: string) => ({
    accountIndex: 0,
    mint: manifest.collateralMint,
    owner: trader.toBase58(),
    uiTokenAmount: { amount, decimals: 6 },
  });
  expect(
    deltas(
      [bal("9007199254740993")],
      [bal("9007199254740994")],
      trader.toBase58(),
    )[manifest.collateralMint]?.delta,
  ).toBe("1");
});
