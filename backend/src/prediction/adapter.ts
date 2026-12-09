import { PROTOCOL_DAO } from "@pm-amm/sdk";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { z } from "zod";
import {
  manifest as m,
  officialCollateral,
  type PredictionCollateral,
} from "./manifest";
import { Rpc } from "../rpc/client";
import { blocked } from "../api/errors";
export const tokenData = z.object({
  parsed: z.object({
    type: z.literal("account"),
    info: z.object({
      owner: z.string(),
      mint: z.string(),
      state: z.string().optional(),
      tokenAmount: z.object({
        amount: z.string().regex(/^(0|[1-9]\d*)$/),
        decimals: z.int(),
      }),
    }),
  }),
});
export async function inspectWalletFunding(
  rpc: Pick<Rpc, "balance" | "getAccount" | "tokens">,
  wallet: string,
  solMin: bigint | null,
  tokenMin: bigint | null,
  listTokenAccounts = false,
  collateral: PredictionCollateral = officialCollateral,
) {
  const associatedAccount = getAssociatedTokenAddressSync(
    new PublicKey(collateral.mint),
    new PublicKey(wallet),
    true,
  ).toBase58();
  const [lamports, associated] = await Promise.all([
    rpc.balance(wallet),
    rpc.getAccount(associatedAccount),
  ]);
  const check = (account: NonNullable<typeof associated.value>) => {
    const { info } = tokenData.parse(account.data).parsed;
    if (
      account.executable ||
      account.owner !== m.tokenProgram ||
      info.mint !== collateral.mint ||
      info.owner !== wallet ||
      info.tokenAmount.decimals !== m.collateralDecimals
    )
      throw blocked("Unexpected prediction collateral token account");
    return { atoms: BigInt(info.tokenAmount.amount), state: info.state };
  };
  const ata = associated.value ? check(associated.value) : null;
  const available = ata?.state === "initialized" ? ata.atoms : 0n;
  const inventory = listTokenAccounts
    ? await rpc.tokens(wallet, collateral.mint)
    : null;
  const inspected = inventory
    ? inventory.value.map(({ pubkey, account }) => ({
        address: pubkey,
        atoms: check(account).atoms.toString(),
      }))
    : ata
      ? [{ address: associatedAccount, atoms: ata.atoms.toString() }]
      : [];
  return {
    wallet,
    lamports: lamports.toString(),
    mUsdcAtoms: inventory
      ? inspected
          .reduce((total, account) => total + BigInt(account.atoms), 0n)
          .toString()
      : null,
    associatedAccount,
    associatedAccountSlot: associated.context.slot,
    availableMusdcAtoms: available.toString(),
    accounts: inspected,
    funded:
      solMin !== null &&
      tokenMin !== null &&
      lamports >= solMin &&
      available >= tokenMin,
  };
}

export interface PredictionAdapter {
  readonly mode: "devnet";
  verifyDeployment(): Promise<Deployment>;
}
type Deployment = {
  programSlot: number;
  mintSlot: number;
  dao: string;
  daoAccountOwner: string | null;
  daoTokenAccount: string;
  daoTokenAccountSlot: number;
  decimals: number;
};
export class PredictDevnet implements PredictionAdapter {
  readonly mode = "devnet";
  constructor(
    private rpc: Rpc,
    readonly collateralAsset: PredictionCollateral = officialCollateral,
  ) {}
  async verifyDeployment(): Promise<Deployment> {
    const collateral = this.collateralAsset;
    const dao = PROTOCOL_DAO.toBase58();
    if (dao !== m.dao) throw blocked("DAO differs from pinned SDK");
    const ata = getAssociatedTokenAddressSync(
      new PublicKey(collateral.mint),
      PROTOCOL_DAO,
      true,
    ).toBase58();
    if (ata !== collateral.daoTokenAccount)
      throw blocked("DAO token account differs from the deployment manifest");
    const [program, mint, recipient, authority] = await Promise.all([
      this.rpc.owned(m.programId, m.programOwner, true),
      this.rpc.owned(collateral.mint, m.tokenProgram),
      this.rpc.owned(ata, m.tokenProgram),
      this.rpc.getAccount(dao),
    ]);
    const mintData = z
      .object({
        parsed: z.object({
          type: z.literal("mint"),
          info: z.object({
            decimals: z.literal(m.collateralDecimals),
            isInitialized: z.literal(true),
            ...(collateral.symbol === "LOTNOX-TEST"
              ? { mintAuthority: z.null(), freezeAuthority: z.null() }
              : {}),
          }),
        }),
      })
      .safeParse(mint.value.data);
    const token = tokenData.safeParse(recipient.value.data);
    if (
      !mintData.success ||
      !token.success ||
      token.data.parsed.info.owner !== dao ||
      token.data.parsed.info.mint !== collateral.mint ||
      token.data.parsed.info.tokenAmount.decimals !== m.collateralDecimals
    )
      throw blocked("PREDICT collateral or DAO token account mismatch");
    return {
      programSlot: program.context.slot,
      mintSlot: mint.context.slot,
      dao,
      daoAccountOwner: authority.value?.owner ?? null,
      daoTokenAccount: ata,
      daoTokenAccountSlot: recipient.context.slot,
      decimals: mintData.data.parsed.info.decimals,
    };
  }
}
