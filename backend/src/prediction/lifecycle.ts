import { randomUUID } from "node:crypto";
import {
  PmAmmClient,
  decodeName,
  type MarketAccount,
  PROTOCOL_DAO,
} from "@pm-amm/sdk";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
} from "@solana/spl-token";
import { z } from "zod";
import { Rpc } from "../rpc/client";
import { ApiError, blocked, invalid } from "../api/errors";
import {
  PredictionQuoteRequestSchema,
  PredictionQuoteSchema,
  type PredictionQuoteRequest,
  type PredictionQuote,
  type PredictionPosition,
  type PredictionMarket,
  type UnsignedTransaction,
} from "../api/contracts";
import { minAfterSlippage } from "../calculator/rounding";
import {
  manifest as m,
  officialCollateral,
  predictionCollateral,
  type PredictionCollateral,
} from "./manifest";
import { PredictDevnet, tokenData } from "./adapter";
import { identity, expiry, resolve, utc, type Spec } from "./specification";
import { buyFill } from "./simulation";

const pk = (s: string) => new PublicKey(s);
const ata = (token: PublicKey, owner: PublicKey) =>
  getAssociatedTokenAddressSync(token, owner, true);
const amount = (n: bigint, key: PublicKey, symbol: string) => ({
  atoms: n.toString(),
  decimals: 6,
  mint: key.toBase58(),
  symbol,
});
export const collateral = (n: bigint) =>
  amount(n, pk(officialCollateral.mint), officialCollateral.symbol);
export type Operation = "create" | "fund" | "buy" | "resolve" | "claim";
export interface Preview {
  operation: Operation;
  signer: string;
  network: "devnet";
  program: string;
  market: string;
  changes: string;
  feeLamports: string;
  requiredMusdcAtoms: string;
  transaction: UnsignedTransaction;
  expiresAt: string;
  expected: { outcome?: "YES" | "NO"; minOut?: string; claimable?: string };
}
export interface H100PredictionAdapter
  extends Pick<PredictDevnet, "verifyDeployment"> {
  inspect(): Promise<PredictionMarket>;
  position(wallet: string): Promise<PredictionPosition>;
  quote(request: PredictionQuoteRequest): Promise<PredictionQuote>;
  purchase(quote: PredictionQuote, wallet: string): Promise<Preview>;
  claim(wallet: string): Promise<Preview>;
}
export const units = (s: string) => {
  if (!/^[1-9]\d{0,19}$/.test(s) || BigInt(s) > 18446744073709551615n)
    throw invalid("Amount outside positive u64 range");
  return BigInt(s);
};
export function verifyQuote(
  q: PredictionQuote,
  wallet: string,
  now: number,
  asset: PredictionCollateral = officialCollateral,
) {
  if (
    q.source !== "venue" ||
    q.wallet !== wallet ||
    q.marketId !== m.marketId ||
    q.spend.mint !== asset.mint ||
    q.spend.symbol !== asset.symbol ||
    q.spend.decimals !== 6 ||
    q.totalDebit.atoms !== q.spend.atoms
  )
    throw invalid("Quote binding mismatch");
  if (Date.parse(q.expiresAt) <= now * 1000)
    throw new ApiError("QUOTE_EXPIRED", "Request a new quote", 409);
}
export function winningBalance(
  outcome: "YES" | "NO" | null,
  yes: bigint,
  no: bigint,
) {
  if (!outcome) throw new ApiError("NOT_RESOLVED", "Market unresolved", 409);
  const n = outcome === "YES" ? yes : no;
  if (!n)
    throw new ApiError(
      "UNSUPPORTED",
      "Wallet has no winning tokens to claim",
      409,
    );
  return n;
}
export class MarketLifecycle
  extends PredictDevnet
  implements H100PredictionAdapter
{
  readonly identity;
  readonly sdk;
  readonly yes;
  readonly no;
  readonly vault;
  readonly collateralMint;
  constructor(
    readonly chain: Rpc,
    readonly spec: Spec,
  ) {
    super(chain, predictionCollateral(spec.demoCollateralMint));
    this.collateralMint = pk(this.collateralAsset.mint);
    this.identity = identity(spec);
    // All networking belongs to Rpc. The SDK only encodes, decodes and derives addresses.
    this.sdk = PmAmmClient.readOnly(
      new Connection("https://api.devnet.solana.com", {
        fetch: async () => {
          throw blocked("Unexpected network access from SDK builder");
        },
      }),
      pk(m.programId),
      this.collateralMint,
    );
    this.yes = this.sdk.yesMint(this.identity.market);
    this.no = this.sdk.noMint(this.identity.market);
    this.vault = this.sdk.marketVault(this.identity.market);
  }
  collateralAmount(atoms: bigint) {
    return amount(atoms, this.collateralMint, this.collateralAsset.symbol);
  }
  async pool() {
    const account = await this.chain.owned(
      this.identity.market.toBase58(),
      m.programId,
    );
    const [raw] = z
      .tuple([z.base64(), z.literal("base64")])
      .parse(account.value.data);
    const state = this.sdk.program.coder.accounts.decode<MarketAccount>(
      "market",
      Buffer.from(raw, "base64"),
    );
    if (
      !state.authority.equals(pk(this.spec.resolver)) ||
      !state.collateralMint.equals(this.collateralMint) ||
      !state.yesMint.equals(this.yes) ||
      !state.noMint.equals(this.no) ||
      !state.vault.equals(this.vault) ||
      state.marketId.toString() !== this.identity.id.toString() ||
      state.endTs.toString() !== String(Date.parse(this.spec.endTs) / 1000) ||
      decodeName(state.name) !== this.identity.name ||
      !(state.resolved ? [1, 2] : [0]).includes(state.winningSide)
    )
      throw blocked("Market accounts or frozen rules differ from manifest");
    return { state, slot: account.context.slot };
  }
  async collateralAndOutcomes() {
    const info = z.object({
      parsed: z.object({
        type: z.literal("mint"),
        info: z.object({
          decimals: z.literal(6),
          isInitialized: z.literal(true),
          mintAuthority: z.literal(this.identity.market.toBase58()),
        }),
      }),
    });
    for (const key of [this.yes, this.no])
      info.parse(
        (await this.chain.owned(key.toBase58(), m.tokenProgram)).value.data,
      );
    const vault = await this.chain.owned(this.vault.toBase58(), m.tokenProgram);
    const token = tokenData.parse(vault.value.data).parsed.info;
    if (
      token.owner !== this.identity.market.toBase58() ||
      token.mint !== this.collateralAsset.mint ||
      token.tokenAmount.decimals !== 6
    )
      throw blocked("Invalid pool vault");
    return {
      yesMint: this.yes.toBase58(),
      noMint: this.no.toBase58(),
      decimals: 6,
      vaultAtoms: token.tokenAmount.amount,
    };
  }
  async inspect(): Promise<PredictionMarket> {
    const [{ state }, now] = await Promise.all([
      this.pool(),
      this.chain.chainTime(),
    ]);
    return {
      marketId: m.marketId,
      address: this.identity.market.toBase58(),
      programId: m.programId,
      question: this.spec.question,
      threshold: { atoms: "3800000", scale: 6, unit: "USD/GPU_HOUR" },
      observationStart: this.spec.observationStart,
      observationEnd: this.spec.observationEnd,
      endTs: this.spec.endTs,
      datasetId: this.spec.datasetHash,
      dataKind: "synthetic",
      testLiquidity: true,
      state: state.resolved
        ? "resolved"
        : now * 1000 >= Date.parse(this.spec.endTs)
          ? "awaiting_resolution"
          : "open",
      outcome: state.resolved ? (state.winningSide === 1 ? "YES" : "NO") : null,
      resolver: this.spec.resolver,
      collateralMint: this.collateralAsset.mint,
      collateralDecimals: 6,
      resolution: null,
      rules: this.spec.rule,
      source: "venue",
    };
  }
  async token(wallet: PublicKey, key: PublicKey, requireUsable = false) {
    const res = await this.chain.getAccount(ata(key, wallet).toBase58());
    if (!res.value) return { atoms: 0n, slot: res.context.slot };
    if (res.value.owner !== m.tokenProgram || res.value.executable)
      throw blocked("Invalid token account owner");
    const info = tokenData.parse(res.value.data).parsed.info;
    if (
      info.owner !== wallet.toBase58() ||
      info.mint !== key.toBase58() ||
      info.tokenAmount.decimals !== 6
    )
      throw blocked("Token account metadata mismatch");
    const atoms =
      requireUsable && info.state !== "initialized"
        ? 0n
        : BigInt(info.tokenAmount.amount);
    return { atoms, slot: res.context.slot };
  }
  async position(wallet: string): Promise<PredictionPosition> {
    const [market, yes, no] = await Promise.all([
      this.inspect(),
      this.token(pk(wallet), this.yes),
      this.token(pk(wallet), this.no),
    ]);
    return {
      marketId: m.marketId,
      wallet,
      yesBalance: amount(yes.atoms, this.yes, "YES"),
      noBalance: amount(no.atoms, this.no, "NO"),
      claimable: market.outcome
        ? this.collateralAmount(market.outcome === "YES" ? yes.atoms : no.atoms)
        : null,
      outcome: market.outcome,
      observedSlot: Math.min(yes.slot, no.slot),
      source: "venue",
    };
  }
  async openPool() {
    const market = await this.inspect();
    if (market.state !== "open")
      throw new ApiError("MARKET_CLOSED", "Market is closed", 409);
    return market;
  }
  async sufficient(wallet: PublicKey, n: bigint) {
    if ((await this.token(wallet, this.collateralMint, true)).atoms < n)
      throw new ApiError(
        "INSUFFICIENT_COLLATERAL",
        "Insufficient usable " +
          this.collateralAsset.symbol +
          " in associated account",
        409,
      );
  }
  ensure(payer: PublicKey, owner: PublicKey, key: PublicKey) {
    return createAssociatedTokenAccountIdempotentInstruction(
      payer,
      ata(key, owner),
      owner,
      key,
    );
  }
  async swapIxs(
    wallet: PublicKey,
    side: "YES" | "NO",
    spend: bigint,
    min: bigint,
  ) {
    if (wallet.equals(pk(this.spec.resolver)) || wallet.equals(PROTOCOL_DAO))
      throw invalid("Use a separate trader");
    return [
      this.ensure(wallet, wallet, this.yes),
      this.ensure(wallet, wallet, this.no),
      this.ensure(wallet, pk(this.spec.resolver), this.collateralMint),
      await this.sdk.ix.swap({
        market: this.identity.market,
        signer: wallet,
        direction: side === "YES" ? "usdcToYes" : "usdcToNo",
        amountIn: spend,
        minOutput: min,
        creatorAuthority: pk(this.spec.resolver),
      }),
    ];
  }
  async assemble(payer: PublicKey, ixs: TransactionInstruction[]) {
    const { value } = await this.chain.blockhash();
    const tx = new Transaction({
      feePayer: payer,
      recentBlockhash: value.blockhash,
    }).add(
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1000000 }),
      ...ixs,
    );
    const message = tx.compileMessage();
    if (
      message.header.numRequiredSignatures !== 1 ||
      !message.accountKeys[0]?.equals(payer) ||
      !ixs.at(-1)?.programId.equals(pk(m.programId))
    )
      throw blocked("SDK instruction or signer mismatch");
    const bytes = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");
    const wire: UnsignedTransaction = {
      network: "devnet",
      transactionBase64: bytes,
      format: "legacy",
      ...value,
      requiredSigners: [payer.toBase58()],
      feePayer: payer.toBase58(),
    };
    return { wire, tx };
  }
  async quote(raw: PredictionQuoteRequest): Promise<PredictionQuote> {
    const q = PredictionQuoteRequestSchema.parse(raw);
    if (
      q.marketId !== m.marketId ||
      q.spend.mint !== this.collateralAsset.mint ||
      q.spend.decimals !== 6 ||
      q.spend.symbol !== this.collateralAsset.symbol ||
      q.slippageBps >= 10000
    )
      throw invalid("Invalid collateral, market or slippage");
    await this.openPool();
    const wallet = pk(q.wallet),
      spend = units(q.spend.atoms);
    await this.sufficient(wallet, spend);
    const { wire, tx } = await this.assemble(
      wallet,
      await this.swapIxs(wallet, q.outcome, spend, 0n),
    );
    const simulationStartedAt = Math.floor(Date.now() / 1000);
    const sim = await this.chain.simulateUnsigned(wire.transactionBase64);
    if (sim.value.err !== null) throw blocked("Devnet swap simulation failed");
    const ixs = sim.value.innerInstructions?.find(
      (g) => g.index === tx.instructions.length - 1,
    );
    if (!ixs) throw blocked("No swap CPI evidence");
    const key = q.outcome === "YES" ? this.yes : this.no;
    const fill = buyFill(
      ixs.instructions,
      tx,
      {
        input: ata(this.collateralMint, wallet).toBase58(),
        output: ata(key, wallet).toBase58(),
        mint: key.toBase58(),
        vault: this.vault.toBase58(),
        dao: this.collateralAsset.daoTokenAccount,
        creator: ata(this.collateralMint, pk(this.spec.resolver)).toBase58(),
      },
      spend,
    );
    const min = minAfterSlippage(fill.minted, q.slippageBps);
    if (min <= 0n) throw invalid("Slippage leaves zero minimum output");
    const now = Math.max(
      await this.chain.chainTime(),
      Math.floor(Date.now() / 1000),
    );
    const end = Date.parse(this.spec.endTs) / 1000;
    if (now >= end) throw new ApiError("MARKET_CLOSED", "Market expired", 409);
    const expiry = Math.min(simulationStartedAt + 30, end);
    if (expiry <= now)
      throw new ApiError("QUOTE_EXPIRED", "Request a new quote", 409);
    return PredictionQuoteSchema.parse({
      ...q,
      totalDebit: this.collateralAmount(spend),
      estimatedOut: amount(fill.minted, key, q.outcome),
      minOut: amount(min, key, q.outcome),
      fee: this.collateralAmount(fill.fee),
      feeIncluded: true,
      source: "venue",
      quoteId: randomUUID(),
      expiresAt: utc(expiry),
      warnings: [
        "Simulated against finalized Devnet pool at slot " +
          sim.context.slot +
          "; synthetic H100 observations.",
      ],
    });
  }
  async preview(
    operation: Operation,
    signer: PublicKey,
    ixs: TransactionInstruction[],
    spend: bigint,
    changes: string,
    expected: Preview["expected"] = {},
    deadline?: string,
  ): Promise<Preview> {
    const { wire, tx } = await this.assemble(signer, ixs);
    const [fee, balance] = await Promise.all([
      this.chain.feeForMessage(tx.serializeMessage().toString("base64")),
      this.chain.balance(signer.toBase58()),
    ]);
    if (balance < fee) throw blocked("Insufficient SOL for transaction fee");
    const sim = await this.chain.simulateUnsigned(wire.transactionBase64);
    if (sim.value.err !== null)
      throw blocked(
        "Transaction preflight failed; check accounts, rent and pool state",
      );
    return {
      network: "devnet",
      program: m.programId,
      operation,
      signer: signer.toBase58(),
      market: this.identity.market.toBase58(),
      changes,
      feeLamports: fee.toString(),
      requiredMusdcAtoms: spend.toString(),
      transaction: wire,
      expected,
      expiresAt: deadline ?? utc((await this.chain.chainTime()) + 60),
    };
  }
  async create() {
    const now = await this.chain.chainTime(),
      end = Date.parse(this.spec.endTs) / 1000;
    expiry(now, end);
    if ((await this.chain.getAccount(this.identity.market.toBase58())).value)
      throw blocked("Market already exists");
    const authority = pk(this.spec.resolver);
    return this.preview(
      "create",
      authority,
      [
        await this.sdk.ix.initializeMarket({
          authority,
          marketId: this.identity.id,
          endTs: end,
          name: this.identity.name,
          initialPriceBps: 5000,
        }),
      ],
      0n,
      "Initialize frozen market, outcome mints, vault and metadata",
      {},
      utc(Math.min(now + 60, end - 300)),
    );
  }
  async fund(wallet: string, atoms: string) {
    await this.openPool();
    if (wallet === this.spec.resolver) throw invalid("Use separate LP");
    const n = units(atoms),
      lp = pk(wallet);
    await this.sufficient(lp, n);
    return this.preview(
      "fund",
      lp,
      [
        await this.sdk.ix.depositLiquidity({
          signer: lp,
          market: this.identity.market,
          amount: n,
        }),
      ],
      n,
      "Debit LP " +
        this.collateralAsset.symbol +
        ", credit vault and LP shares",
    );
  }
  async purchase(quote: PredictionQuote, wallet: string) {
    verifyQuote(
      quote,
      wallet,
      Math.max(await this.chain.chainTime(), Math.floor(Date.now() / 1000)),
      this.collateralAsset,
    );
    const n = units(quote.spend.atoms),
      key = pk(wallet);
    await Promise.all([this.openPool(), this.sufficient(key, n)]);
    const preview = await this.preview(
      "buy",
      key,
      await this.swapIxs(key, quote.outcome, n, units(quote.minOut.atoms)),
      n,
      "Debit " +
        this.collateralAsset.symbol +
        " including swap fee; mint " +
        quote.outcome,
      { outcome: quote.outcome, minOut: quote.minOut.atoms },
      quote.expiresAt,
    );
    verifyQuote(
      quote,
      wallet,
      Math.max(await this.chain.chainTime(), Math.floor(Date.now() / 1000)),
      this.collateralAsset,
    );
    return preview;
  }
  async resolution(wallet: string) {
    const { state } = await this.pool();
    const result = resolve(
      this.spec,
      await this.chain.chainTime(),
      wallet,
      state.resolved,
    );
    return this.preview(
      "resolve",
      pk(wallet),
      [
        await this.sdk.ix.resolveMarket({
          market: this.identity.market,
          signer: pk(wallet),
          side: result.outcome === "YES" ? "yes" : "no",
        }),
      ],
      0n,
      "Finalize the frozen synthetic dataset result",
      { outcome: result.outcome },
    );
  }
  async claim(wallet: string) {
    const pos = await this.position(wallet),
      payer = pk(wallet);
    const n = winningBalance(
      pos.outcome,
      BigInt(pos.yesBalance!.atoms),
      BigInt(pos.noBalance!.atoms),
    );
    return this.preview(
      "claim",
      payer,
      [
        ...[this.yes, this.no, this.collateralMint].map((key) =>
          this.ensure(payer, payer, key),
        ),
        await this.sdk.ix.claimWinnings({
          market: this.identity.market,
          signer: payer,
        }),
      ],
      0n,
      "Burn held outcomes and redeem winning balance in " +
        this.collateralAsset.symbol,
      { outcome: pos.outcome!, claimable: n.toString() },
    );
  }
}
